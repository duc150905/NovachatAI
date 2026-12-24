import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { EmbeddingModel, ModelMessage, wrapLanguageModel } from "ai";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "./models";
import {
  CHARS_PER_TOKEN,
  CUT_NOTE_TOKENS,
  cutNote,
  IMAGE_TOKENS,
  imageSlots,
  LOCAL_KEEP_TURNS,
  MAX_LOCAL_DOCS_TOKENS,
  remainingTokens,
  takeTokens,
  textTokens,
} from "./local-context";
import { wakeModelServer, type WakeResult } from "./model-wakeup";

/** Một model đã dựng xong, ở dạng bọc thêm được middleware (xem web-search.ts). */
export type ChatModel = Parameters<typeof wrapLanguageModel>[0]["model"];

/**
 * Địa chỉ Ollama mặc định khi chạy trên chính máy của chủ app.
 *
 * Đường `/v1` là endpoint chuẩn OpenAI mà Ollama dựng sẵn. Đi qua nó thay vì
 * API riêng `/api/chat` để dùng được provider chính thức của AI SDK
 * (`@ai-sdk/openai-compatible`), không phải một gói cộng đồng.
 */
const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434/v1";

/**
 * Tạo provider lúc GỌI chứ không phải lúc nạp module: đọc biến môi trường ở
 * thời điểm import thì test không đổi được địa chỉ, và một lần đổi `.env.local`
 * sẽ bị bỏ qua cho tới khi tiến trình khởi động lại.
 */
function ollamaServer() {
  return {
    baseURL: process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_BASE_URL,
    // Ollama chạy trên máy nhà thì không cần khoá. Trên Modal thì đây là proxy
    // token `wk-….ws-…`, gửi kèm header `Authorization: Bearer ...`.
    apiKey: process.env.OLLAMA_API_KEY || undefined,
  };
}

function ollama(link: ModelChainLink) {
  return createOpenAICompatible({
    name: "ollama",
    ...ollamaServer(),
    // Ollama gửi số token đã dùng ở cuối luồng chỉ khi được hỏi.
    includeUsage: true,
    // Đặt ở đây chứ không ở từng chỗ gọi, để lượt trả lời và lượt đặt tiêu đề
    // không thể lệch nhau.
    ...(link.thinksByDefault
      ? { transformRequestBody: (body) => ({ ...body, reasoning_effort: "none" }) }
      : {}),
  });
}

/** Chờ GPU của model tự host sẵn sàng — xem model-wakeup.ts. */
export function wakeSelfHosted(link: ModelChainLink, signal?: AbortSignal): Promise<WakeResult> {
  return wakeModelServer({ ...ollamaServer(), modelId: link.id, signal });
}

/**
 * Chỗ DUY NHẤT biến một mắt xích trong `models.ts` thành model thật.
 *
 * Route và phần đặt tiêu đề đều đi qua đây, nên thêm một nhà cung cấp mới chỉ
 * phải sửa đúng hàm này cùng kiểu `ModelProvider`.
 */
export function languageModelFor(link: ModelChainLink): ChatModel {
  switch (link.provider) {
    case "google":
      return google(link.id);
    case "ollama":
      return ollama(link)(link.id);
  }
}

/** Model đổi chữ thành vector cho RAG, chạy chung GPU với các model Nova. */
export const LOCAL_EMBEDDING_MODEL: ModelChainLink = { id: "bge-m3", provider: "ollama", name: "BGE-M3" };

export function embeddingModelFor(link: ModelChainLink): EmbeddingModel {
  // Chỉ có model tự host: gói miễn phí của Gemini cho 100 đoạn mỗi phút cho cả
  // app, hai tệp dài là nghẽn.
  if (link.provider !== "ollama") throw new Error(`Chưa hỗ trợ embedding của ${link.provider}`);
  return ollama(link).embeddingModel(link.id);
}

/**
 * Ảnh ở bao nhiêu lượt hỏi GẦN NHẤT thì còn được gửi cho model nhìn ảnh.
 *
 * Hai chứ không phải một: câu hỏi tiếp theo về ảnh vừa gửi ("còn dòng thứ ba
 * thì sao?") rất hay gặp, và với một thì model trả lời câu đó mà không còn thấy
 * ảnh. Không phải cả lịch sử: mỗi ảnh tốn ~1100 token (đo được) trong ngữ
 * cảnh có hạn của Ollama, gửi cả lịch sử là tràn — và Ollama tràn ngữ cảnh thì lặng lẽ cắt
 * phần đầu prompt chứ không báo lỗi.
 */
export const RECENT_IMAGE_TURNS = 2;

type UserContent = Exclude<Extract<ModelMessage, { role: "user" }>["content"], string>;
type UserPart = UserContent[number];

function isImagePart(part: UserPart): boolean {
  return part.type === "image" || (part.type === "file" && part.mediaType.startsWith("image/"));
}

/** Chỉ số của các tin nhắn người dùng thuộc `RECENT_IMAGE_TURNS` lượt cuối. */
function recentUserIndexes(messages: ModelMessage[]): Set<number> {
  const indexes = messages
    .map((message, index) => (message.role === "user" ? index : -1))
    .filter((index) => index !== -1);
  return new Set(indexes.slice(-RECENT_IMAGE_TURNS));
}

/**
 * Lượt này có cần model nhìn ảnh không: có ảnh trong `RECENT_IMAGE_TURNS` lượt
 * hỏi cuối. Ảnh cũ hơn thì không — nếu không, một tấm ảnh gửi từ đầu cuộc trò
 * chuyện sẽ giữ mọi câu hỏi chữ về sau trên model chậm gần gấp đôi.
 */
export function hasRecentImage(messages: ModelMessage[]): boolean {
  const recent = recentUserIndexes(messages);
  return messages.some(
    (message, index) =>
      recent.has(index) &&
      message.role === "user" &&
      typeof message.content !== "string" &&
      message.content.some(isImagePart)
  );
}

/**
 * Model trả lời lượt này. Ở bậc tự host, lượt có ảnh gần đây được chuyển sang
 * model nhìn ảnh của bậc, lượt có kết quả tìm web chuyển sang `webModel` nếu
 * bậc có khai. `selected` là Gemini (kể cả khi GPU chết nên phải đổi) thì giữ.
 */
export function pickActiveModel(
  tier: ModelTier,
  selected: ModelChainLink,
  messages: ModelMessage[],
  hasWebResults: boolean
): ModelChainLink {
  if (selected.provider !== "ollama") return selected;
  const { visionModel, webModel } = MODEL_TIERS[tier];
  if (visionModel && hasRecentImage(messages)) return visionModel;
  if (webModel && hasWebResults) return webModel;
  return selected;
}

type FilePart = Extract<UserPart, { type: "file" }>;

/** Model có phải đọc tệp nào ở lượt này không (ảnh không tính). */
export function hasDocument(messages: ModelMessage[]): boolean {
  return messages.some(
    ({ role, content }) =>
      role === "user" &&
      typeof content !== "string" &&
      content.some((part) => part.type === "file" && !isImagePart(part))
  );
}

/** Chữ bên trong một tệp `text/*`; `null` nếu part không phải tệp chữ đọc được. */
export function documentText(part: UserPart): string | null {
  if (part.type !== "file" || !part.mediaType.startsWith("text/")) return null;
  const { data } = part;
  if (data instanceof URL) return null;
  if (typeof data !== "string") return Buffer.from(data as Uint8Array).toString("utf8");
  return Buffer.from(data.startsWith("data:") ? data.slice(data.indexOf(",") + 1) : data, "base64").toString("utf8");
}

/** Token của phần chữ trong một tin nhắn, kể cả chữ nằm trong tệp. */
function messageTokens(message: ModelMessage): number {
  if (typeof message.content === "string") return textTokens(message.content);
  return (message.content as UserPart[]).reduce((sum, part) => {
    const text = part.type === "text" ? part.text : documentText(part);
    return sum + (text ? textTokens(text) : 0);
  }, 0);
}

/** Ít hơn chừng này thì một mẩu tệp không giúp được gì, thay hẳn bằng ghi chú. */
const MIN_DOCUMENT_TOKENS = 200;

/**
 * Cắt chữ trong các tệp để cả lượt chat vừa ngữ cảnh.
 *
 * Tin mới được phần trước. Trong một tin thì chia đều, phần thừa của tệp ngắn
 * dồn cho tệp dài: gửi ba tệp để so sánh mà chỉ tệp đầu tới nơi là trả lời sai.
 */
function fitDocuments(messages: ModelMessage[], otherTokens: number): ModelMessage[] {
  let budget = Math.min(MAX_LOCAL_DOCS_TOKENS, remainingTokens(otherTokens));
  const out = [...messages];

  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role !== "user" || typeof message.content === "string") continue;

    const documents = message.content
      .flatMap((part, partIndex) => {
        const text = documentText(part);
        return text === null ? [] : [{ part: part as FilePart, partIndex, text, tokens: textTokens(text) }];
      })
      .sort((a, b) => a.tokens - b.tokens);
    if (documents.length === 0) continue;

    const content = [...message.content];
    documents.forEach(({ part, partIndex, text, tokens }, order) => {
      const share = Math.floor(budget / (documents.length - order));
      if (tokens <= share) {
        budget -= tokens;
        return;
      }
      if (share < MIN_DOCUMENT_TOKENS) {
        content[partIndex] = { type: "text", text: unreadableNote(part.filename, "tài liệu", "no-room") };
        return;
      }
      const kept = takeTokens(text, share - CUT_NOTE_TOKENS).text;
      const cut = kept + cutNote(kept);
      budget -= share;
      content[partIndex] = {
        ...part,
        data: `data:${part.mediaType};base64,${Buffer.from(cut, "utf8").toString("base64")}`,
      };
    });
    out[index] = { ...message, content };
  }
  return out;
}

/** Token của tài liệu (`text/*`) trong một tin nhắn. */
function documentTokens(message: ModelMessage): number {
  if (message.role !== "user" || typeof message.content === "string") return 0;
  return (message.content as UserPart[]).reduce((sum, part) => sum + textTokens(documentText(part) ?? ""), 0);
}

/**
 * Bỏ các lượt cũ nhất khi tài liệu của tin VỪA GỬI cần chỗ của chúng.
 *
 * Gửi tệp thì gần như chắc câu hỏi là về tệp đó, nên lịch sử cũ nhường trước.
 * Chỉ nhường đúng phần tệp cần — tệp ngắn hay tin không có tệp thì lịch sử giữ
 * nguyên — và không bao giờ đụng `LOCAL_KEEP_TURNS` lượt cuối.
 *
 * Bỏ cả lượt (từ tin người dùng tới hết câu trả lời), không cắt giữa chừng:
 * nửa câu hỏi hay câu trả lời không có câu hỏi chỉ làm model rối thêm.
 */
function yieldHistoryToDocuments(
  messages: ModelMessage[],
  systemTokens: number,
  imageReserve: number
): ModelMessage[] {
  const userIndexes = messages.flatMap((message, index) => (message.role === "user" ? [index] : []));
  if (userIndexes.length <= LOCAL_KEEP_TURNS) return messages;

  const wanted = Math.min(MAX_LOCAL_DOCS_TOKENS, documentTokens(messages[messages.length - 1]));
  if (wanted === 0) return messages;

  // Tài liệu trong lượt cũ không tính: tin mới được phần trước (`fitDocuments`),
  // nên tệp cũ chỉ lấy phần thừa chứ không lấy chỗ của tệp mới.
  const chatTokens = (message: ModelMessage) => messageTokens(message) - documentTokens(message);
  const keepFrom = userIndexes[userIndexes.length - LOCAL_KEEP_TURNS];
  let over = messages.reduce((sum, message) => sum + chatTokens(message), systemTokens + imageReserve + wanted) - remainingTokens(0);

  let start = 0;
  for (const next of userIndexes) {
    if (over <= 0 || next > keepFrom) break;
    if (next <= start) continue;
    over -= messages.slice(start, next).reduce((sum, message) => sum + chatTokens(message), 0);
    start = next;
  }
  return start === 0 ? messages : messages.slice(start);
}

/**
 * Lọc tin nhắn trước khi gửi cho model tự host: thứ gì model không đọc được,
 * hoặc không còn chỗ trong ngữ cảnh, thì thay bằng một dòng ghi chú nêu tên tệp.
 *
 * Vì sao không lặng lẽ bỏ: model không thấy tệp thì trả lời như thể người dùng
 * chưa đính kèm gì — đúng cái lỗi đã gặp với Gemini khi PDF biến mất giữa
 * đường. Dòng ghi chú cho model biết có tệp mà nó không xem được.
 *
 * Vì sao không để provider tự xử lý: `@ai-sdk/openai-compatible` biến ảnh
 * thành `image_url` và PDF thành part `file`; model chỉ đọc chữ của Ollama hoặc
 * báo lỗi, hoặc bỏ qua chúng trong im lặng.
 *
 * - `keepImages: false` (model chữ): mọi ảnh thành ghi chú.
 * - `keepImages: true` (model nhìn ảnh): chỉ xét ảnh của `RECENT_IMAGE_TURNS`
 *   lượt cuối, và giữ bao nhiêu tấm là do NGÂN SÁCH TOKEN quyết (`imageSlots`):
 *   chữ của cả cuộc trò chuyện cộng system prompt tốn chỗ trước, mỗi ảnh ~1150
 *   token chiếm phần còn lại. Ưu tiên lượt mới nhất, trong một lượt thì theo thứ
 *   tự — ảnh 1 của tài liệu trước ảnh 5. Đây là chỗ DUY NHẤT đếm ảnh, vì chỉ ở
 *   đây mới thấy cùng lúc ảnh người dùng tự gửi, ảnh trong Word và trang PDF
 *   được chụp.
 * - Tệp `text/*` (gồm Word và PDF đã chuẩn bị) được giữ, cắt bớt khi vượt ngân
 *   sách (`fitDocuments`); provider tự giải mã chúng thành chữ. Mọi tệp khác (một PDF hỏng không đọc được) luôn thành
 *   ghi chú, kể cả với model nhìn ảnh.
 */
export function localModelMessages(
  input: ModelMessage[],
  options: { keepImages: boolean; systemChars?: number }
): ModelMessage[] {
  const systemTokens = Math.ceil((options.systemChars ?? 0) / CHARS_PER_TOKEN);
  // Chừa chỗ cho một ảnh: `imageSlots` luôn giữ ít nhất một tấm. Ảnh chỉ tính
  // trong `RECENT_IMAGE_TURNS` lượt cuối, mà các lượt đó không bao giờ bị bỏ ở
  // bước dưới, nên tính trước hay sau khi bỏ cũng như nhau.
  const imageReserve = options.keepImages && hasRecentImage(input) ? IMAGE_TOKENS : 0;
  const original = yieldHistoryToDocuments(input, systemTokens, imageReserve);
  const recent = recentUserIndexes(original);

  const allDocumentTokens = original
    .flatMap((message) => (message.role === "user" && typeof message.content !== "string" ? message.content : []))
    .reduce((sum, part) => sum + textTokens(documentText(part) ?? ""), 0);
  const allTokens = original.reduce((sum, message) => sum + messageTokens(message), systemTokens);
  const messages = fitDocuments(original, allTokens - allDocumentTokens + imageReserve);

  const kept = new Set<string>();
  if (options.keepImages) {
    const slots = imageSlots(messages.reduce((sum, message) => sum + messageTokens(message), systemTokens));
    for (const index of [...recent].sort((a, b) => b - a)) {
      const message = messages[index];
      if (typeof message.content === "string") continue;
      message.content.forEach((part, partIndex) => {
        if (isImagePart(part as UserPart) && kept.size < slots) kept.add(`${index}:${partIndex}`);
      });
    }
  }

  return messages.map((message, index) => {
    if (message.role !== "user" || typeof message.content === "string") return message;

    return {
      ...message,
      content: message.content.map((part, partIndex) => {
        if (isImagePart(part)) {
          if (kept.has(`${index}:${partIndex}`)) return part;
          const filename = part.type === "file" ? part.filename : undefined;
          const reason: NoteReason = !options.keepImages
            ? "cannot-see"
            : recent.has(index)
              ? "over-budget"
              : "older";
          return { type: "text" as const, text: unreadableNote(filename, "ảnh", reason) };
        }
        if (part.type === "file" && !part.mediaType.startsWith("text/")) {
          return { type: "text" as const, text: unreadableNote(part.filename, part.mediaType, "cannot-see") };
        }
        return part;
      }),
    };
  });
}

type NoteReason = "cannot-see" | "older" | "over-budget" | "no-room";

function unreadableNote(filename: string | undefined, kind: string, reason: NoteReason): string {
  const name = filename ? `"${filename}" ` : "";
  if (reason === "older") {
    return `[Ở lượt này người dùng có đính kèm ảnh ${name}nhưng ảnh đó đã cũ nên không được gửi kèm lại. Nếu câu hỏi cần tới nó, hãy đề nghị người dùng gửi lại ảnh.]`;
  }
  if (reason === "over-budget") {
    return `[Ảnh ${name}KHÔNG được gửi kèm vì model này chỉ xem được vài ảnh mỗi lượt. Nếu câu hỏi cần tới ảnh này, hãy nói rõ là chưa xem được và đề nghị người dùng hỏi riêng về nó.]`;
  }
  if (reason === "no-room") {
    return `[Tệp ${name}KHÔNG được gửi kèm vì model này chỉ đọc được một lượng chữ có hạn mỗi lượt. Nếu câu hỏi cần tới tệp này, hãy nói rõ là chưa đọc được và đề nghị người dùng hỏi riêng về nó.]`;
  }
  return `[Người dùng có đính kèm tệp ${name}(${kind}), nhưng model hiện tại không xem được nội dung tệp này. Hãy nói rõ điều đó nếu câu hỏi cần tới tệp.]`;
}
