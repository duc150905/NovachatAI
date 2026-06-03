import { redirect } from "next/navigation";
import { getChatMessages } from "../actions";
import ChatClient from "@/components/chat/chat-client";

interface ChatPageProps {
  params: Promise<{ chatId: string }>;
}

export default async function ChatPage({ params }: ChatPageProps) {
  const { chatId } = await params;

  try {
    const initialMessages = await getChatMessages(chatId);
    return <ChatClient chatId={chatId} initialMessages={initialMessages} />;
  } catch {
    redirect("/chat");
  }
}
