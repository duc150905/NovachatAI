import NovaLogo from "@/components/nova-logo";

/**
 * Màn hình chờ khi mở một trang trong khu vực chat (Tài khoản, Phản hồi, Lỗi...).
 *
 * Next đặt nó BÊN TRONG `chat/layout.tsx`, tức là trong <main>, cạnh thanh bên.
 * Nên nó chỉ được chiếm phần còn lại: từng để rộng bằng cả màn hình và logo lệch
 * sang phải đúng nửa bề ngang thanh bên (150px).
 *
 * Cố ý KHÔNG dựng khung xương giả (skeleton): mỗi trang một bố cục, khung xương
 * sẽ lệch ngay lần đầu ai đó sửa trang thật mà quên chỗ này.
 */
export default function ChatLoading() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <NovaLogo size={44} className="rounded-[25%] animate-pulse" />
        <p className="text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
          Đang tải…
        </p>
      </div>
    </div>
  );
}
