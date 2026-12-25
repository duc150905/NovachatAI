import { redirect } from "next/navigation";
import { getChatMessages } from "../actions";
import ChatClient from "@/components/chat/chat-client";
import { logError } from "@/lib/error-log";
import { ChatNotFoundError, NotSignedInError } from "@/lib/action-errors";

interface ChatPageProps {
  params: Promise<{ chatId: string }>;
}

export default async function ChatPage({ params }: ChatPageProps) {
  const { chatId } = await params;

  // Lấy dữ liệu trong try, dựng JSX NGOÀI try. Bọc JSX trong try là bẫy: React
  // không render component ngay lúc gặp thẻ, nên lỗi render của ChatClient vốn
  // không bắt được ở đây (chỗ bắt đúng là error boundary) — trong khi cái
  // `catch` này lại sẵn sàng nuốt mọi thứ và âm thầm chuyển hướng về /chat, che
  // mất lỗi thật. Ý định ban đầu chỉ là bắt lỗi của getChatMessages.
  // CHỈ phần đuôi. Trước đây chỗ này kéo về mọi tin nhắn của đoạn chat — một
  // truy vấn không trần. Còn tin cũ hơn thì giao diện tự tải khi cuộn lên, và
  // luôn kèm một nút tải trọn cuộc trò chuyện.
  let page: Awaited<ReturnType<typeof getChatMessages>>;
  try {
    page = await getChatMessages(chatId);
  } catch (error) {
    // Chưa đăng nhập là chuyện bình thường, không phải app hỏng: phiên hết hạn
    // là đủ. Nó tới được đây vì layout của /chat và trang này dựng song song,
    // nên trang có thể chạy trước lần chuyển hướng của layout. Ghi log ở đây
    // là rải rác vào bảng đúng thứ ai cũng kích được.
    if (error instanceof NotSignedInError) redirect("/login");
    // Link của đoạn chat đã xoá hoặc của người khác: cũng ai cũng kích được.
    if (error instanceof ChatNotFoundError) redirect("/chat");

    // Ghi TRƯỚC khi chuyển hướng, và await hẳn hoi: `redirect` hoạt động bằng
    // cách ném ra một lỗi điều khiển, nên mọi thứ sau nó không bao giờ chạy.
    //
    // Người dùng ở đây chỉ thấy mình bị đá về trang chủ, không có thông báo
    // nào. Không ghi lại thì đây là một trong những lỗi khó lần ra nhất trong
    // cả app: triệu chứng không hề giống nguyên nhân.
    await logError("chat/mở đoạn chat", error, { detail: `chatId=${chatId}` });
    redirect("/chat");
  }

  return (
    <ChatClient
      chatId={chatId}
      initialMessages={page.messages}
      initialHasMore={page.hasMore}
    />
  );
}
