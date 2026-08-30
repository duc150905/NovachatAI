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
