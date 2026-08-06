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
      {/* Quầng sáng nền: một sắc tím hắt từ mép dưới lên.
          Không đặt chính giữa như trước — chỗ đậm màu nhất khi đó nằm ngay sau
          chữ, làm giảm tương phản đúng phần cần đọc nhất.
          Dùng biến CSS thay cho `dark:` để không lặp lại lỗi cũ: khi class .dark
          chưa kịp áp lên thẻ html thì nhánh `dark:` rơi về màu chế độ sáng. */}
      <div
        className="absolute inset-0 pointer-events-none z-0 transition-colors duration-200"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 90% 55% at 50% 118%, var(--nc-glow), transparent 70%)",
        }}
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
