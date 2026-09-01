/**
 * Hằng số và kiểu cho việc phân trang danh sách đoạn chat.
 *
 * Ở ĐÂY chứ không nằm trong `app/chat/actions.ts`, dù đó mới là nơi dùng: một
 * tệp `"use server"` CHỈ được export hàm async. Một `export const` trong đó
 * làm cả bản build đổ — và `tsc` lẫn `eslint` đều không thấy, chỉ `next build`
 * mới báo.
 */

/**
 * Bao nhiêu đoạn chat cho một trang.
 *
 * Đủ để phần lớn người dùng không bao giờ thấy nút "xem thêm", đủ ít để một
 * tài khoản dùng cả năm không kéo cả nghìn dòng xuống trình duyệt ở mỗi lần
 * tải trang.
 */
export const CHAT_SESSIONS_PAGE_SIZE = 40;

/**
 * Trần cứng cho `limit` của `getChatSessions`.
 *
 * `limit` đến TỪ CLIENT, và một server action là endpoint HTTP thật — gọi bằng
 * curl được, không cần đi qua giao diện. Không có trần thì `{ limit: 5000000 }`
 * là một câu truy vấn hợp lệ kéo cả bảng chat của người gọi vào bộ nhớ máy chủ
 * trong một lần.
 *
 * Trần này không giam ai lại: nó chỉ giới hạn MỘT trang, còn muốn đọc hết danh
 * sách thì vẫn cuộn tiếp bằng con trỏ như thường. Đặt rộng hơn cỡ trang mặc
 * định để còn chỗ xoay xở, đủ hẹp để một trang luôn là một trang.
 */
export const MAX_CHAT_SESSIONS_LIMIT = 100;

/**
 * Đưa `limit` do client gửi lên về một con số dùng được.
 *
 * Không nhánh nào được phép trả về 0 hay số âm: `.limit(0)` trả danh sách rỗng,
 * và người dùng chỉ thấy thanh bên trống trơn mà không có lý do nào hiện ra.
 * Thiếu hoặc không phải số thì rơi về cỡ trang mặc định.
 */
export function clampSessionLimit(raw?: number): number {
  if (typeof raw !== "number" || Number.isNaN(raw)) return CHAT_SESSIONS_PAGE_SIZE;
  if (raw >= MAX_CHAT_SESSIONS_LIMIT) return MAX_CHAT_SESSIONS_LIMIT;
  return Math.max(Math.trunc(raw), 1);
}

/**
 * Vị trí dừng của trang trước.
 *
 * Gồm CẢ HAI cột của thứ tự sắp xếp. Chỉ mang `createdAt` sẽ sai ngay tại ranh
 * giới giữa nhóm đã ghim và nhóm chưa ghim — một đoạn chưa ghim mới hơn một
 * đoạn đã ghim sẽ bị nhảy qua mất.
 */
export type ChatSessionCursor = { pinned: boolean; createdAt: Date };

/**
 * Bao nhiêu tin nhắn tải về khi mở một đoạn chat.
 *
 * Đây là TRẦN AN TOÀN, không phải một cửa sổ chặt chẽ: đủ lớn để gần như không
 * ai chạm tới (đoạn chat dài nhất hiện có 24 tin), đủ nhỏ để một cuộc trò
 * chuyện nghìn tin không kéo sập trang.
 */
export const CHAT_MESSAGES_PAGE_SIZE = 200;
