/**
 * Màu thương hiệu dùng chung.
 *
 * Tách khỏi `chat-sidebar.tsx` khi nút "Gửi" của hộp thoại phản hồi và nút "Lưu"
 * của hộp thoại đổi tên cần đúng gradient này. Ba chỗ tự khai một bản riêng thì
 * sớm muộn cũng lệch nhau một sắc độ, và không ai nhận ra cho tới khi nhìn hai
 * màn hình cạnh nhau.
 */

/** Nền ô logo — tím sang xanh, chéo lên. Cùng gradient với landing page. */
export const LOGO_GRADIENT = "linear-gradient(to top right, #a855f7, #3b82f6)";

/** Nền ảnh đại diện. Tông tím đậm hơn logo, cố ý khác. */
export const ACCENT_GRADIENT = "linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)";

/** Màu nhấn đặc, cho viền và chữ. */
export const ACCENT = "#8B5CF6";
