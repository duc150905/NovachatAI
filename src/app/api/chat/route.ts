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
import { and, eq } from "drizzle-orm";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

const VALID_ROLES = new Set(["system", "user", "assistant", "tool"]);

function isValidRole(role: string): role is "system" | "user" | "assistant" | "tool" {
  return VALID_ROLES.has(role);
}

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
      model: google(GEMINI_MODEL),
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
    const { messages, chatId }: { messages?: UIMessage[]; chatId?: string } =
      await req.json();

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
    const modelMessages = await convertToModelMessages(sanitizedMessages);
    // Gọi AI Stream (streamText) & Cấu hình
    const result = streamText({
      model: google(GEMINI_MODEL),
      // Giữ mặc định của SDK (2 lần thử lại = 3 lần gọi). Tăng cao hơn giúp
      // vượt qua lúc Gemini quá tải, nhưng backoff luỹ thừa khiến người dùng
      // phải chờ hàng chục giây mới thấy lỗi — thà báo lỗi sớm kèm nút "Thử lại".
      maxRetries: 2,
      // KHÔNG dùng `smoothStream` ở đây: đo thực tế cho thấy nó chặn luồng để rải
      // chữ đều nhịp, kéo tổng thời gian một câu trả lời dài từ ~5.8s lên ~14.8s.
      // Việc làm mượt được xử lý ở client (`useSmoothText`) — chữ đã về máy rồi
      // nên hiện dần không tốn thêm thời gian.
      messages: modelMessages,
      system: `Bạn là NovaChat AI, một trợ lý thông minh, thân thiện và hữu ích.
Hãy trả lời tự nhiên, chi tiết và có cấu trúc rõ ràng.
Hãy sử dụng Markdown như danh sách, in đậm, bảng để hiển thị thông tin trực quan.
Nếu trả lời code lập trình, hãy bọc trong code block kèm tên ngôn ngữ tương ứng.`,
      onFinish: async ({ text }) => {
        try {
          // Chuẩn bị danh sách các bản ghi (records) dữ liệu tin nhắn để chuẩn bị chèn (bulk insert/save) hàng loạt vào Cơ sở dữ liệu (Database).
          const baseTime = Date.now();
          const rows = messages
            .filter((message) => isValidRole(message.role))
            .map((message, index) => ({
              chatId,
              role: message.role,
              content: getMessageText(message),
              attachments: getMessageAttachments(message),
              createdAt: new Date(baseTime + index),
            }));

          if (text) {
            rows.push({
              chatId,
              role: "assistant" as const,
              content: text,
              attachments: null,
              createdAt: new Date(baseTime + rows.length),
            });
          }
          // Lưu Tin Nhắn Vào Database & Đặt Tiêu Đề
          await db.transaction(async (tx) => {
            await tx.delete(dbMessages).where(eq(dbMessages.chatId, chatId));
            if (rows.length > 0) {
              await tx.insert(dbMessages).values(rows);
            }
          });

          // Đặt tên tiêu đề cho đoạn chat, CHỈ khi tên vẫn còn là mặc định — nghĩa là chạy
          // đúng một lần cho lượt trao đổi đầu tiên, và không bao giờ ghi đè tên
          // người dùng đã tự đổi.
          const currentChat = chatSession[0];
          if (currentChat && currentChat.title === "Cuộc trò chuyện mới" && lastUserMessageText) {
            const newTitle = await generateChatTitle(lastUserMessageText, text);
            await db
              .update(chats)
              .set({ title: newTitle })
              .where(eq(chats.id, chatId));
          }
        } catch (dbError) {
          console.error("Error saving chat messages:", dbError);
        }
      },
    });

    return createUIMessageStreamResponse({
      stream: result.toUIMessageStream(),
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
