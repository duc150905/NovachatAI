/**
 * Màn hình chờ khi mở MỘT đoạn chat.
 *
 * Khác `chat/loading.tsx` một điểm quan trọng: ở đây thanh bên đã dựng xong và
 * ở nguyên tại chỗ (nó nằm trong layout), nên chỗ này chỉ được chiếm phần khung
 * chat. Dùng lại màn hình chờ toàn màn hình sẽ phủ luôn cả thanh bên và làm nó
 * nhấp nháy mỗi lần đổi đoạn chat.
 *
 * Có ba dấu chấm giống hệt lúc model đang gõ (chat-messages.tsx), vì với người
 * dùng thì hai tình huống là một: "chờ chữ hiện ra".
 */
export default function ChatMessagesLoading() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="flex items-center gap-1.5" aria-label="Đang tải cuộc trò chuyện">
        <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
        <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
        <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
      </div>
    </div>
  );
}
