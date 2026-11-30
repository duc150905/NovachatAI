import surface from "@/components/ui/tech-surface.module.css";

/**
 * Nền cho các màn hình xác thực: đen tuyền, lưới mảnh mờ dần ra mép và một
 * quầng sáng trắng — cùng bộ nhận diện với trang giới thiệu, để bấm "Đăng nhập"
 * từ trang chủ không thấy như sang một sản phẩm khác.
 *
 * Đúng khối markup này từng được chép nguyên văn ở BỐN chỗ — ba màn hình của
 * trang đăng nhập (nhập liệu, "kiểm tra hộp thư", "đang xác thực link") và
 * trang đặt lại mật khẩu. Chép tay bốn bản nghĩa là sửa màu ở một chỗ sẽ để
 * lại ba chỗ lệch, mà lệch nền thì không ai nhận ra cho tới khi mở hai màn hình
 * cạnh nhau.
 *
 * Các màn hình này LUÔN tối, không theo chế độ sáng/tối của trang chat — giống
 * trang giới thiệu. Người chưa đăng nhập chưa chọn chế độ nào cả.
 */
export default function AuthBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#050505] p-4 font-sans text-neutral-100 selection:bg-white selection:text-black">
      <div className={surface.grid} />
      <div className={`${surface.glow} left-1/2 top-1/2 h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2`} />
      {children}
    </div>
  );
}

/*
 * Class dùng chung của các màn hình xác thực. Để cạnh nền vì chúng đi cùng
 * nhau: thẻ, ô nhập và nút chính chỉ đúng màu khi đặt trên đúng nền này.
 */

/** Thẻ chứa form. Cha của <CornerMarks /> nên phải `relative`. */
export const AUTH_CARD =
  "relative z-10 w-full max-w-[440px] border border-white/10 bg-[#0a0a0a]/90 p-8 shadow-[0_30px_80px_-20px_rgb(0_0_0/0.9)] backdrop-blur-xl sm:p-10";

export const AUTH_INPUT =
  "w-full rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3.5 text-sm text-white placeholder-neutral-500 transition-colors duration-200 focus:border-white/40 focus:bg-white/[0.05] focus:outline-none";

export const AUTH_PRIMARY_BUTTON =
  "flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-white py-3.5 text-sm font-semibold text-black transition-[background-color,transform] duration-200 hover:bg-neutral-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500 disabled:active:scale-100";

export const AUTH_LINK =
  "cursor-pointer text-xs font-medium text-neutral-300 underline decoration-white/30 underline-offset-4 transition-colors hover:text-white hover:decoration-white";

/** Nhãn mono viết hoa ở đầu thẻ, cùng kiểu với nhãn mục của trang giới thiệu. */
export const AUTH_EYEBROW = "font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-500";
