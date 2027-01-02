"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { verifyLoginCode } from "@/app/(auth)/two-factor-actions";
import AuthBackdrop, { AUTH_CARD, AUTH_INPUT, AUTH_PRIMARY_BUTTON } from "@/components/auth/auth-backdrop";
import CornerMarks from "@/components/ui/corner-marks";

export default function VerifyCodeForm({ next }: { next: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await verifyLoginCode(code);
      if ("error" in result) {
        setError(result.error);
        setCode("");
        return;
      }
      // Tải lại cả trang: mọi thứ phía server phải đọc phiên mới.
      window.location.href = next;
    });
  };

  return (
    <AuthBackdrop>
      <div className={AUTH_CARD}>
        <CornerMarks />
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.04]">
            <ShieldCheck className="h-5 w-5 text-white" strokeWidth={1.5} />
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-white">Nhập mã xác thực</h1>
          <p className="text-sm text-neutral-400 mt-2 max-w-[300px] leading-relaxed">
            Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số của NovaChat.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            aria-label="Mã 6 số"
            autoFocus
            required
            maxLength={7}
            className={`${AUTH_INPUT} text-center tracking-[0.3em]`}
          />

          {error && (
            <div
              role="alert"
              className="bg-red-500/10 border border-red-500/20 rounded-lg p-3.5 text-xs text-red-400 font-medium text-center leading-relaxed"
            >
              {error}
            </div>
          )}

          <button type="submit" disabled={isPending} className={AUTH_PRIMARY_BUTTON}>
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang kiểm tra...
              </>
            ) : (
              <>
                Tiếp tục
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <form action={logout} className="text-center pt-4">
          <button
            type="submit"
            className="cursor-pointer text-xs text-neutral-400 underline decoration-white/20 underline-offset-4 transition-colors hover:text-white"
          >
            Đăng xuất
          </button>
        </form>
      </div>
    </AuthBackdrop>
  );
}
