"use client";

import { useState, useTransition, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createChatSession } from "./actions";
import ChatInput from "@/components/chat/chat-input";
import { Loader2, CheckCircle2 } from "lucide-react";

export default function ChatLandingPage() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();
  const [userName, setUserName] = useState<string>("bạn");
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationType, setVerificationType] = useState<"login" | "signup" | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>("gemini-2.5-flash");

  useEffect(() => {
    const saved = localStorage.getItem("nc_model");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring persisted preference on mount, matches existing pattern in chat-sidebar.tsx
    if (saved) setSelectedModel(saved);
  }, []);

  useEffect(() => {
    localStorage.setItem("nc_model", selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verified = params.get("verified");
    if (verified === "signup") {
      setIsVerifying(true);
      setVerificationType("signup");
      const channel = new BroadcastChannel("auth_verification");

      // Phát sự kiện báo email đã xác thực
      channel.postMessage({ type: "EMAIL_VERIFIED", verifiedType: "signup" });

      // Cố gắng đóng tab hiện tại nếu được phép
      try {
        window.close();
      } catch (e) {
        console.error("Không thể tự động đóng tab:", e);
      }

      // Sau 2.5s tắt màn hình chờ để họ tự do tương tác
      const timer = setTimeout(() => {
        setIsVerifying(false);
        setVerificationType(null);
        channel.close();
        // Xóa query param để khi reload không chạy lại logic này
        const newUrl = window.location.pathname;
        window.history.replaceState({}, "", newUrl);
      }, 2500);

      return () => {
        clearTimeout(timer);
        channel.close();
      };
    } else if (verified === "login" || verified === "true") {
      // Đăng nhập thành công -> bỏ qua modal, vào thẳng phòng chat
      const newUrl = window.location.pathname;
      window.history.replaceState({}, "", newUrl);
    }
  }, []);

  const handleStartChat = (promptText: string) => {
    if (!promptText.trim() || isPending) return;

    startTransition(async () => {
      try {
        const title = promptText.split(" ").slice(0, 5).join(" ") + "...";
        const chatId = await createChatSession(title);
        router.push(`/chat/${chatId}?prompt=${encodeURIComponent(promptText)}`);
      } catch (error) {
        console.error("Lỗi khi bắt đầu cuộc trò chuyện mới:", error);
      }
    });
  };

  if (isVerifying) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main font-sans transition-colors duration-200">
        {/* Glow effects */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] pointer-events-none z-0 rounded-full blur-[140px] bg-gradient-to-tr from-purple-500/10 to-blue-500/10 dark:from-purple-500/5 dark:to-blue-500/5" />
        
        <div className="bg-white/80 dark:bg-white/5 border border-neutral-200/50 dark:border-white/10 backdrop-blur-xl rounded-[24px] p-8 max-w-sm w-full text-center space-y-4 z-10 shadow-2xl dark:shadow-purple-950/20 animate-in scale-in duration-300">
          <div className="h-16 w-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto border border-emerald-500/20 shadow-lg shadow-emerald-500/10">
            <CheckCircle2 className="h-10 w-10 text-emerald-500 animate-[bounce_1s_infinite]" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
              Đăng ký thành công!
            </h3>
            <p className="text-xs text-neutral-500 dark:text-slate-400">
              Vui lòng quay lại tab cũ để tiếp tục. Bạn có thể đóng tab này.
            </p>
          </div>
          <div className="w-12 h-1.5 bg-neutral-200 dark:bg-slate-800 rounded-full overflow-hidden relative mx-auto">
            <div className="absolute top-0 left-0 h-full bg-gradient-to-r from-purple-500 to-blue-500 w-full animate-[shimmer_1.5s_infinite]" style={{ backgroundSize: '200% 100%' }}></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    /* ── Welcome screen cho trang page.tsx (Đồng bộ tuyệt đối bằng bg-nc-main) ── */
    <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main transition-colors duration-200">

      {/* 🌟 Lớp phủ quầng sáng: Khít hoàn hảo từng pixel và tone màu với ChatMessages */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[650px] pointer-events-none z-0 rounded-full blur-[140px] transition-all
        bg-gradient-to-tr from-pink-400/15 via-purple-400/20 to-blue-400/15 
        dark:from-blue-600/22 dark:via-purple-600/25 dark:to-indigo-600/20"
      />

      {/* Khung giới hạn nội dung chữ và ô input */}
      <div className="w-full max-w-3xl mx-auto px-4 space-y-8 z-10 flex flex-col items-center">

        {/* Welcome Header */}
        <h1 className="text-3xl md:text-5xl font-black tracking-tight leading-tight max-w-3xl text-center mx-auto transition-colors" style={{ color: "var(--nc-msg-text)" }}>
          <span className="block mb-2">
            Trò chuyện thông minh cùng
          </span>
          <span className="inline-block bg-gradient-to-r from-pink-500 via-purple-500 to-blue-500 dark:from-purple-400 dark:via-purple-300 dark:to-blue-400 bg-clip-text !text-transparent">
            NovaChat AI
          </span>
        </h1>

        {/* Input area */}
        <div className="w-full">
          <ChatInput
            input={input}
            handleInputChange={(e) => setInput(e.target.value)}
            handleSubmit={(e) => {
              e.preventDefault();
              handleStartChat(input);
            }}
            isLoading={isPending}
            stop={() => { }}
            model={selectedModel}
            onModelChange={setSelectedModel}
            className="bg-transparent w-full !p-0"
          />
        </div>

      </div>
    </div>
  );
}