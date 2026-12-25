import { ACCEPTED_FILE_TYPES, type AcceptedFileType } from "./attachments";

/**
 * Đường dẫn của tệp đính kèm trong Supabase Storage — dựng và kiểm.
 *
 * Tệp này mang toàn bộ trọng lượng bảo mật của việc chuyển đính kèm từ data URL
 * sang Storage, nên đọc kỹ trước khi sửa.
 *
 * Trước khi chuyển, `isSafeAttachmentUrl` chỉ nhận `data:<kiểu đã duyệt>;base64,`
 * và từ chối MỌI url http(s). Đó không phải khó tính vô cớ: nó bảo đảm server
 * không bao giờ đi tải một địa chỉ do client gửi lên, tức là chặn SSRF từ gốc.
 *
 * Sau khi chuyển, server CÓ đi lấy tệp. Nên phải có một lớp khác đứng đúng vào
 * chỗ lớp cũ vừa rời đi, và đây chính là nó: server không nhận URL, nó nhận
 * ĐƯỜNG DẪN, và đường dẫn đó phải nằm trong thư mục của chính người đang gọi.
 * SSRF được đổi thành một phép kiểm quyền sở hữu.
 */

/** Bucket PRIVATE. Không có URL công khai; mọi lượt xem đều qua signed URL. */
export const ATTACHMENTS_BUCKET = "attachments";

/**
 * Phần mở rộng suy ra từ KIỂU TỆP, không lấy từ tên người dùng đặt.
 *
 * Tên gốc của tệp không bao giờ được đi vào đường dẫn: nó chứa được `../`, dấu
 * cách, ký tự Unicode, hoặc dài vài trăm ký tự. Sinh tên mới bằng uuid thì cả
 * nhóm vấn đề đó biến mất, thay vì phải lọc từng thứ một và quên mất một thứ.
 *
 * Tên gốc vẫn được giữ trong `MessageAttachment.filename` để hiện cho người
 * dùng và đặt tên lúc tải xuống — chỉ là nó không tham gia vào đường dẫn.
 */
const EXTENSIONS: Record<AcceptedFileType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AttachmentPathParts = {
  userId: string;
  chatId: string;
  /** Tên tệp trong Storage — uuid kèm phần mở rộng, không phải tên gốc. */
  objectName: string;
};

/**
 * `<userId>/<chatId>/<uuid>.<ext>`
 *
 * `userId` đứng ĐẦU vì mọi policy trên `storage.objects` đều so đoạn đầu tiên.
 * `chatId` nằm giữa vì trang `/share` cần biết object thuộc đoạn chat nào để
 * đối chiếu với `shared_chats` — không có nó thì trang công khai không thể cấp
 * quyền xem ảnh mà không mở toang cả bucket.
 */
export function buildAttachmentPath(
  userId: string,
  chatId: string,
  mediaType: string
): string {
  if (!(ACCEPTED_FILE_TYPES as readonly string[]).includes(mediaType)) {
    throw new Error(`Kiểu tệp chưa được duyệt: ${mediaType}`);
  }
  if (!UUID.test(userId) || !UUID.test(chatId)) {
    throw new Error("userId và chatId phải là uuid");
  }
  const extension = EXTENSIONS[mediaType as AcceptedFileType];
  return `${userId}/${chatId}/${crypto.randomUUID()}.${extension}`;
}

/**
 * Tách đường dẫn thành ba phần, hoặc null nếu nó không đúng dạng.
 *
 * Trả null thay vì ném lỗi vì chỗ gọi thường là đường hiển thị: một hàng dữ
 * liệu cũ có đường dẫn lạ thì nên hiện thiếu một tấm ảnh, không nên làm trắng
 * cả trang.
 */
export function parseAttachmentPath(path: string): AttachmentPathParts | null {
  const segments = path.split("/");
  if (segments.length !== 3) return null;

  const [userId, chatId, objectName] = segments;
  if (!UUID.test(userId) || !UUID.test(chatId)) return null;
  // Tên object phải là `<uuid>.<ext>` — chặn luôn `.`, `..` và tên rỗng.
  const dot = objectName.lastIndexOf(".");
  if (dot <= 0) return null;
  if (!UUID.test(objectName.slice(0, dot))) return null;

  return { userId, chatId, objectName };
}

/**
 * Đường dẫn này có thuộc về người đang gọi không.
 *
 * SO THEO ĐOẠN, KHÔNG SO THEO TIỀN TỐ CHUỖI. `path.startsWith(userId)` trông
 * đúng và chạy đúng trong mọi bài thử tay, nhưng nó nhận cả
 * `<userId>extra/...` — một thư mục khác chỉ tình cờ bắt đầu bằng cùng chuỗi.
 * `parseAttachmentPath` cắt theo `/` nên phép so dưới đây là so nguyên một đoạn.
 *
 * Mọi dạng `..`, `.`, đường dẫn tuyệt đối và chuỗi rỗng đều rụng ở
 * `parseAttachmentPath` trước khi tới được dòng so sánh.
 */
export function isPathOwnedBy(path: string, userId: string): boolean {
  if (!userId) return false;
  const parsed = parseAttachmentPath(path);
  return parsed !== null && parsed.userId === userId;
}

/** Đoạn chat mà object này thuộc về — trang `/share` dựa vào đây. */
export function chatIdFromPath(path: string): string | null {
  return parseAttachmentPath(path)?.chatId ?? null;
}
