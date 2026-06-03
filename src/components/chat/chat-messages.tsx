"use client";

import { useEffect, useRef } from "react";
import type { UIMessage } from "ai";
import ChatMessage from "./chat-message";
import { Sparkles, ArrowRight } from "lucide-react";

interface ChatMessagesProps {
  messages: UIMessage[];
  isLoading: boolean;
  onSelectSuggestion: (text: string) => void;
}

const SUGGESTIONS = [
  {
    title: "Giải thích khái niệm",
    desc: "Cơ chế hoạt động của lượng tử",
    prompt: "Giải thích cơ chế hoạt động của máy tính lượng tử một cách đơn giản, dễ hiểu.",
  },
  {
    title: "Soạn thảo văn bản",
    desc: "Viết email xin nghỉ ốm",
    prompt: "Viết một email xin nghỉ ốm ngắn gọn gửi cho sếp bằng tiếng Việt lịch sự.",
  },
  {
    title: "Sửa lỗi lập trình",
    desc: "React Hook useEffect bị lặp vô hạn",
    prompt: "Tại sao React Hook useEffect bị lặp vô hạn và cách khắc phục lỗi này?",
  },
  {
    title: "Sáng tạo nội dung",
    desc: "Ý tưởng làm video ngắn",
    prompt: "Gợi ý 5 ý tưởng làm video ngắn về chủ đề học lập trình cho người mới bắt đầu.",
  },
];

export default function ChatMessages({
  messages,
  isLoading,
  onSelectSuggestion,
}: ChatMessagesProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Tự động cuộn xuống cuối màn hình khi có tin nhắn mới
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  return (
    <div className="flex-1 overflow-y-auto divide-y divide-white/5 scrollbar-thin scrollbar-thumb-white/5">
      {messages.length === 0 ? (
        /* Empty State: Gợi ý câu hỏi */
        <div className="max-w-2xl mx-auto px-4 py-16 flex flex-col items-center justify-center min-h-[70vh] space-y-8">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="h-14 w-14 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-2xl flex items-center justify-center shadow-xl shadow-purple-500/10 mb-2">
              <Sparkles className="h-7 w-7 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-white tracking-tight">
              Hôm nay tui có thể giúp gì cho bạn?
            </h2>
            <p className="text-slate-400 text-sm max-w-md">
              Chọn một câu hỏi gợi ý bên dưới hoặc tự nhập tin nhắn để bắt đầu trò chuyện cùng NovaChat.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full pt-4">
            {SUGGESTIONS.map((sug, i) => (
              <button
                key={i}
                onClick={() => onSelectSuggestion(sug.prompt)}
                className="group p-4 bg-white/5 hover:bg-white/10 border border-white/5 hover:border-white/10 rounded-2xl text-left cursor-pointer transition duration-300 relative overflow-hidden active:scale-[0.98]"
              >
                <h4 className="text-sm font-semibold text-slate-200 group-hover:text-white flex items-center justify-between">
                  {sug.title}
                  <ArrowRight className="h-3.5 w-3.5 text-slate-500 group-hover:text-purple-400 group-hover:translate-x-1 transition-all" />
                </h4>
                <p className="text-xs text-slate-400 mt-1">{sug.desc}</p>
              </button>
            ))}
          </div>
        </div>
      ) : (
        /* Render danh sách tin nhắn */
        <div className="w-full">
          {messages.map((msg, index) => (
            <ChatMessage
              key={msg.id || index}
              message={{
                id: msg.id,
                role: msg.role,
                content: msg.parts
                  .filter((part) => part.type === "text")
                  .map((part) => part.text)
                  .join(""),
              }}
            />
          ))}

          {/* Hiển thị hiệu ứng loading khi AI đang trả lời nhưng chưa stream chữ */}
          {isLoading && messages[messages.length - 1]?.role === "user" && (
            <div className="flex w-full gap-4 p-6 bg-white/2">
              <div className="flex-shrink-0">
                <div className="h-9 w-9 bg-gradient-to-tr from-purple-500 to-blue-500 text-white rounded-lg flex items-center justify-center shadow-lg animate-pulse">
                  <Sparkles className="h-5 w-5 animate-spin" style={{ animationDuration: '3s' }} />
                </div>
              </div>
              <div className="flex-1 space-y-2 mt-1">
                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  NovaChat AI
                </div>
                <div className="flex space-x-1.5 items-center pt-2">
                  <div className="w-2.5 h-2.5 bg-purple-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                  <div className="w-2.5 h-2.5 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                  <div className="w-2.5 h-2.5 bg-purple-300 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Anchor để scroll-to-bottom */}
      <div ref={messagesEndRef} className="h-8" />
    </div>
  );
}
