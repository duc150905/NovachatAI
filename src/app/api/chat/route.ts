import { google } from "@ai-sdk/google";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  type UIMessage,
} from "ai";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const runtime = "nodejs";

export const dynamic = "force-dynamic";

const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite";

function getMessageText(message: UIMessage | undefined) {
  return (
    message?.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("") ?? ""
  );
}

export async function POST(req: Request) {
  try {
    const { messages, chatId }: { messages?: UIMessage[]; chatId?: string } = await req.json();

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
    const modelMessages = await convertToModelMessages(messages);

    const result = streamText({
      model: google(GEMINI_MODEL),
      messages: modelMessages,
      system: `Bạn là NovaChat AI, một trợ lý thông minh, thân thiện và hữu ích.
Hãy trả lời tự nhiên, chi tiết và có cấu trúc rõ ràng.
Hãy sử dụng Markdown như danh sách, in đậm, bảng để hiển thị thông tin trực quan.
Nếu trả lời code lập trình, hãy bọc trong code block kèm tên ngôn ngữ tương ứng.`,
      onFinish: async ({ text }) => {
        try {
          if (!lastUserMessageText || !text) return;

          await db.insert(dbMessages).values([
            {
              chatId,
              role: "user",
              content: lastUserMessageText,
            },
            {
              chatId,
              role: "assistant",
              content: text,
            },
          ]);

          // Cập nhật tiêu đề cuộc trò chuyện nếu tiêu đề hiện tại là mặc định "Cuộc trò chuyện mới"
          const currentChat = chatSession[0];
          if (currentChat && currentChat.title === "Cuộc trò chuyện mới") {
            const words = lastUserMessageText.trim().split(/\s+/);
            const newTitle = words.slice(0, 5).join(" ") + (words.length > 5 ? "..." : "");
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
        "Content-Type": "text/event-stream; charset=utf-8",
        "Content-Encoding": "none",
        "X-Accel-Buffering": "no",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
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
