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
import { db } from "@/db";
import { chats, messages as dbMessages, userSettings } from "@/db/schema";
import type { MessageAttachment } from "@/db/schema";
// Danh sách kiểu tệp và giới hạn dung lượng dùng chung với client (src/lib/attachments.ts),
// để hai bên không bao giờ lệch nhau.
import { isSafeAttachmentUrl, MAX_TOTAL_BYTES, attachmentUrlBytes } from "@/lib/attachments";
import { and, eq, gt } from "drizzle-orm";
import { isQuotaTier, MODEL_TIERS, toModelTier, TITLE_MODEL } from "@/lib/models";
import { hasRecentImage, languageModelFor, localModelMessages, wakeSelfHosted } from "@/lib/model-provider";
import { forgetAwake } from "@/lib/model-wakeup";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { checkAndConsume, type RateLimitDecision } from "@/lib/rate-limit";
import { formatRateLimited } from "@/lib/rate-limit-notice";
import { classifyModelError, pickModel, recordCooldown } from "@/lib/model-cooldown";
import { applyHistoryWindow } from "@/lib/history-window";
import { buildSystemPrompt } from "@/lib/system-prompt";
import { pathFromAttachmentHref } from "@/lib/attachment-source";
import { isPathOwnedBy } from "@/lib/storage-paths";
import { inlineStoredFileParts, storedObjectSizes } from "@/lib/attachment-bytes";
import { MAX_HISTORY_ATTACHMENT_BYTES } from "@/lib/history-window";
import { messageSources } from "@/lib/message-sources";
import { searchEntryPointFrom } from "@/lib/search-entry-point";
import { needsWebSearch } from "@/lib/needs-web-search";
import { logError } from "@/lib/error-log";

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

export async function POST(req: Request) {
  // Ngoài try một cách CỐ Ý: khối catch cuối hàm cần biết ai gặp lỗi, mà nó
  // cũng bắt cả những lỗi xảy ra trước lúc xác thực xong.
  let userId: string | null = null;

  try {
    // Kiểm tra Dữ liệu & Xác thực Người dùng (Auth Check)
    const {
      messages,
      chatId,
      truncateAfterMessageId,
      tier,
    }: {
      messages?: UIMessage[];
      chatId?: string;
      truncateAfterMessageId?: string;
      tier?: unknown;
    } = await req.json();

    if (!messages?.length || !chatId) {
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
    // Các bậc tự host không đi qua đây: chúng chạy trên GPU của chủ app, không tiêu
    // hạn mức Google nào, nên không có quỹ nào để đếm. Đặt tiêu đề cũng luôn
    // được phép vì lượt đó cũng chạy trên cùng máy.
    let rateLimit: RateLimitDecision = isQuotaTier(modelTier)
      ? await checkAndConsume(user.id, modelTier, willGenerateTitle)
      : { allowed: true, titleGranted: true };
    if (!rateLimit.allowed) {
      return new Response(
        formatRateLimited(rateLimit.reason, rateLimit.tier, rateLimit.alternative),
        {
          status: 429,
        }
      );
    }

    // Chọn model SAU khi đã kiểm quyền sở hữu: chỉ tới đây mới chắc chắn request
    // này hợp lệ và đáng tiêu một lượt gọi.
    //
    // Cả chuỗi cạn thì trả lỗi ngay tại đây — đây là đường báo lỗi DUY NHẤT còn
    // đặt được HTTP status, vì mọi lỗi sau khi streamText chạy đều xảy ra khi
    // header đã gửi đi rồi.
    // Câu hỏi này có cần thông tin thay đổi theo thời gian không — quyết TRƯỚC
    // khi chọn model, vì chính nó quyết định chọn model nào.
    //
    // Chỉ nhìn tin nhắn CUỐI của người dùng, không nhìn cả lịch sử: hỏi "giá
    // vàng hôm nay" rồi hỏi tiếp "viết hàm sắp xếp" thì lượt sau không còn cần
    // tra cứu nữa, mà quét cả lịch sử sẽ giữ nguyên trạng thái "đang tra cứu"
    // tới hết cuộc trò chuyện.
    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
    const lastUserMessageText = getMessageText(lastUserMessage);
    const canTraCuu = needsWebSearch(lastUserMessageText);

    // `preferSearch` chỉ SẮP LẠI thứ tự, không lọc bỏ mắt xích nào — model tra
    // cứu được có thể đang bị cấm hoặc cạn hạn mức, và lúc đó thà một câu trả
    // lời không nguồn còn hơn không có câu nào.
    let selectedModel = await pickModel(modelTier, new Date(), { preferSearch: canTraCuu });
    if (!selectedModel) {
      return new Response("ALL_MODELS_EXHAUSTED", { status: 429 });
    }

    // Giữ Promise của lệnh ghi cooldown (nếu có) để onFinish bên dưới await được
    // — xem chú thích tại chỗ await để biết lý do.
    let cooldownWrite: Promise<unknown> | null = null;

    /**
     * Khối gợi ý tìm kiếm của lượt này, bắt được từ luồng để gửi kèm metadata.
     *
     * Cần biến ngoài vì nó tới ở part `finish-step` (nơi duy nhất mang
     * `providerMetadata`) còn metadata thì phát ở part `finish`, muộn hơn một
     * nhịp. Xem chú thích tại `messageMetadata` bên dưới.
     */
    let liveSearchEntryPoint: string | null = null;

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

    // truncateAfterMessageId đến từ client nên không được tin cậy mù quáng: tra
    // tin nhắn mốc PHẢI giới hạn trong đúng đoạn chat này, nếu không một client có
    // thể truyền id tin nhắn thuộc cuộc trò chuyện của người khác để xoá nó. Không
    // tìm thấy trong đoạn chat này thì không xoá gì cả, cứ tiếp tục lượt chat.
    if (truncateAfterMessageId) {
      const referenceMessage = await db
        .select({ createdAt: dbMessages.createdAt })
        .from(dbMessages)
        .where(and(eq(dbMessages.id, truncateAfterMessageId), eq(dbMessages.chatId, chatId)))
        .limit(1);

      if (referenceMessage.length > 0) {
        await db
          .delete(dbMessages)
          .where(and(eq(dbMessages.chatId, chatId), gt(dbMessages.createdAt, referenceMessage[0].createdAt)));
      }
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
          return new Response(
            formatRateLimited(rateLimit.reason, rateLimit.tier, rateLimit.alternative),
            { status: 429 }
          );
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
    const convertedMessages = await convertToModelMessages(
      await inlineStoredFileParts(
        applyHistoryWindow(sanitizedMessages, { attachmentSizes: sizes }),
        MAX_HISTORY_ATTACHMENT_BYTES,
        // Model tự host: Word và PDF được chuẩn bị riêng (chữ có trần, ảnh
        // đánh số, trang PDF có hình được chụp lại). Gemini nhận tệp gốc.
        selectedModel.provider === "ollama"
          ? { forLocalModel: { question: lastUserMessageText } }
          : {}
      )
    );
    // Model THẬT SỰ trả lời lượt này. Ở bậc tự host, lượt có ảnh gần đây được
    // chuyển sang model nhìn ảnh của bậc; mọi lượt khác giữ mắt xích đã chọn.
    // Quyết SAU khi đã đổi định dạng: ảnh bóc ra từ một tệp Word cũng chỉ xuất
    // hiện ở đây, không có trong tin nhắn gốc.
    //
    // Từ đây trở xuống mọi chỗ dùng `activeModel`, không dùng `selectedModel`:
    // nhãn dưới câu trả lời, cột `model` trong DB và lượt đặt tiêu đề phải nói
    // đúng model đã viết ra câu trả lời.
    const visionModel = MODEL_TIERS[modelTier].visionModel;
    const activeModel =
      selectedModel.provider === "ollama" && visionModel && hasRecentImage(convertedMessages)
        ? visionModel
        : selectedModel;

    // Lượt này CÓ tra cứu hay không — một biến duy nhất cho cả ba chỗ dùng tới
    // nó: gắn tool, ghép lời dặn, và báo xuống client để hiện nhãn. Ba chỗ đó
    // mà tính riêng thì sớm muộn sẽ lệch nhau, và nhãn sẽ nói dối.
    const dangTraCuu = canTraCuu && activeModel.supportsSearch === true;
    // Dựng TRƯỚC khi lọc tin nhắn: với model tự host, độ dài của nó ăn vào cùng
    // ngân sách ngữ cảnh mà ảnh cần.
    const systemPrompt = buildSystemPrompt(chatSession.customInstructions, { canSearch: dangTraCuu });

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
    // Gọi AI Stream (streamText) & Cấu hình

    const result = streamText({
      model: languageModelFor(activeModel),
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
      // Lời dặn về tìm kiếm chỉ ghép vào khi model THẬT SỰ được gắn tool ngay
      // bên dưới — hai chỗ này phải luôn cùng một điều kiện.
      system: systemPrompt,
      // Tìm kiếm web. Model TỰ QUYẾT khi nào cần tra cứu — không có nút bật/tắt.
      //
      // CÓ ĐIỀU KIỆN, và điều kiện này là thứ giữ cho app sống: chỉ
      // `gemini-2.5-flash` có hạn mức Search grounding (xem `supportsSearch`
      // trong models.ts). Gửi tool cho một model họ Gemini 3.x thì lượt nào
      // cũng 429, `recordCooldown` đọc 429 thành "model này hỏng" rồi cấm lần
      // lượt từng mắt xích cho tới khi cạn chuỗi — người dùng nhận
      // ALL_MODELS_EXHAUSTED. Một dòng `tools:` vô điều kiện làm sập cả app.
      ...(dangTraCuu ? { tools: { google_search: google.tools.googleSearch({}) } } : {}),
    });

    // Bảo đảm luồng vẫn được tiêu thụ ở phía server khi client ngắt kết nối giữa
    // chừng (đóng tab, mất mạng), để callback onFinish bên dưới vẫn chạy và phần
    // đã sinh ra kịp được lưu lại. KHÔNG await — chỉ cần khởi động việc tiêu thụ
    // trước khi trả Response, không chặn việc trả về.
    //
    // Lưu ý điều này KHÔNG lưu trọn câu trả lời khi đóng tab: việc lưu gắn vào
    // toUIMessageStream, mà luồng đó bị huỷ cùng lúc với HTTP response, nên
    // callback chạy với đúng phần đã kịp đi qua. Muốn đủ chữ thì phải chuyển
    // việc lưu sang onFinish của streamText — đã cân nhắc và CỐ Ý không làm:
    // nhìn từ server, đóng tab và bấm nút Dừng là cùng một sự kiện, nên làm vậy
    // sẽ khiến bấm Dừng cũng lưu trọn câu trả lời, tức nút Dừng như không có tác
    // dụng. Mất vài chữ cuối khi lỡ đóng tab là cái giá nhẹ hơn.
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
        // Khối gợi ý tìm kiếm thì đi kèm `finish`, không qua part riêng: nó chỉ
        // nằm trong `providerMetadata`, mà thứ đó tới ở `finish-step` — sớm hơn
        // `finish` một nhịp. Bắt tại đó rồi phát CÙNG `model`, để mỗi loại
        // metadata chỉ phát đúng một lần; phát `model` ở hai chỗ thì kết quả
        // phụ thuộc cách SDK trộn hai object, thứ không có gì bảo đảm.
        //
        // Không có nhánh `finish-step` thì khối gợi ý chỉ hiện sau khi tải lại
        // trang — vắng mặt đúng lúc người dùng đang đọc câu trả lời vừa xong.
        messageMetadata: ({ part }) => {
          if (part.type === "start") return { searching: dangTraCuu };
          if (part.type === "finish-step") {
            liveSearchEntryPoint = searchEntryPointFrom(part.providerMetadata);
            return undefined;
          }
          if (part.type !== "finish") return undefined;
          return {
            model: activeModel.id,
            ...(liveSearchEntryPoint ? { searchEntryPoint: liveSearchEntryPoint } : {}),
          };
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
        onError: (error) => {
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
            return "Model tự host vừa gặp lỗi. Vui lòng thử lại.";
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
        },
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

            // Khối gợi ý tìm kiếm KHÔNG đi theo đường của nguồn. Nguồn xuống
            // client dưới dạng part `source-url` nhờ `sendSources`, còn khối này
            // chỉ nằm trong providerMetadata của kết quả streamText — không có
            // part nào mang nó đi, nên phải đọc riêng ở đây.
            //
            // `.catch` KHÔNG tuỳ chọn: trên nhánh 429 → MODEL_EXHAUSTED promise
            // này reject, và một unhandled rejection ở runtime serverless có thể
            // giết tiến trình trước khi lệnh ghi bên dưới chạm được database —
            // đúng cái bẫy mà `await cooldownWrite` phía trên đã phải xử lý.
            // `Promise.resolve` bọc ngoài vì `providerMetadata` là PromiseLike,
            // không phải Promise thật — nó không có `.catch`.
            const providerMeta = await Promise.resolve(result.providerMetadata).catch(
              () => undefined
            );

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
                  searchEntryPoint: searchEntryPointFrom(providerMeta),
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
                    responseText,
                    // Bậc tự host đặt tên bằng CHÍNH model vừa trả lời: gọi
                    // Gemini ở đây sẽ làm bậc này vẫn cần API key và vẫn tiêu
                    // hạn mức Google, còn gọi một model Ollama khác thì GPU
                    // phải đẩy model đang trả lời ra khỏi VRAM.
                    activeModel.provider === "ollama"
                      ? languageModelFor(activeModel)
                      : google(TITLE_MODEL)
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
    // `userId` lấy từ biến ngoài try: lỗi có thể xảy ra TRƯỚC lúc xác thực
    // (thân request không phải JSON chẳng hạn), lúc đó `user` chưa tồn tại.
    await logError("api/chat", error, { userId });
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
