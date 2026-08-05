"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatStatus, UIMessage } from "ai";
import { isFileUIPart } from "ai";
import ChatMessage from "./chat-message";
import { createClient } from "@/lib/supabase/client";

interface ChatMessagesProps {
  messages: UIMessage[];
  isLoading: boolean;
  status?: ChatStatus;
  onSelectSuggestion: (text: string) => void;
  chatInputComponent: React.ReactNode;
  onRegenerate: (messageId: string) => void;
  onEdit: (messageId: string, text: string) => void;
}

export default function ChatMessages({
  messages,
  isLoading,
  status,
  onSelectSuggestion,
  chatInputComponent,
  onRegenerate,
  onEdit,
}: ChatMessagesProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [userName, setUserName] = useState<string>("bạn");

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        const name = user.user_metadata?.full_name || user.email?.split("@")[0] || "bạn";
        setUserName(name.split(" ").slice(0, 2).join(" "));
      }
    });
  }, []);

  useEffect(() => {
    // Trong lúc stream, `messages` đổi theo từng token. Dùng "smooth" ở đây sẽ
    // xếp chồng hàng chục animation cuộn mỗi giây gây giật; chỉ cuộn mượt khi
    // đã stream xong (hoặc khi vừa thêm tin nhắn mới).
    messagesEndRef.current?.scrollIntoView({ behavior: isLoading ? "auto" : "smooth" });
  }, [messages, isLoading]);

  const lastMsg = messages[messages.length - 1];
  const showTypingDots =
    isLoading && (status === "submitted" || (lastMsg && lastMsg.role === "user"));

  // 🌟 ĐỒNG BỘ TUYỆT ĐỐI: Nếu chưa có tin nhắn, trả về Layout tràn viền giống hệt trang Landing
  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main transition-colors duration-200">

        {/* 🌟 Lớp phủ quầng sáng: Light Mode (Hồng - Tím dịu) | Dark Mode (Xanh - Tím đậm đà) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[650px] pointer-events-none z-0 rounded-full blur-[140px] transition-all
          bg-gradient-to-tr from-pink-400/15 via-purple-400/20 to-blue-400/15 
          dark:from-blue-600/22 dark:via-purple-600/25 dark:to-indigo-600/20"
        />

        {/* Khung giới hạn nội dung */}
        <div className="w-full max-w-3xl mx-auto px-4 space-y-8 z-10 flex flex-col items-center">
          {/* Màu chữ linh hoạt: text-neutral-900 (Light) và dark:text-white (Dark) */}
          <h1 className="text-3xl md:text-5xl font-black tracking-tight leading-tight max-w-3xl text-center mx-auto text-neutral-900 dark:text-neutral-100 transition-colors">
            <span className="block mb-2 text-neutral-900 dark:text-neutral-100">
              Trò chuyện thông minh cùng
            </span>
            <span className="inline-block bg-gradient-to-r from-pink-500 via-purple-500 to-blue-500 dark:from-purple-400 dark:via-purple-300 dark:to-blue-400 bg-clip-text !text-transparent">
              NovaChat AI
            </span>
          </h1>

          <div className="w-full">
            {chatInputComponent}
          </div>
        </div>
      </div>
    );
  }

  // ── Layout danh sách tin nhắn khi đã bắt đầu chat ──
  return (
    <div
      className="flex-1 overflow-y-auto"
      style={{ scrollbarWidth: "none", borderBottom: "1px solid var(--nc-divider)" }}
    >
      <div className="w-full pb-4">
        {messages.map((msg, index) => {
          const isLast = index === messages.length - 1;
          return (
            <ChatMessage
              key={msg.id || index}
              message={{
                id: msg.id,
                role: msg.role,
                content: msg.parts
                  .filter((part) => part.type === "text")
                  .map((part) => part.text)
                  .join(""),
                // Bật cờ này cho tin nhắn cuối khi AI đang trả lời, để ChatMessage
                // render text thường thay vì parse lại toàn bộ Markdown mỗi token.
                isStreaming: isLast && msg.role === "assistant" && status === "streaming",
                attachments: msg.parts.filter(isFileUIPart).map((part) => ({
                  mediaType: part.mediaType,
                  filename: part.filename,
                  url: part.url,
                })),
              }}
              isLast={isLast}
              isLoading={isLoading}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
            />
          );
        })}

        {/* ── Typing dots ── */}
        {showTypingDots && (
          <div className="flex w-full justify-start py-5">
            <div className="w-full max-w-3xl mx-auto flex gap-4 items-start px-4">
              <div className="flex-shrink-0 pt-0.5">
                <div className="h-7 w-7 bg-gradient-to-tr from-purple-500 to-blue-500 text-white rounded-full flex items-center justify-center shadow-lg">
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>

              <div className="flex items-center gap-1.5 py-2">
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
                <span className="typing-dot h-2 w-2 rounded-full" style={{ backgroundColor: "var(--nc-sidebar-muted)" }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Scroll anchor */}
      <div ref={messagesEndRef} className="h-4" />
    </div>
  );
}