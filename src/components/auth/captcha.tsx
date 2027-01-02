"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

/**
 * Ô "tôi là người thật" của Cloudflare Turnstile.
 *
 * Ô này chỉ lấy MÃ. Người kiểm mã là Supabase, nên script bỏ qua app mà gọi thẳng
 * Supabase cũng bị chặn. Không đặt `NEXT_PUBLIC_TURNSTILE_SITE_KEY` thì không có ô nào.
 */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      // Quên lần hỏng này, để lần mở form sau còn tải lại.
      loading = null;
      script.remove();
      reject(new Error("Không tải được Turnstile"));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.append(script);
  });
  return loading;
}

const WAITING = "Hãy đợi ô kiểm tra người thật hiện dấu tích rồi bấm lại.";
const BROKEN =
  "Không chạy được ô kiểm tra người thật. Hãy tắt phần mềm chặn quảng cáo cho trang này rồi tải lại trang.";

export interface CaptchaHandle {
  /** Mã để gửi kèm, hoặc lý do chưa gửi được. Không dùng CAPTCHA thì không có cả hai. */
  check(): { token?: string; problem?: string };
  /** Mỗi mã chỉ dùng được một lần, nên phải gọi sau MỖI lần gửi, kể cả khi thất bại. */
  reset(): void;
}

export default function Captcha({ ref, theme }: { ref: Ref<CaptchaHandle>; theme?: "dark" }) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const boxRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<{ turnstile: Turnstile; id: string } | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [isBroken, setIsBroken] = useState(false);

  useEffect(() => {
    if (!siteKey) return;
    let isGone = false;
    loadTurnstile().then(
      (turnstile) => {
        if (isGone || !boxRef.current) return;
        const id = turnstile.render(boxRef.current, {
          sitekey: siteKey,
          // Cỡ co giãn không hẹp hơn 300px được, mà form trên điện thoại hẹp hơn thế.
          size: boxRef.current.clientWidth < 300 ? "compact" : "flexible",
          language: "vi",
          // Màu của app do class trên <html> quyết định, không theo máy như "auto".
          theme: theme ?? (document.documentElement.classList.contains("dark") ? "dark" : "light"),
          callback: (token: string) => {
            tokenRef.current = token;
            setIsBroken(false);
          },
          "expired-callback": () => {
            tokenRef.current = null;
          },
          // Trả về true: đã tự xử lý. Turnstile vẫn tự thử lại sau vài giây.
          "error-callback": () => {
            tokenRef.current = null;
            setIsBroken(true);
            return true;
          },
        });
        widgetRef.current = { turnstile, id };
      },
      () => {
        if (!isGone) setIsBroken(true);
      }
    );
    return () => {
      isGone = true;
      tokenRef.current = null;
      widgetRef.current?.turnstile.remove(widgetRef.current.id);
      widgetRef.current = null;
    };
  }, [siteKey, theme]);

  useImperativeHandle(
    ref,
    () => ({
      check: () => {
        if (!siteKey) return {};
        if (tokenRef.current) return { token: tokenRef.current };
        return { problem: isBroken ? BROKEN : WAITING };
      },
      reset: () => {
        tokenRef.current = null;
        widgetRef.current?.turnstile.reset(widgetRef.current.id);
      },
    }),
    [siteKey, isBroken]
  );

  if (!siteKey) return null;
  return (
    <div>
      {/* Giữ sẵn chỗ bằng chiều cao của ô, để form không giật khi ô hiện ra. */}
      <div ref={boxRef} className="min-h-[65px]" />
      {isBroken && <p className="mt-1 text-xs text-red-400">{BROKEN}</p>}
    </div>
  );
}
