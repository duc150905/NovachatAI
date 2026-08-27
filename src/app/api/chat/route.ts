import { google } from "@ai-sdk/google";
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
import { chats, messages as dbMessages } from "@/db/schema";
import type { MessageAttachment } from "@/db/schema";
// Danh sách kiểu tệp và giới hạn dung lượng dùng chung với client (src/lib/attachments.ts),
// để hai bên không bao giờ lệch nhau.
import { isSafeAttachmentUrl, MAX_TOTAL_BYTES, attachmentUrlBytes } from "@/lib/attachments";
import { and, eq, gt } from "drizzle-orm";
import { toModelTier, TITLE_MODEL } from "@/lib/models";
import { DEFAULT_CHAT_TITLE } from "@/lib/chat-title";
import { checkAndConsume } from "@/lib/rate-limit";
import { formatRateLimited } from "@/lib/rate-limit-notice";
import { classifyModelError, pickModel, recordCooldown } from "@/lib/model-cooldown";
import { applyHistoryWindow } from "@/lib/history-window";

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
async function generateChatTitle(userText: string, assistantText: string): Promise<string> {
  const fallback = truncateAtWord(userText);

  try {
    const { text } = await generateText({
      model: google(TITLE_MODEL),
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
    console.error("Không sinh được tiêu đề đoạn chat, dùng tin nhắn đầu:", error);
    return fallback;
  }
}

function getMessageAttachments(message: UIMessage): MessageAttachment[] | null {
  const fileParts = message.parts.filter(isFileUIPart).filter((part) => isSafeAttachmentUrl(part.url));
  if (fileParts.length === 0) return null;
  return fileParts.map((part) => ({
    mediaType: part.mediaType,
    filename: part.filename,
    url: part.url,
  }));
}

export async function POST(req: Request) {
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
    // Kiểm tra Quyền Sở Hữu Đoạn Chat
    const chatSession = await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (chatSession.length === 0) {
      return new Response("Chat session not found or unauthorized", { status: 404 });
    }

    // Đoạn chat còn mang tên mặc định nghĩa là lượt này sẽ kèm một lượt gọi đặt
    // tiêu đề — tức là tốn HAI lượt chứ không phải một. Tính ở đây rồi dùng lại
    // ở onFinish bên dưới, để trần lượt và việc đặt tên không thể lệch nhau.
    const willGenerateTitle = chatSession[0].title === DEFAULT_CHAT_TITLE;
    const modelTier = toModelTier(tier);

    // Trần lượt gọi model. Đặt SAU khi kiểm quyền sở hữu vì chỉ tới đây mới biết
    // request này tốn mấy lượt, và TRƯỚC pickModel vì không có lý do gì đi chọn
    // model cho một request sắp bị từ chối.
    const rateLimit = await checkAndConsume(user.id, modelTier, willGenerateTitle);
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
    const selectedModel = await pickModel(modelTier);
    if (!selectedModel) {
      return new Response("ALL_MODELS_EXHAUSTED", { status: 429 });
    }

    // Giữ Promise của lệnh ghi cooldown (nếu có) để onFinish bên dưới await được
    // — xem chú thích tại chỗ await để biết lý do.
    let cooldownWrite: Promise<unknown> | null = null;

    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
    const lastUserMessageText = getMessageText(lastUserMessage);
    // Làm sạch File & chuyển Đổi Format Tin Nhắn Cho AI
    const sanitizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.filter((part) => !isFileUIPart(part) || isSafeAttachmentUrl(part.url)),
    }));

    // Chỉ kiểm tra tin nhắn vừa gửi lên, KHÔNG kiểm tra cả cuộc trò chuyện: client gửi
    // lại toàn bộ lịch sử ở mỗi lượt, nên soi cả mảng sẽ đem luật mới áp ngược lên dữ
    // liệu cũ — một tin nhắn lưu từ trước mà vượt trần sẽ chặn cứng mọi lượt chat sau
    // đó, trong khi không có cách nào gỡ tệp khỏi tin nhắn cũ.
    const incoming = [...sanitizedMessages].reverse().find((message) => message.role === "user");
    const incomingBytes = incoming
      ? incoming.parts
          .filter(isFileUIPart)
          .reduce((sum, part) => sum + attachmentUrlBytes(part.url), 0)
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
      const incomingAttachments = getMessageAttachments(incoming);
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

    // Cắt lịch sử TRƯỚC khi gửi lên model, và CHỈ cho model.
    //
    // `sanitizedMessages` (bản đầy đủ) vẫn phải đi nguyên vẹn xuống
    // `originalMessages` bên dưới — đó là thứ quay về màn hình người dùng. Đưa
    // bản đã cắt vào đó sẽ làm tin nhắn cũ biến mất khỏi giao diện ngay giữa
    // lúc đang trò chuyện.
    const modelMessages = await convertToModelMessages(applyHistoryWindow(sanitizedMessages));
    // Gọi AI Stream (streamText) & Cấu hình
    const result = streamText({
      model: google(selectedModel.id),
      // Giữ mặc định của SDK (2 lần thử lại = 3 lần gọi). Tăng cao hơn giúp
      // vượt qua lúc Gemini quá tải, nhưng backoff luỹ thừa khiến người dùng
      // phải chờ hàng chục giây mới thấy lỗi — thà báo lỗi sớm kèm nút "Thử lại".
      maxRetries: 2,
      // KHÔNG dùng `smoothStream` ở đây: đo thực tế cho thấy nó chặn luồng để rải
      // chữ đều nhịp, kéo tổng thời gian một câu trả lời dài từ ~5.8s lên ~14.8s.
      // Việc làm mượt được xử lý ở client (`useSmoothText`) — chữ đã về máy rồi
      // nên hiện dần không tốn thêm thời gian.
      messages: modelMessages,
      // LaTeX giờ ĐƯỢC PHÉP. Dòng này trước đây cấm tiệt, vì không đầu ra nào
      // của app hiển thị được toán — model viết "$O(n \log n)$" thì cả ba nơi
      // in ra nguyên xi cả dấu đô la lẫn gạch chéo, và hỏi về độ phức tạp thuật
      // toán là dính ngay.
      //
      // Nay cả ba đường đều nhận được: bộ phân tích dùng chung đã bật
      // remark-math nên node công thức tới được cả ba bộ dựng; màn hình vẽ
      // công thức thật bằng KaTeX (markdown-content.tsx), còn PDF và Word đổi
      // sang chữ đọc được (lib/markdown/tex-to-text.ts).
      //
      // Ví dụ trong prompt vẫn phải viết `\\log` (hai gạch chéo trong nguồn) —
      // template literal của JS nuốt gạch chéo của chuỗi thoát không hợp lệ,
      // nên `\log` sẽ tới model thành "log" và ví dụ mất hết ý nghĩa.
      system: `Bạn là NovaChat AI, một trợ lý thông minh, thân thiện và hữu ích.
Hãy trả lời tự nhiên, chi tiết và có cấu trúc rõ ràng.
Hãy sử dụng Markdown như danh sách, in đậm, bảng để hiển thị thông tin trực quan.
Nếu trả lời code lập trình, hãy bọc trong code block kèm tên ngôn ngữ tương ứng.
Với công thức toán, hãy dùng LaTeX: "$...$" cho công thức nằm trong câu, "$$...$$"
cho công thức đứng riêng một dòng. Ví dụ: độ phức tạp $O(n \\log n)$, diện tích
hình tròn $A = \\pi r^2$.
Chỉ dùng LaTeX cho thứ THẬT SỰ là công thức. Tên biến, tên hàm hay đoạn mã lẻ thì
vẫn đặt trong dấu backtick như trước: \`arr[i]\`, \`std::sort()\`.`,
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
        messageMetadata: ({ part }) =>
          part.type === "finish" ? { model: selectedModel.id } : undefined,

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
          if (!classifyModelError(error)) {
            console.error("Lỗi khi sinh câu trả lời:", error);
            return "Đã có lỗi khi tạo câu trả lời. Vui lòng thử lại.";
          }
          // Gán vào biến ngoài thay vì bắn-và-quên: onFinish bên dưới sẽ await
          // Promise này trước khi trả lời xong, xem chú thích ở đó.
          cooldownWrite = recordCooldown(selectedModel.id, error).catch((cause) => {
            console.error("Không ghi được cooldown:", cause);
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
            const responseAttachments = getMessageAttachments(responseMessage);
            if (responseText || responseAttachments) {
              await db
                .insert(dbMessages)
                .values({
                  id: responseMessage.id,
                  chatId,
                  role: "assistant",
                  content: responseText,
                  attachments: responseAttachments,
                  model: selectedModel.id,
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
                ? await generateChatTitle(lastUserMessageText, responseText)
                : truncateAtWord(lastUserMessageText);
              await db
                .update(chats)
                .set({ title: newTitle })
                .where(eq(chats.id, chatId));
            }
          } catch (dbError) {
            console.error("Error saving chat messages:", dbError);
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
    console.error("Chat API error:", error);
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
