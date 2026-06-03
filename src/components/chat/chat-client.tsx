"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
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

type ChatUIRole = UIMessage["role"];

function isChatUIMessage(message: DBMessage): message is DBMessage & { role: ChatUIRole } {
  return message.role === "system" || message.role === "user" || message.role === "assistant";
}

export default function ChatClient({ chatId, initialMessages }: ChatClientProps) {
  const searchParams = useSearchParams();
  const promptParam = searchParams.get("prompt");
  const didSendInitialPrompt = useRef(false);
  const [input, setInput] = useState("");

  const initialUIMessages = useMemo<UIMessage[]>(
    () =>
      initialMessages
        .filter(isChatUIMessage)
        .map((m) => ({
          id: m.id,
          role: m.role,
          parts: [{ type: "text", text: m.content }],
        })),
    [initialMessages]
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { chatId },
      }),
    [chatId]
  );

  const { messages, sendMessage, status, stop, error } = useChat({
    id: chatId,
    transport,
    messages: initialUIMessages,

    onError: (err) => {
      console.error("Chat error:", err);
    },
  });

  const isLoading = status === "submitted" || status === "streaming";

  const submitText = useCallback(
    (text: string) => {
      const trimmedText = text.trim();
      if (!trimmedText || isLoading) return;

      setInput("");
      sendMessage({ text: trimmedText });
    },
    [isLoading, sendMessage]
  );

  useEffect(() => {
    if (promptParam && !didSendInitialPrompt.current && initialMessages.length === 0) {
      didSendInitialPrompt.current = true;
      submitText(promptParam);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [promptParam, submitText, initialMessages.length]);

  const handleSelectSuggestion = useCallback(
    (text: string) => {
      submitText(text);
    },
    [submitText]
  );

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden relative">
      {error && (
        <div className="mx-4 mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs text-center">
          Có lỗi xảy ra khi kết nối với AI. Vui lòng thử lại.
        </div>
      )}

      <ChatMessages
        messages={messages}
        isLoading={isLoading}
        onSelectSuggestion={handleSelectSuggestion}
      />

      <ChatInput
        input={input}
        handleInputChange={(e) => setInput(e.target.value)}
        handleSubmit={(e) => {
          e.preventDefault();
          submitText(input);
        }}
        isLoading={isLoading}
        stop={stop}
        className="bg-[#0a0a0f] border-t border-white/5"
      />
    </div>
  );
}
