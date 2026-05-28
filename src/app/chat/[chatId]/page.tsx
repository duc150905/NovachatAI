import { getChatMessages } from "../actions";
import ChatClient from "@/components/chat/chat-client";

interface ChatPageProps {
  params: Promise<{ chatId: string }>;
}

export default async function ChatPage({ params }: ChatPageProps) {
  // Await params cực kỳ quan trọng cho Next.js 15+
  const { chatId } = await params;

  let initialMessages: any[] = [];
  try {
    initialMessages = await getChatMessages(chatId);
  } catch (error) {
    console.error("Lỗi khi tải lịch sử tin nhắn của cuộc trò chuyện:", error);
  }

  return <ChatClient chatId={chatId} initialMessages={initialMessages} />;
}
