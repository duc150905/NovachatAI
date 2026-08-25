/**
 * Nền tối kèm hai đốm sáng cho các màn hình xác thực.
 *
 * Đúng khối markup này từng được chép nguyên văn ở BỐN chỗ — ba màn hình của
 * trang đăng nhập (nhập liệu, "kiểm tra hộp thư", "đang xác thực link") và
 * trang đặt lại mật khẩu. Chép tay bốn bản của cùng một dải gradient nghĩa là
 * sửa màu ở một chỗ sẽ để lại ba chỗ lệch, mà lệch gradient thì không ai nhận
 * ra cho tới khi mở hai màn hình cạnh nhau.
 *
 * KHÔNG gom trang chủ, trang 404 và trang lỗi vào đây: chúng dùng cùng dải
 * gradient nhưng khác bố cục (căn giữa theo cột, không có đốm sáng, thẻ
 * <main>). Nhét chúng vào cùng một component sẽ đẻ ra một mớ prop điều khiển
 * bố cục — lúc đó chép lại vài class còn rẻ hơn.
 */
export default function AuthBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100 font-sans relative overflow-hidden">
      {/* Đốm sáng màu tím/xanh nhạt làm mờ phía sau */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
      {children}
    </div>
  );
}
