"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/**
 * Màn hình chào khi chưa có tin nhắn nào.
 *
 * Dùng chung cho CẢ HAI nơi: trang /chat (chat/page.tsx) và trạng thái rỗng
 * của khung tin nhắn (chat-messages.tsx). Trước đây mỗi nơi tự viết một bản
 * riêng, và chúng đã trôi lệch nhau — một bên tô màu bằng biến CSS
 * (--nc-msg-text, ra trắng đúng), bên kia bằng class Tailwind
 * (text-neutral-900 dark:text-neutral-100, ra đen gần như tàng hình trên nền
 * tối). Gộp lại một chỗ để không thể lệch lần nữa.
 */

const LOGO_GRADIENT = "linear-gradient(to top right, #a855f7, #3b82f6)";

export default function ChatWelcome({ children }: { children: React.ReactNode }) {
  const [userName, setUserName] = useState<string>("bạn");

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      const name = user.user_metadata?.full_name || user.email?.split("@")[0] || "bạn";
      setUserName(name.split(" ").slice(0, 2).join(" "));
    });
  }, []);

  return (
    <div className="flex-1 flex flex-col items-center justify-center h-full w-full relative overflow-hidden bg-nc-main transition-colors duration-200">
      {/* Quầng sáng nền */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[650px] pointer-events-none z-0 rounded-full blur-[140px] transition-all
          bg-gradient-to-tr from-pink-400/15 via-purple-400/20 to-blue-400/15
          dark:from-blue-600/22 dark:via-purple-600/25 dark:to-indigo-600/20"
      />

      <div className="w-full max-w-3xl mx-auto px-4 space-y-8 z-10 flex flex-col items-center">
        <div className="flex items-center gap-3.5">
          <div
            className="h-10 w-10 rounded-[10px] flex items-center justify-center flex-shrink-0"
            style={{
              backgroundImage: LOGO_GRADIENT,
              boxShadow: "0 8px 20px -6px rgba(168,85,247,.5)",
            }}
          >
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <h1
            className="text-2xl md:text-3xl tracking-tight"
            style={{ color: "var(--nc-msg-text)" }}
          >
            Chào mừng, {userName}
          </h1>
        </div>

        <div className="w-full">{children}</div>
      </div>
    </div>
  );
}
