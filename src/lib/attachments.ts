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
  // Word: KHÔNG gửi thẳng cho model — server bóc chữ ra trước (lib/docx-text.ts).
  // Tài liệu Gemini chỉ ghi PDF và text/plain là kiểu tài liệu được hỗ trợ.
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
  "text/csv",
] as const;

export type AcceptedFileType = (typeof ACCEPTED_FILE_TYPES)[number];

/** Giới hạn mỗi tệp. Xem ghi chú về dung lượng ở cuối tệp này. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Số tệp tối đa cho mỗi tin nhắn. */
export const MAX_FILES = 10;

/**
 * Trần tổng dung lượng của TẤT CẢ tệp trong MỘT tin nhắn.
 *
 * Con số này không suy ra từ chỗ lưu trữ, mà từ trần inline-data của model
 * (Gemini nhận khoảng dưới 20MB cho một request) — và `convertToModelMessages`
 * mã hoá lại mọi data URL thành base64, khiến payload phồng thêm ~33%. 20MB
 * dữ liệu gốc do đó thành ~26.7MB trên đường truyền, đã vượt trần chỉ vì mã
 * hoá chứ chưa cần gì thêm; hạ xuống 15MB để phần base64 hoá vẫn nằm dưới trần.
 *
 * Trần này chỉ chặn ĐÚNG một tin nhắn — trong khi tệp đính kèm của mọi tin
 * nhắn cũ vẫn bị gửi lại ở mỗi lượt chat (xem ghi chú cuối tệp). Nghĩa là vẫn
 * còn thiếu một trần tính trên TOÀN cuộc trò chuyện; nếu giới hạn 15MB/tin
 * nhắn thực tế vẫn khiến cuộc trò chuyện phồng to, đó sẽ là việc cần làm tiếp.
 */
export const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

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

/**
 * Ước lượng dung lượng gốc (byte) của một data URL base64.
 * Base64 mã hoá 3 byte thành 4 ký tự — suy ngược ra dung lượng mà không cần giải mã.
 *
 * Một công thức DUY NHẤT: `isSafeAttachmentUrl` gọi lại hàm này thay vì tính
 * riêng, để hai chỗ không bao giờ lệch nhau.
 */
export function attachmentUrlBytes(url: string): number {
  const base64 = url.slice(url.indexOf(",") + 1);
  return (base64.length * 3) / 4;
}

export function isSafeAttachmentUrl(url: string): boolean {
  if (!SAFE_URL_PATTERN.test(url)) return false;
  return attachmentUrlBytes(url) <= MAX_FILE_BYTES;
}

/**
 * LƯU Ý VỀ DUNG LƯỢNG: tệp được nhúng thẳng vào tin nhắn dưới dạng data URL và
 * lưu vào cột `attachments` trong Postgres, KHÔNG dùng kho lưu trữ riêng (quyết
 * định trong spec, để không phải dựng thêm hạ tầng).
 *
 * Hệ quả cần biết: mỗi lượt chat, route.ts xoá rồi ghi lại TOÀN BỘ tin nhắn của
 * cuộc trò chuyện — nghĩa là mọi tệp đính kèm cũng bị ghi lại theo. Một cuộc trò
 * chuyện có vài tệp lớn sẽ khiến mỗi tin nhắn mới phải ghi lại hàng chục MB.
 * `MAX_TOTAL_BYTES` tồn tại để chặn đúng chuyện đó: số tệp được nới lên 10 cho
 * dễ dùng, nhưng tổng dung lượng vẫn bị giữ ở mức cũ. Nếu sau này dùng nhiều,
 * hướng xử lý đúng là chuyển sang Supabase Storage và chỉ lưu đường dẫn.
 */
