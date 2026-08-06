import { google } from "@ai-sdk/google";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isFileUIPart,
  streamText,
  type UIMessage,
} from "ai";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import type { MessageAttachment } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

const SAFE_ATTACHMENT_URL_PATTERN = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

function isSafeAttachmentUrl(url: string): boolean {
  if (!SAFE_ATTACHMENT_URL_PATTERN.test(url)) return false;
  const base64Part = url.slice(url.indexOf(",") + 1);
  // Base64 encodes 3 bytes as 4 chars; approximate decoded size without actually decoding.
  const approxBytes = (base64Part.length * 3) / 4;
  return approxBytes <= MAX_ATTACHMENT_BYTES;
}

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
    const sanitizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.filter((part) => !isFileUIPart(part) || isSafeAttachmentUrl(part.url)),
    }));
    const modelMessages = await convertToModelMessages(sanitizedMessages);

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

          // NOTE: this delete-then-reinsert is last-writer-wins across concurrent tabs/requests
          // for the same chat — a stale second request can overwrite messages a newer one already
          // persisted. Acceptable for now (single-user-per-chat usage pattern); revisit if
          // multi-tab/concurrent editing becomes a real use case.
          await db.transaction(async (tx) => {
            await tx.delete(dbMessages).where(eq(dbMessages.chatId, chatId));
            if (rows.length > 0) {
              await tx.insert(dbMessages).values(rows);
            }
          });

          // Cập nhật tiêu đề cuộc trò chuyện nếu tiêu đề hiện tại là mặc định "Cuộc trò chuyện mới"
          const currentChat = chatSession[0];
          if (currentChat && currentChat.title === "Cuộc trò chuyện mới" && lastUserMessageText) {
            // KHÔNG nối "..." vào tiêu đề: sidebar đã làm mờ dần phần chữ tràn ra
            // (xem sidebar-chat-item.tsx), nên dấu ba chấm ghi cứng vào database
            // sẽ hiện lên thừa thãi, và còn dính lại cả khi người dùng đổi tên.
            // Cắt theo ranh giới từ, tối đa 60 ký tự — dài hơn 5 từ như trước để
            // hiệu ứng mờ dần có cái mà hé lộ.
            // Phải DỪNG ở từ đầu tiên không vừa, không được bỏ qua rồi chạy tiếp:
            // làm vậy sẽ nhét lọt một từ ngắn ở phía sau và cho ra câu sai nghĩa
            // (vd "...một cách có", nuốt mất cụm "chi tiết nhất" ở giữa).
            const words = lastUserMessageText.trim().split(/\s+/);
            let newTitle = "";
            for (const word of words) {
              const next = newTitle ? `${newTitle} ${word}` : word;
              if (next.length > 60) break;
              newTitle = next;
            }
            // Tin nhắn đầu là một từ dài hơn 60 ký tự thì đành cắt cứng.
            if (!newTitle) newTitle = words[0].slice(0, 60);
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
