import { after } from "next/server";
import { google } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateText,
  isFileUIPart,
  streamText,
  type UIMessage,
} from "ai";
import { createClient } from "@/lib/supabase/server";
import { MAX_MESSAGE_CHARS } from "@/lib/message-limits";
import { db } from "@/db";
import { chats, messages as dbMessages, userSettings } from "@/db/schema";
import type { MessageAttachment, TokenUsageKind } from "@/db/schema";
// Danh sách kiểu tệp và giới hạn dung lượng dùng chung với client (src/lib/attachments.ts),
// để hai bên không bao giờ lệch nhau.
import { isSafeAttachmentUrl, MAX_TOTAL_BYTES, attachmentUrlBytes } from "@/lib/attachments";
import { and, eq, sql } from "drizzle-orm";
import { isQuotaTier, MODEL_TIERS, toModelTier, TITLE_MODEL } from "@/lib/models";
import { hasDocument, languageModelFor, localModelMessages, pickActiveModel, wakeSelfHosted } from "@/lib/model-provider";
import { forgetAwake } from "@/lib/model-wakeup";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { checkAndConsume, consumeLocalTurn, consumeRewrite, consumeSearchRewrite, consumeWebSearch, type RateLimitDecision } from "@/lib/rate-limit";
import { formatRateLimited } from "@/lib/rate-limit-notice";
import { classifyModelError, pickModel, recordCooldown } from "@/lib/model-cooldown";
import { applyHistoryWindow } from "@/lib/history-window";
import { MAX_LOCAL_HISTORY_CHARS } from "@/lib/local-context";
import { buildSystemPrompt } from "@/lib/system-prompt";
import { pathFromAttachmentHref } from "@/lib/attachment-source";
import { isPathOwnedBy } from "@/lib/storage-paths";
import { inlineStoredFileParts, storedObjectSizes } from "@/lib/attachment-bytes";
import { geminiEmbedder, novaEmbedder } from "@/lib/rag/embed";
import { indexInBackground } from "@/lib/rag/background";
import { rephraseForDocument } from "@/lib/rag/rephrase";
import { messageSources } from "@/lib/message-sources";
import { needsWebSearch } from "@/lib/needs-web-search";
import { isFollowUpToSearch, rewriteSearchQuery } from "@/lib/search-rewrite";
import { attachWebResults, searchCredits, searchWeb, withWebSources } from "@/lib/web-search";
import { logError } from "@/lib/error-log";
import { withTokenCount, type TokenCount } from "@/lib/token-count";
import { recordTokenUsage } from "@/lib/token-usage";
import { stripUnreadNotice, unreadNotice, withUnreadNotice } from "@/lib/unread-notice";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

function getMessageText(message: UIMessage | undefined) {
  return (
    message?.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("") ?? ""
  );
}

const MAX_TITLE_LENGTH = 60;

/**
 * Cắt văn bản theo ranh giới từ, không nối "..." (sidebar tự làm mờ phần tràn).
 *
 * Phải DỪNG ở từ đầu tiên không vừa, không được bỏ qua rồi chạy tiếp: làm vậy sẽ
 * nhét lọt một từ ngắn phía sau và cho ra câu sai nghĩa (vd "...một cách có",
 * nuốt mất cụm "chi tiết nhất" ở giữa).
 */
function truncateAtWord(text: string): string {
  const words = text.trim().split(/\s+/);
  let out = "";
  for (const word of words) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > MAX_TITLE_LENGTH) break;
    out = next;
  }
  return out || words[0].slice(0, MAX_TITLE_LENGTH);
}

/**
 * Đặt tên cho đoạn chat bằng một lượt gọi model riêng, dựa trên lượt trao đổi
 * ĐẦU TIÊN. Chỉ chạy đúng một lần cho mỗi đoạn chat — không tóm tắt lại khi cuộc
 * trò chuyện dài thêm, vì như vậy vừa tốn thêm một lượt gọi cho mọi tin nhắn, vừa
 * khiến tên trong sidebar cứ nhảy múa khiến người dùng không nhận ra đoạn nào.
 *
 * Nếu lượt gọi này hỏng thì quay về cắt tin nhắn đầu như trước — đặt tên chỉ là
 * điểm tô, không đáng để làm hỏng một câu trả lời đã stream xong.
 */
async function generateChatTitle(
  userText: string,
  assistantText: string,
  model: LanguageModel
): Promise<string> {
  const fallback = truncateAtWord(userText);

  try {
    const { text } = await generateText({
      model,
      maxRetries: 1,
      prompt: `Đặt một tiêu đề ngắn cho cuộc trò chuyện dưới đây.

YÊU CẦU:
- Tối đa 6 từ, bằng tiếng Việt (trừ khi cuộc trò chuyện bằng ngôn ngữ khác).
- Nêu đúng chủ đề chính, viết như tiêu đề — KHÔNG phải một câu hoàn chỉnh.
- CHỈ trả về tiêu đề. Không giải thích, không dấu ngoặc kép, không dấu chấm cuối.

Người dùng: ${userText.slice(0, 500)}
Trợ lý: ${assistantText.slice(0, 500)}`,
    });

    // Model đôi khi vẫn bọc ngoặc kép hoặc thêm dấu chấm dù đã dặn.
    const cleaned = text
      .trim()
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .replace(/[.!?]+$/, "")
      .split("\n")[0]
      .trim();

    return cleaned ? truncateAtWord(cleaned) : fallback;
  } catch (error) {
    await logError("api/chat/title", error);
    return fallback;
  }
}

/**
 * Đường dẫn Storage mà tin nhắn này trỏ tới, ĐÃ LỌC theo quyền sở hữu.
 *
 * `isPathOwnedBy` ở đây không phải thừa dù policy đã canh Storage: giá trị này
 * đi thẳng vào cột `attachments`, nên nếu bỏ qua, một request tự ghép tay có
 * thể ghi đường dẫn của người khác vào tin nhắn của mình. Sau đó chính chủ xoá
 * ảnh đi thì hàng ấy trỏ vào hư không — mà tệ hơn là nó chưa bao giờ nên tồn tại.
 */
function ownedStoragePaths(message: UIMessage, userId: string): string[] {
  const paths: string[] = [];
  for (const part of message.parts) {
    if (!isFileUIPart(part)) continue;
    const path = pathFromAttachmentHref(part.url);
    if (path && isPathOwnedBy(path, userId) && !paths.includes(path)) {
      paths.push(path);
    }
  }
  return paths;
}

/**
 * Đính kèm để GHI XUỐNG DATABASE, hiểu cả hai dạng.
 *
 * Dạng cũ (data URL) lưu nguyên chuỗi như trước. Dạng mới lưu `path` kèm
 * `bytes` — và `bytes` lấy từ metadata của chính object, KHÔNG lấy từ thứ
 * client gửi lên: cả trần 15MB lẫn cửa sổ lịch sử đều cộng dồn con số đó, nên
 * để người gửi tự khai là mở toang cả hai.
 */
function getMessageAttachments(
  message: UIMessage,
  userId: string,
  sizes: Map<string, number>
): MessageAttachment[] | null {
  const out: MessageAttachment[] = [];

  for (const part of message.parts) {
    if (!isFileUIPart(part)) continue;

    if (isSafeAttachmentUrl(part.url)) {
      out.push({ mediaType: part.mediaType, filename: part.filename, url: part.url });
      continue;
    }

    const path = pathFromAttachmentHref(part.url);
    if (path && isPathOwnedBy(path, userId)) {
      out.push({
        mediaType: part.mediaType,
        filename: part.filename,
        path,
        bytes: sizes.get(path) ?? 0,
      });
    }
  }

  return out.length === 0 ? null : out;
}

/**
 * SDK gọi `onError` HAI lần cho một lỗi: lần đầu với lỗi thật, lần sau với chính
 * câu thông báo mà lần đầu trả về. Không bỏ lần sau thì bảng lỗi có thêm một
 * dòng rác, kể cả khi model chỉ hết lượt — việc vốn không đáng ghi.
 */
function ignoreEcho(handle: (error: unknown) => string) {
  let sent: string | null = null;
  return (error: unknown) => {
    if (error instanceof Error && error.message === sent) return sent;
    return (sent = handle(error));
  };
}

export async function POST(req: Request) {
  // Ngoài try một cách CỐ Ý: khối catch cuối hàm cần biết ai gặp lỗi, mà nó
  // cũng bắt cả những lỗi xảy ra trước lúc xác thực xong.
  let userId: string | null = null;

  try {
    // Kiểm tra Dữ liệu & Xác thực Người dùng (Auth Check)
    //
    // Thân hỏng là lỗi của bên gửi, nên trả 400 ngay tại đây. Để `req.json()`
    // ném thì nó rơi xuống khối catch cuối hàm: thành 500 và một hàng trong
    // bảng lỗi cho mỗi lần bot gửi rác.
    const body: unknown = await req.json().catch(() => null);
    const {
      messages,
      chatId,
      truncateAfterMessageId,
      truncateFromMessageId,
      tier,
    } = (body ?? {}) as {
      messages?: UIMessage[];
      chatId?: string;
      truncateAfterMessageId?: string;
      truncateFromMessageId?: string;
      tier?: unknown;
    };

    if (!Array.isArray(messages) || !messages.length || typeof chatId !== "string" || !chatId) {
      return new Response("Missing messages or chatId", { status: 400 });
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return new Response("Unauthorized", { status: 401 });
    }
    userId = user.id;

    // Chặn TRƯỚC mọi lượt ghi: tin quá dài không được tốn hạn mức, cũng không được
    // xoá tin cũ khi nó là một lần sửa. Xét cả tin cuối mảng chứ không chỉ tin
    // người dùng: cửa sổ lịch sử luôn giữ tin cuối, dù role của nó là gì.
    const newest = [messages.findLast((message) => message.role === "user"), messages.at(-1)];
    if (newest.some((message) => getMessageText(message).trim().length > MAX_MESSAGE_CHARS)) {
      return new Response("MESSAGE_TOO_LONG", { status: 413 });
    }

    // Kiểm tra Quyền Sở Hữu Đoạn Chat
    // Lời dặn riêng đi kèm LEFT JOIN ngay trong truy vấn kiểm quyền sở hữu, chứ
    // không phải một vòng gọi DB thứ hai: mỗi lượt chat đã phải chờ vài vòng
    // trước khi model được gọi, và thời gian đó người dùng ngồi nhìn màn hình
    // trống. LEFT chứ không phải INNER — phần lớn tài khoản chưa từng mở trang
    // cài đặt nên chưa có hàng nào trong user_settings, và INNER JOIN sẽ biến
    // "chưa đặt lời dặn" thành "không tìm thấy đoạn chat".
    const [chatSession] = await db
      .select({
        title: chats.title,
        customInstructions: userSettings.customInstructions,
      })
      .from(chats)
      .leftJoin(userSettings, eq(userSettings.userId, chats.userId))
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (!chatSession) {
      return new Response("Chat session not found or unauthorized", { status: 404 });
    }

    // Đoạn chat còn mang tên mặc định nghĩa là lượt này sẽ kèm một lượt gọi đặt
    // tiêu đề — tức là tốn HAI lượt chứ không phải một. Tính ở đây rồi dùng lại
    // ở onFinish bên dưới, để trần lượt và việc đặt tên không thể lệch nhau.
    const willGenerateTitle = chatSession.title === DEFAULT_CHAT_TITLE;
    const modelTier = toModelTier(tier);

    // Trần lượt gọi model. Đặt SAU khi kiểm quyền sở hữu vì chỉ tới đây mới biết
    // request này tốn mấy lượt, và TRƯỚC pickModel vì không có lý do gì đi chọn
    // model cho một request sắp bị từ chối.
    //
    // Các bậc tự host có trần RIÊNG: chúng không tiêu hạn mức Google, nhưng tiêu
    // tiền thuê GPU, và GPU đó chỉ trả lời được hai người cùng lúc.
    let rateLimit: RateLimitDecision = isQuotaTier(modelTier)
      ? await checkAndConsume(user.id, modelTier, willGenerateTitle)
      : await consumeLocalTurn(user.id, modelTier, willGenerateTitle);
    if (!rateLimit.allowed) {
      return new Response(formatRateLimited(rateLimit), { status: 429 });
    }

    // Chọn model SAU khi đã kiểm quyền sở hữu: chỉ tới đây mới chắc chắn request
    // này hợp lệ và đáng tiêu một lượt gọi.
    //
    // Cả chuỗi cạn thì trả lỗi ngay tại đây — đây là đường báo lỗi DUY NHẤT còn
    // đặt được HTTP status, vì mọi lỗi sau khi streamText chạy đều xảy ra khi
    // header đã gửi đi rồi.
    let selectedModel = await pickModel(modelTier);
    if (!selectedModel) {
      return new Response("ALL_MODELS_EXHAUSTED", { status: 429 });
    }

    // Giữ Promise của lệnh ghi cooldown (nếu có) để onFinish bên dưới await được
    // — xem chú thích tại chỗ await để biết lý do.
    let cooldownWrite: Promise<unknown> | null = null;

    // Làm sạch File & chuyển Đổi Format Tin Nhắn Cho AI
    // Giữ lại file part khi nó là data URL hợp lệ HOẶC là một địa chỉ
    // /api/attachments trỏ tới thư mục của chính người gửi. Mọi thứ khác bị
    // loại — đây vẫn là chốt chặn không cho một URL lạ đi tiếp vào hệ thống.
    const sanitizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.filter((part) => {
        if (!isFileUIPart(part)) return true;
        if (isSafeAttachmentUrl(part.url)) return true;
        const path = pathFromAttachmentHref(part.url);
        return path !== null && isPathOwnedBy(path, user.id);
      }),
    }));

    // Chỉ kiểm tra tin nhắn vừa gửi lên, KHÔNG kiểm tra cả cuộc trò chuyện: client gửi
    // lại toàn bộ lịch sử ở mỗi lượt, nên soi cả mảng sẽ đem luật mới áp ngược lên dữ
    // liệu cũ — một tin nhắn lưu từ trước mà vượt trần sẽ chặn cứng mọi lượt chat sau
    // đó, trong khi không có cách nào gỡ tệp khỏi tin nhắn cũ.
    const incoming = [...sanitizedMessages].reverse().find((message) => message.role === "user");
    // Dung lượng object trên Storage đọc từ metadata, KHÔNG tải nội dung về:
    // tải mười tệp 5MB rồi mới từ chối là đúng thứ cái trần này sinh ra để tránh.
    //
    // Tra cho TOÀN BỘ lịch sử trong một lượt, không chỉ tin nhắn vừa gửi: cửa
    // sổ lịch sử cần biết dung lượng của mọi tệp cũ để quyết định bỏ cái nào.
    // Thiếu con số đó, nó tính mỗi tệp bằng độ dài của địa chỉ (~99 byte), trần
    // 4MB không bao giờ chạm tới, và MỌI tệp trong cuộc trò chuyện lại được gửi
    // lên model ở mọi lượt — lỗi im lặng đã xảy ra một lần, biểu hiện là model
    // trả lời về một tệp cũ thay vì tệp vừa đính.
    const historyPaths = sanitizedMessages.flatMap((message) =>
      ownedStoragePaths(message, user.id)
    );
    const sizes = await storedObjectSizes([...new Set(historyPaths)]);

    const incomingSizes = sizes;

    const incomingBytes = incoming
      ? incoming.parts.filter(isFileUIPart).reduce((sum, part) => {
          const path = pathFromAttachmentHref(part.url);
          return sum + (path ? incomingSizes.get(path) ?? 0 : attachmentUrlBytes(part.url));
        }, 0)
      : 0;
    if (incomingBytes > MAX_TOTAL_BYTES) {
      return new Response("ATTACHMENTS_TOO_LARGE", { status: 413 });
    }

    // Sửa tin hoặc tạo lại câu trả lời: bỏ các tin SAU tin mốc, hoặc TỪ chính tin
    // mốc khi tin được sửa không có tin nào đứng trước (xem truncate-target.ts).
    //
    // Id mốc đến từ client nên không được tin: tra nó PHẢI giới hạn trong đúng đoạn
    // chat này. Không tìm thấy thì truy vấn con ra NULL và không xoá gì cả.
    //
    // So giờ NGAY TRONG Postgres, đừng đọc created_at ra rồi so: cột đó có tới
    // micro giây còn `Date` chỉ giữ mili giây, nên tin mốc luôn "muộn hơn" chính
    // nó và bị xoá theo.
    const cutoffId = truncateAfterMessageId ?? truncateFromMessageId;
    if (cutoffId) {
      const cutoff = sql`(select m.created_at from messages m where m.id = ${cutoffId} and m.chat_id = ${chatId})`;
      await db
        .delete(dbMessages)
        .where(
          and(
            eq(dbMessages.chatId, chatId),
            truncateAfterMessageId
              ? sql`${dbMessages.createdAt} > ${cutoff}`
              : sql`${dbMessages.createdAt} >= ${cutoff}`
          )
        );
    }

    // Ghi tin nhắn của người dùng ngay khi lượt chat đến, thay vì đợi model trả lời
    // xong rồi ghi đè toàn bộ lịch sử. onConflictDoNothing để một request bị gọi lại
    // (retry) không tạo ra bản ghi trùng.
    if (incoming) {
      const incomingText = getMessageText(incoming);
      const incomingAttachments = getMessageAttachments(incoming, user.id, incomingSizes);
      if (incomingText || incomingAttachments) {
        await db
          .insert(dbMessages)
          .values({
            id: incoming.id,
            chatId,
            role: "user",
            content: incomingText,
            attachments: incomingAttachments,
          })
          .onConflictDoNothing();
      }
    }

    // Câu hỏi này có cần thông tin thay đổi theo thời gian không.
    //
    // Từ khoá chỉ xét tin nhắn CUỐI của người dùng: hỏi "giá vàng hôm nay" rồi hỏi
    // tiếp "viết hàm sắp xếp" thì lượt sau không còn cần tra cứu nữa. Có tệp đính
    // kèm thì câu hỏi là về tệp đó, không phải về web.
    const lastUserMessageText = getMessageText(incoming);
    const hasFiles = incoming?.parts.some((part) => isFileUIPart(part)) ?? false;
    const now = new Date();
    // Câu đem đi tìm, null là không cần tìm. Ba việc bên dưới (xét có tìm không,
    // tính credit, gọi Tavily) phải dùng CHUNG câu này, không thì đếm sai credit.
    let searchQuestion = !hasFiles && needsWebSearch(lastUserMessageText) ? lastUserMessageText : null;
    // Câu nối tiếp một lượt đã tìm web ("còn hôm qua?") thì nhờ Gemini viết lại cho
    // đủ nghĩa: Tavily không đọc được lịch sử trò chuyện.
    const earlier = incoming ? sanitizedMessages.slice(0, sanitizedMessages.lastIndexOf(incoming)) : [];
    if (
      !hasFiles &&
      isFollowUpToSearch(earlier, lastUserMessageText) &&
      (await consumeSearchRewrite(user.id, now))
    ) {
      searchQuestion = await rewriteSearchQuery({
        history: earlier,
        question: lastUserMessageText,
        fallback: searchQuestion,
        userId: user.id,
        signal: req.signal,
      });
    }
    // Hết lượt tìm thì coi như tìm không ra: vẫn trả lời, và model được dặn nói
    // rõ là không tra cứu được.
    const canSearch =
      searchQuestion !== null && (await consumeWebSearch(user.id, searchCredits(searchQuestion), now));
    // Bắt đầu tìm NGAY, chạy song song với lúc chờ GPU bên dưới. Không cần
    // `.catch`: searchWeb không bao giờ ném lỗi.
    const searchPromise = searchQuestion !== null && canSearch
      ? searchWeb(searchQuestion, { now, signal: req.signal, userId: user.id })
      : Promise.resolve([]);

    // Bậc tự host: chờ GPU dậy, không dậy được thì cả lượt này chuyển sang bậc
    // Nhanh. Đặt ở ĐÂY vì hai lý do:
    // - SAU khi đã ghi tin nhắn người dùng: khởi động nguội mất ~26 giây, đóng
    //   tab trong lúc đó thì câu hỏi vẫn còn.
    // - TRƯỚC mọi thứ phụ thuộc model: đổi `selectedModel` ở đây thì cách chuẩn
    //   bị tệp, nhãn dưới câu trả lời, cooldown và tiêu đề đều tự đúng theo
    //   Gemini, không cần nhánh riêng nào phía dưới.
    if (selectedModel.provider === "ollama") {
      const wake = await wakeSelfHosted(selectedModel, req.signal);
      // Người dùng đã bấm Dừng: không còn ai đọc câu trả lời.
      if (wake.state === "aborted") return new Response(null, { status: 499 });

      if (wake.state === "unavailable") {
        await logError("api/chat/self-host-fallback", new Error(wake.reason), {
          userId: user.id,
          detail: selectedModel.id,
        });
        // Từ đây lượt này tiêu hạn mức Google thật, nên phải qua đúng cái trần
        // mà bậc Nhanh đi qua — nếu không, server GPU chết là mở một lối chat
        // Gemini không giới hạn.
        rateLimit = await checkAndConsume(user.id, "fast", willGenerateTitle);
        if (!rateLimit.allowed) {
          // Bậc người dùng CHỌN, không phải bậc dự phòng: họ không hề chọn Nhanh.
          return new Response(formatRateLimited({ ...rateLimit, tier: modelTier, gpuDown: true }), { status: 429 });
        }
        const fallback = await pickModel("fast");
        if (!fallback) return new Response("ALL_MODELS_EXHAUSTED", { status: 429 });
        selectedModel = fallback;
      }
    }

    // Cắt lịch sử TRƯỚC khi gửi lên model, và CHỈ cho model.
    //
    // `sanitizedMessages` (bản đầy đủ) vẫn phải đi nguyên vẹn xuống
    // `originalMessages` bên dưới — đó là thứ quay về màn hình người dùng. Đưa
    // bản đã cắt vào đó sẽ làm tin nhắn cũ biến mất khỏi giao diện ngay giữa
    // lúc đang trò chuyện.
    // Nạp bytes thật vào TRƯỚC khi đưa cho model, và SAU cửa sổ lịch sử: cửa
    // sổ đã bỏ bớt ảnh cũ nên chỉ những tấm thật sự đi lên mới tốn lượt tải.
    // Thiếu bước này, ảnh nạp lên Storage sẽ tới model dưới dạng một địa chỉ
    // /api/attachments mà nó không mở được — tức là người dùng đính ảnh vào để
    // hỏi và nhận về một câu trả lời bịa.
    const webResults = await searchPromise;
    const previousQuestion = sanitizedMessages.findLast(
      (message) => message.role === "user" && message !== incoming && getMessageText(message).trim() !== ""
    );
    // Dòng "mới đọc tới trang…" là của app: để model thấy nó trong câu trả lời cũ
    // thì model tự viết theo.
    const history = sanitizedMessages.map((message) =>
      message.role !== "assistant"
        ? message
        : {
            ...message,
            parts: message.parts.map((part) =>
              part.type === "text" ? { ...part, text: stripUnreadNotice(part.text) } : part
            ),
          }
    );
    const searchScope = { userId: user.id, chatId };
    const search = {
      question: lastUserMessageText,
      previousQuestion: getMessageText(previousQuestion),
      scope: searchScope,
      signal: req.signal,
    };
    const convertedMessages = attachWebResults(
      await convertToModelMessages(
        await inlineStoredFileParts(
          applyHistoryWindow(history, {
            attachmentSizes: sizes,
            // Model tự host có ngữ cảnh nhỏ hơn nhiều, và tràn thì mất phần đầu
            // prompt mà không báo gì.
            maxTextChars: selectedModel.provider === "ollama" ? MAX_LOCAL_HISTORY_CHARS : undefined,
          }),
          // Trần của TIN VỪA GỬI, không phải 4MB của tệp cũ: tệp cũ đã được
          // applyHistoryWindow cắt ở trên, nên ở đây chỉ còn thứ phải tới model.
          MAX_TOTAL_BYTES,
          // Model tự host: Word và PDF được chuẩn bị riêng (chữ có trần, ảnh
          // đánh số, trang PDF có hình được chụp lại), và tệp quá dài thì chỉ gửi
          // các đoạn liên quan tới câu hỏi. Gemini nhận tệp gốc, và chỉ nhận đoạn
          // trích khi tệp dài đã được nạp sẵn từ sau một câu trả lời trước.
          selectedModel.provider === "ollama"
            ? {
                forLocalModel: { question: lastUserMessageText },
                search: {
                  ...search,
                  embedder: novaEmbedder,
                  // Chỉ cho Nova: Gemini không thấy trong đoạn trích thì còn đọc được cả tệp.
                  rephrase: async (query) =>
                    (await consumeRewrite(user.id, now))
                      ? rephraseForDocument(query, { userId: user.id, signal: req.signal })
                      : null,
                },
              }
            : {
                search: {
                  ...search,
                  embedder: geminiEmbedder,
                  indexLater: (files) => after(() => indexInBackground(searchScope, files)),
                },
              }
        )
      ),
      webResults,
      now
    );
    // Model THẬT SỰ trả lời lượt này. Quyết SAU khi đã đổi định dạng: ảnh bóc ra
    // từ một tệp Word chỉ xuất hiện ở đây, không có trong tin nhắn gốc.
    //
    // Từ đây trở xuống mọi chỗ dùng `activeModel`, không dùng `selectedModel`:
    // nhãn dưới câu trả lời, cột `model` trong DB và lượt đặt tiêu đề phải nói
    // đúng model đã viết ra câu trả lời.
    const activeModel = pickActiveModel(
      modelTier,
      selectedModel,
      convertedMessages,
      webResults.length > 0
    );

    // Dựng TRƯỚC khi lọc tin nhắn: với model tự host, độ dài của nó ăn vào cùng
    // ngân sách ngữ cảnh mà ảnh cần.
    const systemPrompt = buildSystemPrompt(chatSession.customInstructions, {
      web: searchQuestion !== null ? { found: webResults.length > 0, now } : undefined,
    });

    // Model tự host: thứ nó không đọc được (ảnh với model chữ, ảnh cũ, PDF
    // hỏng) đổi thành một dòng ghi chú, để nó biết có tệp mà nó không xem được
    // thay vì trả lời như thể không có.
    const modelMessages =
      activeModel.provider === "ollama"
        ? localModelMessages(convertedMessages, {
            keepImages: activeModel.acceptsImages === true,
            // System prompt cũng ăn vào ngữ cảnh — tính vào ngân sách ảnh.
            systemChars: systemPrompt.length,
          })
        : convertedMessages;
    // Ghi token đã tốn của từng lần gọi model. Giữ các Promise lại để onFinish
    // chờ, cùng lý do với `cooldownWrite`.
    const tokenWrites: Promise<void>[] = [];
    const countAs = (kind: TokenUsageKind, model: string) => (count: TokenCount) =>
      void tokenWrites.push(recordTokenUsage({ userId: user.id, kind, model, ...count }));

    // Bọc bộ đếm SÁT model nhất, để nó thấy đúng những gì model gửi ra.
    const countedModel = withTokenCount(
      languageModelFor(activeModel),
      countAs("answer", activeModel.id)
    );
    // Bọc NGOÀI bộ đếm: dòng báo là chữ của app, không phải token của model. Gemini
    // nhận tệp nguyên vẹn nên không bao giờ có dòng này.
    const notice = unreadNotice(modelMessages, MODEL_TIERS[modelTier].label);
    const answerModel = notice ? withUnreadNotice(countedModel, notice) : countedModel;

    // Gọi AI Stream (streamText) & Cấu hình

    const result = streamText({
      // Mọi bậc tìm web theo cùng một cách (web-search.ts). ĐỪNG gắn lại tool
      // `google_search`: gói miễn phí trả 429 cho nó ở mọi model Gemini đang
      // dùng, và `recordCooldown` đọc 429 đó thành "model này hỏng".
      model:
        webResults.length > 0
          ? withWebSources(answerModel, webResults)
          : answerModel,
      // Bấm Dừng (hay đóng tab) là model dừng THẬT. Thiếu dòng này thì chữ chỉ
      // ngừng hiện trên màn hình: đo 23/12/2026, dừng sau 150 ký tự mà GPU vẫn
      // viết tiếp 36 giây, giữ một trong hai chỗ trả lời và tốn tiền thuê.
      abortSignal: req.signal,
      // Giữ mặc định của SDK (2 lần thử lại = 3 lần gọi). Tăng cao hơn giúp
      // vượt qua lúc Gemini quá tải, nhưng backoff luỹ thừa khiến người dùng
      // phải chờ hàng chục giây mới thấy lỗi — thà báo lỗi sớm kèm nút "Thử lại".
      maxRetries: 2,
      // KHÔNG dùng `smoothStream` ở đây: đo thực tế cho thấy nó chặn luồng để rải
      // chữ đều nhịp, kéo tổng thời gian một câu trả lời dài từ ~5.8s lên ~14.8s.
      // Việc làm mượt được xử lý ở client (`useSmoothText`) — chữ đã về máy rồi
      // nên hiện dần không tốn thêm thời gian.
      messages: modelMessages,
      // Prompt gốc và luật ghép lời dặn riêng nằm ở @/lib/system-prompt —
      // tách ra vì phần ghép có luật riêng và đáng được kiểm bằng test.
      system: systemPrompt,
    });

    // Luôn có người đọc luồng ở phía server, kể cả khi client đã ngắt kết nối:
    // nhờ vậy bộ đếm token thấy được luồng kết thúc ra sao. KHÔNG await — chỉ
    // khởi động việc đọc, không chặn việc trả Response.
    //
    // Đóng tab giữa chừng thì chỉ lưu phần chữ đã kịp gửi đi. Nhìn từ server,
    // đóng tab và bấm Dừng là cùng một sự kiện, nên không thể vừa dừng thật vừa
    // viết trọn câu trả lời cho người đóng tab.
    result.consumeStream();

    return createUIMessageStreamResponse({
      stream: result.toUIMessageStream({
        // originalMessages phải đi kèm generateMessageId: thiếu nó thì tin nhắn
        // trả lời được cấp id mới ở mỗi lần gọi, khiến client nhân đôi tin nhắn.
        originalMessages: sanitizedMessages,
        generateMessageId: () => crypto.randomUUID(),
        // Model THẬT SỰ trả lời đi kèm sự kiện `finish` để client hiện nhãn
        // ngay, không phải đợi tải lại trang.
        //
        // `searching` gửi ngay ở phần MỞ ĐẦU luồng, trước khi có chữ nào: đó
        // chính là khoảng người dùng phải chờ và cần được giải thích. Nhãn nhờ
        // vậy dựa trên điều server BIẾT, không phải đoán theo thời gian như bản
        // đầu — bản đó hiện nhầm với mọi câu trả lời chậm.
        //
        messageMetadata: ({ part }) => {
          if (part.type === "start") {
            return { searching: webResults.length > 0, reading: hasDocument(modelMessages) };
          }
          if (part.type === "finish") return { model: activeModel.id };
          return undefined;
        },

        // BẮT BUỘC. Mặc định của SDK là `false`, và thiếu dòng này thì model
        // vẫn tra cứu, câu trả lời vẫn đúng và vẫn mới — nhưng nguồn KHÔNG BAO
        // GIỜ tới client. Không lỗi, không cảnh báo, không gì đỏ. Tính năng
        // trông như đã xong trong khi phần kiểm chứng thì không tồn tại.
        // `tests/chat-route-sources.test.ts` tồn tại để đỏ khi dòng này mất.
        sendSources: true,

        // Lỗi hạn mức xuất hiện Ở ĐÂY, sau khi Response đã trả và header đã gửi
        // — không đặt được status nữa. Chuỗi trả về từ callback này chính là
        // `error.message` mà client nhận được, cùng cơ chế mà
        // "ATTACHMENTS_TOO_LARGE" đang dùng.
        //
        // KHÔNG await được (callback phải trả string đồng bộ). Đua giữa lệnh ghi
        // và lượt gửi lại của client là chấp nhận được: trước khi tới được
        // pickModel, lượt gửi lại phải đi qua mạng, qua supabase.auth.getUser()
        // và qua truy vấn quyền sở hữu — thừa thời gian cho một lệnh upsert đã
        // khởi động từ trước. Và nếu có thua đi nữa thì client còn một lần thử
        // nữa (xem chat-client.tsx).
        onError: ignoreEcho((error) => {
          // Model tự host hỏng GIỮA CHỪNG (GPU đã dậy, xem wakeSelfHosted ở trên)
          // — KHÔNG ghi cooldown. Bảng cooldown sinh ra cho hạn mức
          // Google: một lỗi 404 "model not found" ở đây sẽ bị đọc thành "model
          // đã bị gỡ" và cấm suốt 24 giờ, kể cả khi chủ app pull xong sau một
          // phút.
          if (activeModel.provider === "ollama") {
            // Lượt sau phải hỏi lại server; nếu nó chết thật thì sang Gemini.
            forgetAwake();
            void logError("api/chat/local-model", error, {
              userId: user.id,
              detail: activeModel.id,
            });
            return `${MODEL_TIERS[modelTier].label} vừa gặp lỗi. Vui lòng thử lại.`;
          }
          if (!classifyModelError(error)) {
            // Không await được: callback phải trả string đồng bộ. logError
            // không bao giờ ném nên promise thả nổi ở đây là an toàn — không có
            // unhandled rejection nào sinh ra.
            void logError("api/chat/stream", error, { userId: user.id });
            return "Đã có lỗi khi tạo câu trả lời. Vui lòng thử lại.";
          }
          // Gán vào biến ngoài thay vì bắn-và-quên: onFinish bên dưới sẽ await
          // Promise này trước khi trả lời xong, xem chú thích ở đó.
          cooldownWrite = recordCooldown(activeModel.id, error).catch((cause) => {
            void logError("api/chat/cooldown", cause, { userId: user.id });
          });
          return "MODEL_EXHAUSTED";
        }),
        // Đây là "onFinish" của toUIMessageStream (khác với onFinish của streamText
        // đã xoá ở trên) — chạy cho cả lượt kết thúc bình thường lẫn lượt bị huỷ, và
        // đưa sẵn responseMessage kèm id để ghi thẳng xuống DB, không cần dựng lại
        // từ text thô. Không cần nhánh riêng theo isAborted: dưới đây LUÔN ghi lại
        // những gì đã sinh ra được, kể cả khi bị huỷ giữa chừng — đó chính là mục
        // đích của thay đổi này. Chỉ bỏ qua khi không có gì để hiển thị: vừa không
        // có chữ vừa không có tệp đính kèm.
        onFinish: async ({ responseMessage }) => {
          // Đợi lệnh ghi cooldown (nếu onError đã khởi động) trước khi hàm này
          // trả về: trên runtime serverless (Vercel), tiến trình có thể bị đóng
          // băng ngay khi luồng response đóng lại, mà luồng đóng lại rất nhanh
          // sau khi phần "error" được phát ra — nếu không đợi ở đây, lệnh ghi có
          // thể chưa kịp chạm tới DB thì tiến trình đã bị treo, model vừa 429
          // không được cấm, và request kế tiếp lại chọn trúng nó, đốt thêm một
          // lượt gọi thất bại. `handleUIMessageStreamFinish` của AI SDK await cả
          // onFinish này ở cả nhánh flush() lẫn cancel(), nên await ở đây chỉ giữ
          // response mở thêm vài mili-giây — ĐỪNG xoá dòng này vì tưởng nó thừa.
          await cooldownWrite;
          try {
            const responseText = getMessageText(responseMessage);
            const responseAttachments = getMessageAttachments(responseMessage, user.id, new Map());

            if (responseText || responseAttachments) {
              await db
                .insert(dbMessages)
                .values({
                  id: responseMessage.id,
                  chatId,
                  role: "assistant",
                  content: responseText,
                  attachments: responseAttachments,
                  sources: messageSources(responseMessage),
                  model: activeModel.id,
                })
                .onConflictDoNothing();
            }

            // Đặt tên tiêu đề cho đoạn chat, CHỈ khi tên vẫn còn là mặc định — nghĩa
            // là chạy đúng một lần cho lượt trao đổi đầu tiên, và không bao giờ ghi
            // đè tên người dùng đã tự đổi.
            if (willGenerateTitle && lastUserMessageText) {
              // Hết chỗ trong quỹ Nhanh thì đặt tên bằng đoạn cắt câu hỏi đầu,
              // không gọi model. Đây chính là đường lui mà generateChatTitle vẫn
              // dùng khi lượt gọi hỏng — ở đây đi thẳng vào nó, khỏi tốn lượt.
              //
              // Không có nhánh này thì cạn quỹ Nhanh nghĩa là KHÔNG mở được đoạn
              // chat mới nào trong ngày, kể cả ở bậc Thông minh, vì tin nhắn đầu
              // tiên luôn cần một lượt Nhanh để đặt tên. Mất cái tên nhẹ hơn hẳn
              // mất cả cuộc trò chuyện.
              const newTitle = rateLimit.titleGranted
                ? await generateChatTitle(
                    lastUserMessageText,
                    stripUnreadNotice(responseText),
                    // Bậc tự host đặt tên bằng CHÍNH model vừa trả lời: gọi
                    // Gemini ở đây sẽ làm bậc này vẫn cần API key và vẫn tiêu
                    // hạn mức Google, còn gọi một model Ollama khác thì GPU
                    // phải đẩy model đang trả lời ra khỏi VRAM.
                    activeModel.provider === "ollama"
                      ? withTokenCount(languageModelFor(activeModel), countAs("title", activeModel.id))
                      : withTokenCount(google(TITLE_MODEL), countAs("title", TITLE_MODEL))
                  )
                : truncateAtWord(lastUserMessageText);
              await db
                .update(chats)
                .set({ title: newTitle })
                .where(eq(chats.id, chatId));
            }
          } catch (dbError) {
            await logError("api/chat/save", dbError, { userId: user.id });
          }
          await Promise.all(tokenWrites);
        },
      }),
      headers: {
        // SDK đã tự đặt text/event-stream, cache-control, connection,
        // x-accel-buffering; ở đây chỉ bổ sung charset và no-transform.
        // KHÔNG đặt "Content-Encoding": "none" — "none" không phải giá trị hợp lệ
        // theo chuẩn HTTP (chỉ có gzip/br/deflate/identity), và một mã hoá lạ có
        // thể khiến trình duyệt gom hết body rồi mới hiển thị, phá vỡ streaming.
        // Việc tắt nén đã do `compress: false` trong next.config.ts đảm nhiệm.
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    // Bấm Dừng lúc đang nạp tài liệu: không phải lỗi, và không còn ai chờ trả lời.
    if (req.signal.aborted) return new Response(null, { status: 499 });
    // `userId` lấy từ biến ngoài try: lỗi có thể xảy ra TRƯỚC lúc xác thực
    // (thân request không phải JSON chẳng hạn), lúc đó `user` chưa tồn tại.
    await logError("api/chat", error, { userId });
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
