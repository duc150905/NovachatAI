import { getChatSessions } from "./actions";
import ChatSidebar from "@/components/chat/chat-sidebar";
import ChatMenu from "@/components/chat/chat-menu";
import { ToastProvider } from "@/components/ui/toast";

export default async function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Lấy dữ liệu danh sách phiên chat trực tiếp từ Server trước khi render
  let sessions: any[] = [];
  try {
    sessions = await getChatSessions();
  } catch (error) {
    console.error("Lỗi khi tải phiên chat trong layout:", error);
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-nc-outer font-sans" style={{ color: "var(--nc-msg-text)" }}>
      <ToastProvider>
        {/* Sidebar */}
        <ChatSidebar initialSessions={sessions} />

        {/* Main chat area */}
        {/* pt-14 chừa chỗ cho nút "..." nổi ở góc trên bên phải (ChatMenu).
            Phải đặt đệm ở ĐÂY chứ không phải bên trong nội dung cuộn: đệm nằm
            trong khung cuộn thì chỉ đẩy tin nhắn đầu tiên xuống, cuộn tiếp là
            các tin nhắn sau vẫn trôi lên nằm dưới nút. Đặt ở main thì cả khung
            cuộn bắt đầu bên dưới nút, không tin nhắn nào chạm tới được.
            Nút định vị absolute nên nó neo vào mép trong của main, tức là nằm
            gọn trong vùng đệm này. */}
        <main className="flex-1 flex flex-col h-full overflow-hidden relative bg-nc-main pt-14">
          <ChatMenu sessions={sessions} />
          {children}
        </main>
      </ToastProvider>
    </div>
  );
}
