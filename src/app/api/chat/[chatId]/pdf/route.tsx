import { renderToBuffer } from "@react-pdf/renderer";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ChatDocument, PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import {
  prepareAttachmentsForDocument,
  MAX_EMBEDDED_IMAGE_BYTES,
} from "@/lib/attachment-bytes";
import { logError } from "@/lib/error-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// chats.id là cột uuid (src/db/schema.ts) — truyền một chuỗi không đúng dạng
// uuid xuống driver Postgres sẽ ném lỗi "invalid input syntax for type uuid"
// thay vì trả về rỗng như một điều kiện WHERE bình thường. Kiểm tra hình dạng
// trước khi query để lỗi đó không bao giờ xảy ra, thay vì bắt exception.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Trần số tin nhắn đọc cho MỘT lần xuất PDF.
 *
 * `db.select().from(dbMessages)` trước đây KHÔNG có LIMIT, và cột `attachments`
 * được chọn cùng — mỗi data URL trong đó được vật chất hoá đầy đủ trong bộ nhớ
 * Node trước khi `ChatDocument` kịp tính đến trần 10MB ảnh nhúng (xem
 * MAX_EMBEDDED_IMAGE_BYTES ở chat-document.tsx — trần đó chặn ĐẦU RA, không
 * chặn bước đọc này). `attachments.ts` cho phép 15MB/tin nhắn, nên 20 tin
 * nhắn cỡ đó đã là ~300MB — đủ làm chết tiến trình Node, kéo theo cả request
 * của người dùng khác chứ không chỉ export này thất bại.
 *
 * 500 được chọn vì đa số cuộc trò chuyện thực tế chỉ vài chục đến vài trăm
 * lượt; số này đủ rộng để không cắt cụt các cuộc trò chuyện dài bình thường,
 * trong khi vẫn đưa ra một trần cố định thay vì không trần gì cả. Đây KHÔNG
 * phải một trần byte chặt — một cuộc trò chuyện 500 tin nhắn toàn tệp đính
 * kèm tối đa vẫn có thể nặng hàng GB; nếu con số này sau này vẫn không đủ,
 * hướng đúng là giới hạn theo tổng byte (như MAX_TOTAL_BYTES ở attachments.ts
 * làm cho một tin nhắn) chứ không phải chỉ đếm dòng.
 */
const MAX_EXPORTED_MESSAGES = 500;

/**
 * Ghép tên tệp cho phần tải xuống.
 *
 * Trả về HAI dạng vì header HTTP chỉ an toàn với ASCII: `filename=` đã bỏ dấu
 * cho trình duyệt cũ, và `filename*` theo RFC 5987 giữ nguyên tiếng Việt cho
 * trình duyệt hiện đại. Chỉ đưa dạng có dấu thì một số trình duyệt lưu ra tên rác.
 */
function contentDisposition(title: string, date: Date) {
  // Cùng timezone (PDF_TIMEZONE, chat-document.tsx) với ngày in trong thân
  // tài liệu. Trước đây chỗ này dùng toISOString() (UTC) còn thân tài liệu
  // dùng giờ local của SERVER — hai bên có thể ra khác ngày nhau ngay trong
  // cùng một file. en-CA cho thẳng định dạng YYYY-MM-DD, không cần cắt chuỗi.
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: PDF_TIMEZONE }).format(date);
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

    // chatId không đúng dạng uuid thì chắc chắn không khớp bản ghi nào — trả về
    // 404 giống hệt trường hợp "id hợp lệ nhưng không tồn tại/không phải của
    // người này" ở dưới, CỐ Ý không trả 400. Nếu trả 400 riêng cho "sai dạng"
    // thì response sẽ khác với response của "không tìm thấy", biến endpoint
    // thành một oracle: dò lần lượt chuỗi rồi nhìn mã trạng thái là biết ngay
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

    // +1 để biết có bị cắt hay không mà không cần một query COUNT riêng: đọc
    // dư một dòng, nếu về đủ MAX_EXPORTED_MESSAGES + 1 dòng thì chắc chắn còn
    // tin nhắn phía sau bị bỏ lại.
    const rows = await db
      .select()
      .from(dbMessages)
      .where(eq(dbMessages.chatId, chatId))
      .orderBy(asc(dbMessages.createdAt))
      .limit(MAX_EXPORTED_MESSAGES + 1);

    const truncated = rows.length > MAX_EXPORTED_MESSAGES;
    const limitedRows = truncated ? rows.slice(0, MAX_EXPORTED_MESSAGES) : rows;

    registerPdfFonts();

    // Tải trước bytes của ảnh nằm trên Storage. Phải TRƯỚC khi dựng tài liệu:
    // cả hai bộ dựng đều đồng bộ, không có chỗ nào để await vào giữa chừng.
    // Ảnh còn ở dạng data URL không tốn lượt tải nào.
    const storedBytes = await prepareAttachmentsForDocument(
      limitedRows.flatMap((row) => row.attachments ?? []),
      MAX_EMBEDDED_IMAGE_BYTES
    );

    const buffer = await renderToBuffer(
      <ChatDocument
        title={chat.title}
        createdAt={chat.createdAt}
        messages={limitedRows.map((row) => ({
          id: row.id,
          role: row.role,
          content: row.content,
          attachments: row.attachments,
          // Mối nối — xem chú thích cùng chỗ ở route .docx.
          sources: row.sources,
        }))}
        truncated={truncated}
        storedBytes={storedBytes}
      />
    );

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(chat.title, chat.createdAt),
      },
    });
  } catch (error) {
    await logError("export/pdf", error, { userId });
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
