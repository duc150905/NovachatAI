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
  let initialMessages: Awaited<ReturnType<typeof getChatMessages>>;
  try {
    initialMessages = await getChatMessages(chatId);
  } catch {
    redirect("/chat");
  }

  return <ChatClient chatId={chatId} initialMessages={initialMessages} />;
}
