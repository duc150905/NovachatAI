"use client";

import { useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import ChatMessages from "./chat-messages";
import ChatInput from "./chat-input";

interface DBMessage {
  id: string;
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  createdAt: Date;
}

interface ChatClientProps {
  chatId: string;
  initialMessages: DBMessage[];
}

export default function ChatClient({ chatId, initialMessages }: ChatClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const promptParam = searchParams.get("prompt");

  // Vercel AI SDK useChat Hook
  const {
    messages,
    input,
    setInput,
    handleInputChange,
    handleSubmit,
    isLoading,
    stop,
    append,
  } = useChat({
    api: "/api/chat",
    body: {
      chatId,
    },
    // Map cấu trúc DBMessage sang dạng Message của SDK
    initialMessages: initialMessages.map((m) => ({
      id: m.id,
      role: m.role as "system" | "user" | "assistant" | "tool",
      content: m.content,
    })),
  });

  // Tự động gửi tin nhắn đầu tiên nếu có tham số prompt truyền từ landing page
  useEffect(() => {
    if (promptParam) {
      append({
        role: "user",
        content: promptParam,
      });
      // Xóa query parameter trên thanh địa chỉ để tránh lặp lại khi F5 trang
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, "", cleanUrl);
    }
  }, [promptParam, chatId, append]);

  // Click vào gợi ý câu hỏi
  const handleSelectSuggestion = (text: string) => {
    append({
      role: "user",
      content: text,
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden relative">
      {/* Vùng hiển thị nội dung tin nhắn */}
      <ChatMessages
        messages={messages}
        isLoading={isLoading}
        onSelectSuggestion={handleSelectSuggestion}
      />

      {/* Vùng nhập nội dung tin nhắn */}
      <ChatInput
        input={input}
        handleInputChange={handleInputChange}
        handleSubmit={handleSubmit}
        isLoading={isLoading}
        stop={stop}
        className="bg-[#0a0a0f] border-t border-white/5"
      />
    </div>
  );
}
