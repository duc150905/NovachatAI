/**
 * Luật chung cho tệp đính kèm — dùng CHO CẢ client lẫn server.
 *
 * Để một chỗ vì hai bên kiểm tra độc lập nhau: client chặn từ lúc chọn tệp,
 * server kiểm lại khi nhận (không tin dữ liệu từ trình duyệt). Tách đôi danh
 * sách này ra hai nơi thì sớm muộn cũng lệch, và biểu hiện sẽ là tệp gửi được
 * nhưng bị server lặng lẽ bỏ đi.
 */

export const ACCEPTED_FILE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
] as const;

export type AcceptedFileType = (typeof ACCEPTED_FILE_TYPES)[number];

/** Giới hạn mỗi tệp. Xem ghi chú về dung lượng ở cuối tệp này. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Số tệp tối đa cho mỗi tin nhắn. */
export const MAX_FILES = 5;

export function isAcceptedFileType(type: string): type is AcceptedFileType {
  return (ACCEPTED_FILE_TYPES as readonly string[]).includes(type);
}

export function isImageType(type: string): boolean {
  return type.startsWith("image/");
}

/** Chuỗi cho thuộc tính `accept` của <input type="file">. */
export const FILE_ACCEPT_ATTR = ACCEPTED_FILE_TYPES.join(",");

/**
 * Kiểm tra data URL ở phía server.
 *
 * Chặn SSRF: chỉ nhận đúng `data:<kiểu đã duyệt>;base64,...`, không nhận URL
 * http(s) do client gửi lên — nếu không, một request giả mạo có thể khiến server
 * đi tải về một địa chỉ nội bộ.
 */
const SAFE_URL_PATTERN = new RegExp(
  `^data:(${ACCEPTED_FILE_TYPES.map((t) => t.replace("/", "\\/").replace("+", "\\+")).join("|")});base64,[A-Za-z0-9+/]+=*$`
);

export function isSafeAttachmentUrl(url: string): boolean {
  if (!SAFE_URL_PATTERN.test(url)) return false;
  const base64 = url.slice(url.indexOf(",") + 1);
  // Base64 mã hoá 3 byte thành 4 ký tự — ước lượng dung lượng gốc mà không cần giải mã.
  return (base64.length * 3) / 4 <= MAX_FILE_BYTES;
}

/**
 * LƯU Ý VỀ DUNG LƯỢNG: tệp được nhúng thẳng vào tin nhắn dưới dạng data URL và
 * lưu vào cột `attachments` trong Postgres, KHÔNG dùng kho lưu trữ riêng (quyết
 * định trong spec, để không phải dựng thêm hạ tầng).
 *
 * Hệ quả cần biết: mỗi lượt chat, route.ts xoá rồi ghi lại TOÀN BỘ tin nhắn của
 * cuộc trò chuyện — nghĩa là mọi tệp đính kèm cũng bị ghi lại theo. Một cuộc trò
 * chuyện có vài tệp lớn sẽ khiến mỗi tin nhắn mới phải ghi lại hàng chục MB.
 * Giới hạn ở trên được đặt thấp có chủ ý vì lý do đó. Nếu sau này dùng nhiều,
 * hướng xử lý đúng là chuyển sang Supabase Storage và chỉ lưu đường dẫn.
 */
