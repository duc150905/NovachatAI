import { createHash } from "node:crypto";
import { db } from "@/db";
import { errorLog } from "@/db/schema";

/**
 * Ghi lỗi vào bảng `error_log` của chính app, thay cho một dịch vụ ngoài.
 *
 * LUẬT SỐ MỘT: HÀM NÀY KHÔNG BAO GIỜ ĐƯỢC NÉM.
 *
 * Nó luôn được gọi từ trong một khối `catch`, tức là từ một đường đã hỏng và
 * đang được xử lý tử tế. Nếu nó tự ném, cái lỗi đã được xử lý đó biến thành một
 * lỗi CHƯA xử lý — người dùng đang thấy "gửi lại tin nhắn đi" sẽ thấy màn hình
 * 500. Nói cách khác, công cụ chẩn đoán sẽ tự tay làm hỏng đúng thứ nó theo
 * dõi, và hỏng nặng hơn.
 *
 * Điều đó không phải giả định xa xôi: tình huống dễ xảy ra nhất là database
 * hỏng, mà database hỏng thì mọi thứ khác cũng đang hỏng cùng lúc — đúng lúc
 * việc ghi log dễ thất bại nhất cũng là lúc nó được gọi nhiều nhất. Nên toàn bộ
 * thân hàm nằm trong một try/catch nuốt sạch, kể cả phần chuẩn bị dữ liệu.
 */

/**
 * Trần độ dài của message. Message dài bất thường gần như luôn là một payload
 * lọt nhầm chỗ (thân JSON, nội dung tệp, cả một prompt) chứ không phải một câu
 * mô tả lỗi — cắt nó vừa giữ bảng đọc được, vừa là lớp chắn cuối cùng để dữ
 * liệu của người dùng không lặng lẽ chảy vào đây.
 */
export const MAX_LOGGED_MESSAGE_CHARS = 2_000;

/**
 * Trần độ dài của stack. Stack của Next đi qua webpack dài hàng chục nghìn ký
 * tự và phần hữu ích nằm ở đầu; giữ nguyên chỉ tổ làm bảng phình ra.
 */
export const MAX_LOGGED_STACK_CHARS = 8_000;

const TRUNCATION_NOTE = "… (đã cắt bớt)";

const REDACTED = "[đã ẩn]";

/**
 * Những khuôn bí mật hay lọt vào message/stack của thư viện bên thứ ba mà ta
 * không kiểm soát được: khoá API trong query string (`?key=...` của Google),
 * token Bearer, và mật khẩu trong chuỗi kết nối (lỗi của `postgres` in cả URL).
 *
 * Đây là LỚP CHẮN, không phải giấy phép: chỗ gọi vẫn phải tự không truyền nội
 * dung tin nhắn, bytes đính kèm hay khoá vào đây.
 */
const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/([?&](?:key|api[-_]?key|access[-_]?token|token|password|pwd)=)[^&\s"']+/gi, `$1${REDACTED}`],
  [/(bearer\s+)[\w.\-]+/gi, `$1${REDACTED}`],
  [/([a-z][\w+.-]*:\/\/[^\s:/@]+:)[^@\s/]+@/gi, `$1${REDACTED}@`],
];

function redact(text: string): string {
  return SECRET_PATTERNS.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - TRUNCATION_NOTE.length) + TRUNCATION_NOTE;
}

/**
 * Rút một câu mô tả từ THỨ ĐÃ ĐƯỢC NÉM RA, chứ không phải từ một Error.
 *
 * JavaScript cho ném bất cứ thứ gì, và trong app này chuyện đó có thật: chuỗi
 * ném từ code cũ, object lỗi trần của `postgres`, `undefined` từ một promise
 * bị reject không tham số. `String(object)` cho ra "[object Object]" — vô dụng
 * đúng lúc cần nhất — nên object được JSON hoá.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim() || error.name || "Error";
  }
  if (typeof error === "string") {
    return error.trim() || "Lỗi không rõ (chuỗi rỗng)";
  }
  if (error === null || error === undefined) {
    return `Lỗi không rõ (${String(error)})`;
  }
  if (typeof error === "object") {
    try {
      return JSON.stringify(error) ?? String(error);
    } catch {
      // Object có vòng lặp tham chiếu, hoặc một getter tự ném. Vẫn phải trả về
      // một cái gì đó: đây là hàm không được phép ném.
      return String(error);
    }
  }
  return String(error);
}

/**
 * Dấu vân tay để GOM NHÓM, không phải để định danh duy nhất.
 *
 * Gom theo (chỗ xảy ra + câu lỗi) để một lỗi lặp năm trăm lần hiện thành một
 * dòng kèm số đếm, thay vì năm trăm dòng lấp mất mọi thứ khác. Băm chứ không
 * lưu thẳng: cột này nằm trong truy vấn gom nhóm, và một chuỗi ngắn cố định
 * so sánh rẻ hơn nhiều so với hai cột text dài.
 */
function fingerprintOf(context: string, message: string): string {
  return createHash("sha256").update(`${context}\n${message}`).digest("hex").slice(0, 16);
}

type ErrorMeta = {
  /** Ai gặp lỗi, nếu chỗ gọi biết. Không biết thì thôi — đừng đoán. */
  userId?: string | null;
  /**
   * Mẩu ngữ cảnh giúp tìm lại hiện trường: id đoạn chat, đường dẫn tệp, tên
   * model. KHÔNG BAO GIỜ là nội dung tin nhắn, bytes tệp đính kèm hay khoá.
   *
   * Nó KHÔNG được tính vào fingerprint — xem `fingerprintOf`.
   */
  detail?: string;
};

export async function logError(context: string, error: unknown, meta?: ErrorMeta): Promise<void> {
  // console.error VẪN GIỮ, và giữ nguyên object lỗi gốc. Lúc phát triển thì đây
  // là thứ đọc được ngay trong terminal; lúc chạy thật thì đây là bản sao duy
  // nhất còn lại nếu việc ghi xuống database bên dưới thất bại.
  console.error(`[${context}]`, error);

  try {
    const summary = truncate(redact(describeError(error)), MAX_LOGGED_MESSAGE_CHARS);
    const rawStack = error instanceof Error && typeof error.stack === "string" ? error.stack : null;

    // Fingerprint tính trên `summary`, TRƯỚC khi ghép chi tiết vào: chi tiết
    // chứa thứ đổi từng lượt (id đoạn chat, đường dẫn tệp), tính nó vào đây là
    // biến một lỗi lặp nghìn lần thành nghìn dòng — đúng thứ việc gom nhóm sinh
    // ra để tránh.
    const message = meta?.detail
      ? truncate(`${summary} — ${redact(meta.detail)}`, MAX_LOGGED_MESSAGE_CHARS)
      : summary;

    await db.insert(errorLog).values({
      context,
      message,
      stack: rawStack ? truncate(redact(rawStack), MAX_LOGGED_STACK_CHARS) : null,
      userId: meta?.userId ?? null,
      fingerprint: fingerprintOf(context, summary),
    });
  } catch {
    // Cố tình nuốt. Xem LUẬT SỐ MỘT ở đầu file. Không console.error lại ở đây:
    // lỗi gốc đã in ở trên rồi, và nếu database đang chết thì mỗi request sẽ
    // đẩy thêm một stack trace vô ích vào log của Vercel.
  }
}
