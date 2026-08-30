import { redirect } from "next/navigation";
import { getChatMessages } from "../actions";
import ChatClient from "@/components/chat/chat-client";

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
  } catch {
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
