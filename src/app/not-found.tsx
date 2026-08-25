import Link from "next/link";
import NovaLogo from "@/components/nova-logo";

/**
 * Trang 404. Next dựng nó khi không có route nào khớp, và khi code gọi
 * `notFound()`.
 *
 * KHÔNG phải client component: trang này không có trạng thái gì.
 *
 * Màu gán cứng theo lớp vỏ tối của trang chủ và trang đăng nhập, KHÔNG dùng biến
 * màu theo chế độ sáng/tối. Lý do: class `.dark` chỉ được `chat-sidebar.tsx` gắn
 * lên <html>, mà component đó chỉ tồn tại bên trong /chat. Ở ngoài đó thì biến
 * CSS luôn cho ra bảng màu SÁNG — nên trang 404 sẽ chói trắng ngay sau một trang
 * chủ tối đen. Đã đo trên trình duyệt: rgb(248,249,250) trước khi sửa.
 */
export default function NotFound() {
  return (
    <main className="min-h-screen bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] text-slate-100 font-sans flex flex-col items-center justify-center px-6 text-center">
      <NovaLogo size={56} className="rounded-[25%]" />

      <p className="mt-6 text-5xl font-semibold tracking-tight text-slate-100">404</p>

      <h1 className="mt-2 text-xl font-medium text-slate-100">
        Không tìm thấy trang này
      </h1>

      <p className="mt-2 max-w-md text-[15px] leading-relaxed text-slate-400">
        Đường dẫn có thể đã đổi, hoặc cuộc trò chuyện này đã bị xoá.
      </p>

      <Link
        href="/chat"
        className="mt-7 rounded-full px-5 py-2.5 text-sm font-medium text-white transition hover:opacity-90"
        style={{ backgroundImage: "linear-gradient(to top right, #a855f7, #3b82f6)" }}
      >
        Về trang trò chuyện
      </Link>
    </main>
  );
}
