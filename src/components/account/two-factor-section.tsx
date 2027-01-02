"use client";

import { useState, useTransition } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor } from "@/app/(auth)/two-factor-actions";
import { useToast } from "@/components/ui/toast";
import { ACCENT_FILL } from "@/lib/brand";

type Setup = { factorId: string; qrCode: string; secret: string };

const OUTLINE_BUTTON =
  "flex items-center gap-2 rounded-full border px-5 py-2.5 text-[14px] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-nc-popup-hover";
const outline = { borderColor: "var(--nc-popup-border)" };
const muted = { color: "var(--nc-sb-muted)" };

/** Bật hoặc tắt mã 6 số trên điện thoại. */
export default function TwoFactorSection({ initialEnabled }: { initialEnabled: boolean }) {
  const { showToast } = useToast();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [isTurningOff, setIsTurningOff] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const close = () => {
    setSetup(null);
    setIsTurningOff(false);
    setCode("");
    setError(null);
  };

  const handleStart = () => {
    setError(null);
    startTransition(async () => {
      const result = await startTwoFactor();
      if ("error" in result) setError(result.error);
      else setSetup(result);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = setup ? await confirmTwoFactor(setup.factorId, code) : await disableTwoFactor(code);
      if ("error" in result) {
        setError(result.error);
        setCode("");
        return;
      }
      setEnabled(setup !== null);
      close();
      showToast(setup ? "Đã bật xác thực 2 lớp." : "Đã tắt xác thực 2 lớp.");
    });
  };

  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        <ShieldCheck className="h-4 w-4" /> Xác thực 2 lớp
      </h2>
      <p className="text-[14px] leading-relaxed" style={muted}>
        {enabled
          ? "Đang bật. Mỗi lần đăng nhập, bạn cần thêm mã 6 số từ ứng dụng xác thực trên điện thoại."
          : "Khi bật, đăng nhập cần thêm mã 6 số trên điện thoại. Người khác biết mật khẩu của bạn cũng không vào được."}
      </p>

      {setup && (
        <ol className="list-decimal space-y-3 pl-5 text-[14px] leading-relaxed">
          <li>
            Mở một ứng dụng xác thực (Google Authenticator, Microsoft Authenticator…) và quét mã này.
            {/* Nền trắng cố định: máy quét cần tương phản, kể cả ở giao diện tối. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh data: tạo tại chỗ, không có gì để tối ưu */}
            <img src={setup.qrCode} alt="Mã QR để quét" className="mt-2 h-44 w-44 rounded-xl bg-white p-2" />
          </li>
          <li>
            Chép mã khoá này cất ở chỗ an toàn. Mất điện thoại thì nhập nó vào điện thoại mới để lấy lại mã 6 số.
            Mã chỉ hiện một lần.
            <code className="mt-2 block select-all break-all font-mono text-[13px]">{setup.secret}</code>
          </li>
          <li>Nhập mã 6 số đang hiện trong ứng dụng.</li>
        </ol>
      )}

      {setup || isTurningOff ? (
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Mã 6 số"
            aria-label="Mã 6 số"
            required
            maxLength={7}
            className="w-full rounded-xl border px-3.5 py-2.5 text-[14px] outline-none transition"
            style={{
              backgroundColor: "var(--nc-input-bg)",
              borderColor: "var(--nc-input-border)",
              color: "var(--nc-input-text)",
            }}
          />
          {error && (
            <p role="alert" className="text-[13px] text-red-400">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isPending}
              className="flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-medium transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              style={ACCENT_FILL}
            >
              {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {setup ? "Bật" : "Tắt"}
            </button>
            <button type="button" onClick={close} disabled={isPending} className={OUTLINE_BUTTON} style={outline}>
              Huỷ
            </button>
          </div>
        </form>
      ) : (
        <>
          {error && (
            <p role="alert" className="text-[13px] text-red-400">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={enabled ? () => setIsTurningOff(true) : handleStart}
            disabled={isPending}
            className={OUTLINE_BUTTON}
            style={outline}
          >
            {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {enabled ? "Tắt xác thực 2 lớp" : "Bật xác thực 2 lớp"}
          </button>
        </>
      )}
    </section>
  );
}
