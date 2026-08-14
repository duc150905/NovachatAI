import { getChatSessions } from "./actions";
import ChatSidebar from "@/components/chat/chat-sidebar";
import ChatHeader from "@/components/chat/chat-header";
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
        <main className="flex-1 flex flex-col h-full overflow-hidden relative bg-nc-main">
          <ChatHeader sessions={sessions} />
          {children}
        </main>
      </ToastProvider>
    </div>
  );
}
