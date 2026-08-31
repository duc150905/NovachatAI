import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import { buildChatDocx } from "@/lib/docx/chat-document";
import {
  prepareAttachmentsForDocument,
  MAX_EMBEDDED_IMAGE_BYTES,
} from "@/lib/attachment-bytes";
import { logError } from "@/lib/error-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cùng lý do như route PDF: chats.id là cột uuid, truyền chuỗi sai dạng xuống
// driver Postgres sẽ ném lỗi "invalid input syntax for type uuid" thay vì trả
// về rỗng như một điều kiện WHERE bình thường.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Giữ đúng con số của route PDF. Lý do đầy đủ nằm ở đó: cột attachments chứa
// data URL, đọc không giới hạn số dòng đủ làm chết tiến trình Node và kéo theo
// cả request của người dùng khác.
const MAX_EXPORTED_MESSAGES = 500;

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Ghép tên tệp cho phần tải xuống — cùng cách route PDF làm.
 *
 * Trả về HAI dạng vì header HTTP chỉ an toàn với ASCII: `filename=` đã bỏ dấu
 * cho trình duyệt cũ, và `filename*` theo RFC 5987 giữ nguyên tiếng Việt cho
 * trình duyệt hiện đại.
 */
function contentDisposition(title: string, date: Date) {
  // Cùng timezone với ngày in trong thân tài liệu, để tên tệp và nội dung không
  // bao giờ lệch nhau một ngày quanh nửa đêm UTC.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: PDF_TIMEZONE }).format(date);
  const pretty = `${title} - ${day}.docx`;
  const ascii = pretty
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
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
  // Ngoài try vì khối catch cuối hàm cần biết ai gặp lỗi — xem route /api/chat.
  let userId: string | null = null;

  try {
    const { chatId } = await params;
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return new Response("Unauthorized", { status: 401 });
    }
    userId = user.id;

    // 404 chứ không phải 400 cho chuỗi sai dạng: hai response khác nhau biến
    // endpoint thành công cụ dò — thử lần lượt rồi nhìn mã trạng thái là biết
    // một uuid có tồn tại trong hệ thống hay không, dù không có quyền xem nó.
    if (!UUID_RE.test(chatId)) {
      return new Response("Not found", { status: 404 });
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

    // +1 để biết có bị cắt hay không mà không cần một query COUNT riêng.
    const rows = await db
      .select()
      .from(dbMessages)
      .where(eq(dbMessages.chatId, chatId))
      .orderBy(asc(dbMessages.createdAt))
      .limit(MAX_EXPORTED_MESSAGES + 1);

    const truncated = rows.length > MAX_EXPORTED_MESSAGES;
    const limitedRows = truncated ? rows.slice(0, MAX_EXPORTED_MESSAGES) : rows;

    // Tải trước bytes của ảnh nằm trên Storage. Phải TRƯỚC khi dựng tài liệu:
    // cả hai bộ dựng đều đồng bộ, không có chỗ nào để await vào giữa chừng.
    // Ảnh còn ở dạng data URL không tốn lượt tải nào.
    const storedBytes = await prepareAttachmentsForDocument(
      limitedRows.flatMap((row) => row.attachments ?? []),
      MAX_EMBEDDED_IMAGE_BYTES
    );

    const buffer = await buildChatDocx({
      title: chat.title,
      createdAt: chat.createdAt,
      messages: limitedRows.map((row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        attachments: row.attachments,
        // Mối nối. Bộ dựng biết in nguồn, hàng database có nguồn — thiếu dòng
        // này thì cả hai đầu vẫn đúng mà bản xuất vẫn trống, đúng hình dạng lỗi
        // của vụ `attachmentSizes` trong AGENTS.md.
        sources: row.sources,
      })),
      truncated,
      storedBytes,
    });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": DOCX_MIME,
        "Content-Disposition": contentDisposition(chat.title, chat.createdAt),
      },
    });
  } catch (error) {
    await logError("export/docx", error, { userId });
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
