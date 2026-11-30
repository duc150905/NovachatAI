/**
 * Màu thương hiệu dùng chung — bộ nhận diện TRẮNG ĐEN.
 *
 * Trước đây là gradient tím sang xanh. Nay app chỉ dùng trắng, đen và xám;
 * màu thật chỉ còn ở chỗ mang thông tin (đỏ báo lỗi, xanh lá báo thành công,
 * màu cú pháp trong khối code).
 *
 * MỌI GIÁ TRỊ Ở ĐÂY LÀ BIẾN CSS, không phải mã màu cố định. Trang chat có cả
 * chế độ sáng lẫn tối: màu nhấn là TRẮNG trên nền tối nhưng phải là ĐEN trên nền
 * sáng, nên một mã màu cố định sẽ biến mất ở một trong hai chế độ. Giá trị thật
 * nằm ở `--nc-accent*` trong globals.css, khai riêng cho :root và .dark.
 */

/** Màu nhấn đặc, cho viền, chữ và dấu chọn. */
export const ACCENT = "var(--nc-accent)";

/** Nền của nút chính: khối đặc màu nhấn, chữ màu ngược lại. */
export const ACCENT_FILL = {
  backgroundColor: "var(--nc-accent)",
  color: "var(--nc-accent-fg)",
} as const;

/** Nền nhạt của mục đang chọn (đoạn chat đang mở trong thanh bên...). */
export const ACCENT_SOFT = "var(--nc-accent-soft)";

/** Ảnh đại diện chữ cái: vòng xám có viền, hợp cả hai chế độ. */
export const AVATAR_STYLE = {
  backgroundColor: "var(--nc-sidebar-hover)",
  color: "var(--nc-msg-text)",
  boxShadow: "inset 0 0 0 1px var(--nc-sidebar-border)",
} as const;
