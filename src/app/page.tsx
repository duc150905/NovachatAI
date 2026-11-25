import Link from "next/link";
import { Sparkles, ArrowRight, Shield, MessageSquare, Cpu } from "lucide-react";
import NovaLogo from "@/components/nova-logo";
import NovaEmblem from "@/components/landing/nova-emblem";

export default function Home() {
  return (
    <div className="min-h-screen bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] text-slate-100 flex flex-col justify-between relative overflow-hidden font-sans">
      {/* Background Glow effects */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Navigation */}
      <header className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex items-center justify-between z-10">
        <div className="flex items-center gap-2 sm:gap-3">
          <NovaLogo size={36} className="rounded-[25%] shadow-lg shadow-purple-500/20" />
          <span className="font-extrabold text-sm sm:text-lg whitespace-nowrap tracking-wide bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
            NovaChat AI
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <Link
            href="/login"
            className="text-sm whitespace-nowrap font-semibold text-slate-300 hover:text-white transition"
          >
            Đăng nhập
          </Link>
          <Link
            href="/login"
            className="text-sm whitespace-nowrap font-semibold bg-white/10 hover:bg-white/15 border border-white/10 rounded-xl px-3 sm:px-4 py-2 transition"
          >
            Đăng ký
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <main className="max-w-4xl mx-auto px-6 text-center py-12 md:py-16 flex flex-col items-center justify-center space-y-7 z-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-purple-500/10 border border-purple-500/20 rounded-full text-xs font-semibold text-purple-300">
          <Sparkles className="h-3.5 w-3.5" />
          Trải nghiệm Trí Tuệ Nhân Tạo chuẩn chỉnh nhất
        </div>

        <NovaEmblem />

        <h1 className="text-4xl md:text-6xl font-black tracking-tight leading-tight max-w-3xl">
          Trò chuyện thông minh cùng{" "}
          <span className="bg-gradient-to-r from-purple-400 via-purple-300 to-blue-400 bg-clip-text text-transparent">
            NovaChat AI
          </span>
        </h1>

        <p className="text-slate-400 text-base md:text-lg max-w-xl leading-relaxed">
          Nền tảng chatbot AI thế hệ mới được xây dựng trên Next.js và tích hợp mô hình Gemini 3.5 Flash-Lite cực nhanh, giúp nâng tầm trải nghiệm cá nhân của bạn.
        </p>

        <div className="flex flex-col sm:flex-row gap-4 pt-4">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-bold rounded-xl px-8 py-4 cursor-pointer shadow-lg shadow-purple-600/20 hover:shadow-purple-600/30 transition-[transform,box-shadow,background-image] duration-200 motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-[0.98] motion-reduce:transition-none"
          >
            Trò chuyện ngay bây giờ
            <ArrowRight className="h-5 w-5" />
          </Link>
        </div>

        {/* Feature Highlights */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-16 max-w-3xl w-full">
          <div className="p-6 bg-white/3 border border-white/5 rounded-2xl text-left space-y-3">
            <div className="h-10 w-10 bg-purple-500/10 rounded-xl flex items-center justify-center">
              <MessageSquare className="h-5 w-5 text-purple-400" />
            </div>
            <h3 className="font-semibold text-slate-200">Streaming Siêu Tốc</h3>
            <p className="text-slate-400 text-xs leading-relaxed">
              Trải nghiệm hồi đáp dạng dòng chảy (streaming) chữ chạy mượt mà tức thì từ AI.
            </p>
          </div>

          <div className="p-6 bg-white/3 border border-white/5 rounded-2xl text-left space-y-3">
            <div className="h-10 w-10 bg-blue-500/10 rounded-xl flex items-center justify-center">
              <Cpu className="h-5 w-5 text-blue-400" />
            </div>
            <h3 className="font-semibold text-slate-200">Trí tuệ Gemini</h3>
            <p className="text-slate-400 text-xs leading-relaxed">
              Vận hành bởi Gemini 3.5 Flash-Lite – mô hình mạnh mẽ, hiệu quả và tối ưu của Google.
            </p>
          </div>

          <div className="p-6 bg-white/3 border border-white/5 rounded-2xl text-left space-y-3">
            <div className="h-10 w-10 bg-emerald-500/10 rounded-xl flex items-center justify-center">
              <Shield className="h-5 w-5 text-emerald-400" />
            </div>
            <h3 className="font-semibold text-slate-200">Bảo mật & Đồng bộ</h3>
            <p className="text-slate-400 text-xs leading-relaxed">
              Tích hợp xác thực bởi Supabase, lịch sử cuộc trò chuyện luôn được bảo mật và lưu trữ tức thì.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="w-full text-center py-8 text-xs text-slate-500 border-t border-white/5 z-10">
        © 2026 NovaChat AI. Phát triển bởi{" "}
        <a
          href="https://github.com/duc150905"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-slate-400 underline decoration-white/20 hover:text-white hover:decoration-white/50 transition"
        >
          Lê Phỉ Minh Đức
        </a>
        .
      </footer>
    </div>
  );
}

