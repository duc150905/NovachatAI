import NovaLogo from "@/components/nova-logo";

/**
 * Màn hình chờ khi vào khu vực chat.
 *
 * `chat/layout.tsx` là server component và nó `await getChatSessions()` trước
 * khi trả về bất cứ thứ gì — cho tới lúc đó trình duyệt không có gì để vẽ.
 * Trên mạng chậm hoặc lúc kết nối tới Supabase ì, người dùng nhìn một trang
 * trống và không biết app còn sống hay không.
 *
 * Cố ý KHÔNG dựng khung xương giả (skeleton) của cả bố cục: thanh bên có ba
 * tầng bố cục khác nhau tuỳ bề ngang màn hình (xem AGENTS.md), nên một khung
 * xương muốn khớp phải chép lại cả ba — và sẽ lệch ngay lần đầu ai đó sửa bố
 * cục thật mà quên chỗ này. Một dấu hiệu "đang tải" ở giữa màn hình thì không
 * bao giờ lệch.
 */
export default function ChatLoading() {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-nc-outer">
      <div className="flex flex-col items-center gap-4">
        <NovaLogo size={44} className="rounded-[25%] animate-pulse" />
        <p className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
          Đang tải…
        </p>
      </div>
    </div>
  );
}
