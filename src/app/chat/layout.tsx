import { getChatSessions } from "./actions";
import { countUnseenErrors } from "./error-log-actions";
import ChatShell from "@/components/chat/chat-shell";
import ChatMenu from "@/components/chat/chat-menu";
import { ToastProvider } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser } from "@/lib/two-factor";
import { isOwner } from "@/lib/owner";
import { redirect } from "next/navigation";
import type { ChatSession } from "@/components/chat/sidebar-chat-item";
import { logError } from "@/lib/error-log";

export default async function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Lấy dữ liệu danh sách phiên chat trực tiếp từ Server trước khi render
  // Tính ở server: biến môi trường xác định chủ app không được phép lọt xuống
  // client. Truyền xuống một boolean thì id vẫn nằm nguyên ở server.
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);
  // CHỐT CHẶN THẬT của mọi trang dưới /chat.
  //
  // Trước đây việc này do `proxy.ts` làm một mình. Từ khi proxy đổi thành
  // "hỏng thì cho request đi tiếp" — để Supabase chết không kéo cả app xuống
  // trắng — chốt phải có ở đây, nếu không thì đúng lúc Supabase hỏng cũng là
  // lúc mọi trang /chat mở được mà không cần đăng nhập.
  //
  // Đặt ở layout vì nó là chỗ DUY NHẤT phủ được cả /chat lẫn /chat/[chatId];
  // hai trang đó không tự kiểm quyền (account, errors và feedback thì có).
  if (!user) redirect("/login");

  const owner = isOwner(user.id);

  // CHỈ trang đầu. Trước đây chỗ này kéo về mọi đoạn chat của người dùng —
  // một truy vấn không trần trên bảng chỉ tăng, không bao giờ giảm.
  let sessions: ChatSession[] = [];
  let hasMoreSessions = false;
  try {
    const page = await getChatSessions();
    sessions = page.sessions;
    hasMoreSessions = page.hasMore;
  } catch (error) {
    // Không chặn việc dựng trang: thanh bên rỗng vẫn hơn là cả app không mở
    // được. Nhưng phải ghi lại — nếu không, triệu chứng duy nhất người dùng
    // thấy là "mất hết đoạn chat", và không ai biết vì sao.
    await logError("chat/layout", error);
  }

  // Huy hiệu lỗi chưa xem. `countUnseenErrors` tự trả 0 cho người không phải
  // chủ app, nên ở đây không cần rẽ nhánh theo `owner` nữa.
  //
  // Bọc try/catch dù hàm đó đã hiền: nó chạy trong layout của MỌI trang chat,
  // nên một lần truy vấn hỏng — bảng chưa được migrate lên đúng môi trường
  // chẳng hạn — sẽ làm cả app không mở được, vì đúng một con số trang trí.
  let unseenErrors = 0;
  try {
    unseenErrors = await countUnseenErrors();
  } catch {
    // Cố tình im lặng: không gọi logError ở đây, vì thứ vừa hỏng chính là
    // database mà logError cần để ghi.
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-nc-outer font-sans" style={{ color: "var(--nc-msg-text)" }}>
      <ToastProvider>
        {/* Sidebar + nút mở ngăn kéo ở tầng điện thoại */}
        <ChatShell
          initialSessions={sessions}
          initialHasMore={hasMoreSessions}
          isOwner={owner}
          unseenErrors={unseenErrors}
        />

        {/* Main chat area */}
        {/* Không chừa đệm ở đây: chỗ tránh nút "..." được đặt riêng trên khung
            cuộn danh sách tin nhắn (xem chat-messages.tsx). Đệm ở main áp cho
            MỌI màn hình, kể cả những chỗ ChatMenu không hiện — màn hình chào và
            màn hình xác nhận đăng ký — làm nội dung căn giữa bị lệch xuống một
            nửa phần đệm. */}
        <main className="flex-1 flex flex-col h-full overflow-hidden relative bg-nc-main">
          <ChatMenu sessions={sessions} />
          {children}
        </main>
      </ToastProvider>
    </div>
  );
}
