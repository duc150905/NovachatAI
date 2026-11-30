import NovaLogo from "@/components/nova-logo";
import { ArrowRight } from "lucide-react";
import { AUTH_EYEBROW, AUTH_INPUT, AUTH_PRIMARY_BUTTON } from "./auth-backdrop";

/**
 * Bước đầu của trang đăng nhập: nhận email, hoặc đi thẳng qua Google.
 *
 * Component này KHÔNG tự quyết định nó đang hiện hay đang thu gọn — hai lớp
 * bọc lo việc đó nằm lại ở page.tsx, cạnh lớp bọc của bước mật khẩu. Hai bước
 * cùng nằm trong DOM và trượt qua nhau bằng grid-template-rows, nên hiệu ứng
 * đó là chuyện GIỮA hai bước; đọc được cả hai vế cạnh nhau thì mới sửa đúng.
 */
interface EmailStepProps {
  email: string;
  onEmailChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  error: string | null;
  onGoogleLogin: () => void;
}

export default function EmailStep({
  email,
  onEmailChange,
  onSubmit,
  error,
  onGoogleLogin,
}: EmailStepProps) {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col items-center text-center">
        <NovaLogo size={48} className="mb-5 rounded-[25%]" />
        <p className={AUTH_EYEBROW}>Đăng nhập · Đăng ký</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-white">NovaChat AI</h1>
        <p className="mt-2 max-w-[280px] text-sm leading-relaxed text-neutral-400">
          Đăng nhập để bắt đầu trò chuyện với AI
        </p>
      </div>

      {/* Đăng nhập bằng Google. Logo Google giữ nguyên bốn màu: đó là nhãn
          hiệu của Google, không phải màu trang trí của app. */}
      <div>
        <button
          type="button"
          onClick={onGoogleLogin}
          className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-lg border border-white/15 bg-transparent py-3.5 text-sm font-medium text-white transition duration-200 hover:border-white/30 hover:bg-white/5 active:scale-[0.98]"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          Tiếp tục với Google
        </button>
      </div>

      {/* Phân cách HOẶC */}
      <div className="flex items-center gap-4 py-1">
        <div className="h-px flex-1 bg-white/10" />
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-neutral-500">Hoặc</span>
        <div className="h-px flex-1 bg-white/10" />
      </div>

      {/* Form Email */}
      <form onSubmit={onSubmit} className="space-y-4">
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          placeholder="Địa chỉ email"
          className={AUTH_INPUT}
        />

        {error && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-center text-xs text-red-400">
            {error}
          </div>
        )}

        <button type="submit" className={AUTH_PRIMARY_BUTTON}>
          Tiếp tục
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
