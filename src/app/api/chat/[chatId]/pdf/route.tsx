import { renderToBuffer } from "@react-pdf/renderer";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ChatDocument } from "@/lib/pdf/chat-document";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ghép tên tệp cho phần tải xuống.
 *
 * Trả về HAI dạng vì header HTTP chỉ an toàn với ASCII: `filename=` đã bỏ dấu
 * cho trình duyệt cũ, và `filename*` theo RFC 5987 giữ nguyên tiếng Việt cho
 * trình duyệt hiện đại. Chỉ đưa dạng có dấu thì một số trình duyệt lưu ra tên rác.
 */
function contentDisposition(title: string, date: Date) {
  const day = date.toISOString().slice(0, 10);
  const pretty = `${title} - ${day}.pdf`;
  const ascii = pretty
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/"/g, "'");
  const encoded = encodeURIComponent(pretty);

  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ chatId: string }> }
) {
  const { chatId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Endpoint này trả về TOÀN BỘ nội dung một cuộc trò chuyện, nên bước kiểm
  // quyền là thứ duy nhất chặn việc đổi chatId trên URL để đọc chat người khác.
  const chatRows = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
    .limit(1);

  if (chatRows.length === 0) {
    return new Response("Not found", { status: 404 });
  }

  const chat = chatRows[0];

  const rows = await db
    .select()
    .from(dbMessages)
    .where(eq(dbMessages.chatId, chatId))
    .orderBy(asc(dbMessages.createdAt));

  registerPdfFonts();

  const buffer = await renderToBuffer(
    <ChatDocument
      title={chat.title}
      createdAt={chat.createdAt}
      messages={rows.map((row) => ({ id: row.id, role: row.role, content: row.content }))}
    />
  );

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(chat.title, chat.createdAt),
    },
  });
}
