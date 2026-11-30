"use client";

import { CheckCircle2 } from "lucide-react";

/**
 * Thẻ báo trạng thái xác thực (đăng ký/đăng nhập thành công, đang chuyển hướng).
 *
 * Dùng chung cho cả ba nơi từng tự viết một bản riêng: modal ở tab gốc, màn hình
 * chờ ở tab mở từ link mail (login/page.tsx), và màn hình xác nhận trên /chat.
 * Ba bản đó đã bắt đầu lệch nhau về màu — đúng kiểu trùng lặp đã gây ra lỗi chữ
 * đen trên nền tối ở màn hình chào trước đây.
 *
 * `tone`:
 *  - "auto"  → theo giao diện sáng/tối của app, dùng cho /chat.
 *  - "dark"  → ép tối, dùng cho trang đăng nhập vì nền trang đó luôn là dải màu
 *              tối cố định, thẻ sáng đặt lên sẽ chỏi.
 */

interface AuthStatusCardProps {
  title: string;
  description: string;
  tone?: "auto" | "dark";
}

const DARK = {
  bg: "#0a0a0a",
  border: "rgba(255,255,255,.09)",
  text: "#f5f5f4",
  subtext: "#a1a1aa",
  track: "rgba(255,255,255,.08)",
};

export default function AuthStatusCard({
  title,
  description,
  tone = "auto",
}: AuthStatusCardProps) {
  const isDark = tone === "dark";

  return (
    <div
      className="w-full max-w-[380px] rounded-[20px] p-8 text-center flex flex-col items-center gap-5 animate-scale-in"
      style={{
        backgroundColor: isDark ? DARK.bg : "var(--nc-popup-bg)",
        border: `1px solid ${isDark ? DARK.border : "var(--nc-popup-border)"}`,
        boxShadow: "0 24px 48px -12px rgba(0,0,0,.35)",
      }}
    >
      {/* Vòng tròn dấu tích — dùng màu ngọc lục bảo bán trong suốt nên hợp cả nền
          sáng lẫn nền tối, không cần hai bộ màu riêng. */}
      <div
        className="h-14 w-14 rounded-full flex items-center justify-center"
        style={{
          backgroundColor: "rgba(16,185,129,.12)",
          border: "1px solid rgba(16,185,129,.28)",
        }}
      >
        <CheckCircle2 className="h-7 w-7" style={{ color: "#10b981" }} />
      </div>

      <div className="space-y-1.5">
        <h3
          className="text-[17px] font-medium tracking-tight"
          style={{ color: isDark ? DARK.text : "var(--nc-msg-text)" }}
        >
          {title}
        </h3>
        <p
          className="text-[13px] leading-relaxed"
          style={{ color: isDark ? DARK.subtext : "var(--nc-msg-subtext)" }}
        >
          {description}
        </p>
      </div>

      {/* Thanh tiến trình mảnh: một vệt sáng chạy qua, theo màu nhấn của app
          (trắng trên nền tối, đen trên nền sáng). */}
      <div
        className="w-16 h-1 rounded-full overflow-hidden relative"
        style={{ backgroundColor: isDark ? DARK.track : "var(--nc-popup-hover)" }}
      >
        <div
          className="absolute inset-0 w-full animate-[shimmer_1.5s_infinite]"
          style={{
            backgroundImage: `linear-gradient(to right, transparent, ${isDark ? "#ffffff" : "var(--nc-accent)"}, transparent)`,
            backgroundSize: "200% 100%",
          }}
        />
      </div>
    </div>
  );
}
