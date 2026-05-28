import { google } from "@ai-sdk/google";
import { streamText } from "ai";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { eq, and } from "drizzle-orm";

export async function POST(req: Request) {
  try {
    const { messages, chatId } = await req.json();

    if (!messages || !chatId) {
      return new Response("Missing messages or chatId", { status: 400 });
    }

    // 1. Xác thực người dùng thông qua Supabase Auth
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return new Response("Unauthorized", { status: 401 });
    }

    // 2. Bảo mật: Kiểm tra xem phiên chat này có tồn tại và thuộc về user này không
    const chatSession = await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (chatSession.length === 0) {
      return new Response("Chat session not found or unauthorized", { status: 404 });
    }

    // Lấy tin nhắn cuối cùng người dùng gửi lên để lưu vào DB sau
    const lastUserMessage = messages[messages.length - 1];

    // 3. Gọi Gemini 1.5 Flash bằng Vercel AI SDK và trả về stream
    const result = streamText({
      model: google("gemini-1.5-flash"),
      messages,
      system: `Bạn là NovaChat AI, một trợ lý thông minh chuẩn chỉnh, thân thiện và hữu ích.
Hãy trả lời một cách tự nhiên, chi tiết và có cấu trúc rõ ràng. 
Hãy sử dụng định dạng Markdown (như danh sách, in đậm, bảng) để hiển thị thông tin trực quan.
Nếu trả lời code lập trình, hãy bọc trong các block code kèm tên ngôn ngữ tương ứng (ví dụ \`\`\`typescript ... \`\`\`).`,
      onFinish: async ({ text }) => {
        try {
          // Lưu đồng thời tin nhắn mới của User và tin nhắn trả lời của AI vào Database
          await db.insert(dbMessages).values([
            {
              chatId,
              role: "user",
              content: lastUserMessage.content,
            },
            {
              chatId,
              role: "assistant",
              content: text,
            },
          ]);
        } catch (dbError) {
          console.error("Lỗi khi lưu tin nhắn vào Database:", dbError);
        }
      },
    });

    return result.toTextStreamResponse();
  } catch (error) {
    console.error("Lỗi tại API chat:", error);
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
