import { getChatSessions } from "./actions";
import ChatSidebar from "@/components/chat/chat-sidebar";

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
    <div className="flex h-screen w-screen overflow-hidden bg-[#0a0a0f] text-slate-100 font-sans">
      {/* Sidebar hiển thị danh sách phòng chat và thông tin người dùng */}
      <ChatSidebar initialSessions={sessions} />

      {/* Vùng nội dung chat chính ở bên phải */}
      <main className="flex-1 flex flex-col h-full overflow-hidden relative bg-[#0e0e16]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(120,119,198,0.05),transparent_50%)] pointer-events-none" />
        {children}
      </main>
    </div>
  );
}
