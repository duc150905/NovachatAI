"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createChatSession } from "./actions";
import { Sparkles, ArrowRight, Loader2, SendHorizontal } from "lucide-react";
import ChatInput from "@/components/chat/chat-input";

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

export default function ChatLandingPage() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleStartChat = (promptText: string) => {
    if (!promptText.trim() || isPending) return;

    startTransition(async () => {
      try {
        // 1. Tạo cuộc hội thoại mới
        // Đặt tiêu đề là 5 từ đầu tiên của prompt
        const title = promptText.split(" ").slice(0, 5).join(" ") + "...";
        const chatId = await createChatSession(title);

        // 2. Chuyển hướng kèm tham số tin nhắn đầu tiên
        router.push(`/chat/${chatId}?prompt=${encodeURIComponent(promptText)}`);
      } catch (error) {
        console.error("Lỗi khi bắt đầu cuộc trò chuyện mới:", error);
      }
    });
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 relative overflow-hidden">
      {/* Background Glow */}
      <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-purple-500/5 rounded-full blur-[160px] pointer-events-none" />

      <div className="w-full max-w-2xl space-y-10 z-10">
        {/* Welcome Header */}
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="h-16 w-16 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-2xl flex items-center justify-center shadow-2xl shadow-purple-500/20 mb-2">
            <Sparkles className="h-8 w-8 text-white" />
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-white">
            Chào mừng bạn đến với <span className="bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">NovaChat AI</span>
          </h1>
          <p className="text-slate-400 text-sm max-w-md">
            Mọi thứ bạn cần để tăng hiệu suất làm việc, lập trình, sáng tạo hoặc đơn giản là trò chuyện.
          </p>
        </div>

        {/* Input area */}
        <div className="w-full max-w-3xl mx-auto">
          <ChatInput
            input={input}
            handleInputChange={(e) => setInput(e.target.value)}
            handleSubmit={(e) => {
              e.preventDefault();
              handleStartChat(input);
            }}
            isLoading={isPending}
            stop={() => { }} // Trang chủ không cần dừng stream nên truyền hàm rỗng
            className="bg-transparent w-full !p-0"
          />
        </div>

        {/* Suggestions Grid */}
        <div className="space-y-4">
          <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest text-center">
            Một vài ý tưởng gợi ý
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SUGGESTIONS.map((sug, i) => (
              <button
                key={i}
                onClick={() => handleStartChat(sug.prompt)}
                disabled={isPending}
                className="group p-4 bg-white/3 hover:bg-white/7 border border-white/5 hover:border-white/10 rounded-2xl text-left cursor-pointer transition duration-300 relative overflow-hidden active:scale-[0.98] disabled:opacity-50"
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
      </div>
    </div>
  );
}
