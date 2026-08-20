"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Loader2, X } from "lucide-react";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Hiện link công khai vừa tạo, cho chép lại.
 *
 * Component này CỐ TÌNH không tự tạo link. Nó chỉ nhận `url` đã có hoặc `error`.
 * Bản đầu tự gọi createSharedChat trong một effect lúc mount, và một lần bấm
 * chia sẻ đã sinh ra hai link — effect chạy lại mỗi lần component mount lại.
 * Việc tạo link giờ nằm ở trình xử lý sự kiện bấm trong chat-menu.tsx.
 *
 * `url === null` và `error === false` nghĩa là đang tạo.
 */
export default function ShareChatDialog({
  url,
  error,
  onClose,
}: {
  url: string | null;
  error: boolean;
  onClose: () => void;
}) {
  const isMounted = useIsMounted();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Không có quyền vào bộ nhớ tạm thì link vẫn nằm nguyên trên màn hình để
      // bôi đen chép tay — không cần báo lỗi gì thêm.
    }
  };

  if (!isMounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      <div
        className="relative w-full max-w-md rounded-2xl border p-5 shadow-2xl animate-scale-in"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-[16px] font-semibold">Chia sẻ cuộc trò chuyện</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <p className="text-[14px] text-red-500">
            Không tạo được link. Thử lại giúp nhé.
          </p>
        ) : !url ? (
          <div className="flex items-center gap-2 text-[14px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tạo link…</span>
          </div>
        ) : (
          <>
            <div
              className="flex items-center gap-2 rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              <span className="min-w-0 flex-1 truncate text-[13px]">{url}</span>
              <button
                onClick={handleCopy}
                className="flex-shrink-0 rounded-lg p-1.5 cursor-pointer"
                aria-label="Chép link"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-green-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Nói thẳng ra chứ không để người dùng tự suy: mã link là lớp bảo
                vệ DUY NHẤT, ai cầm được link là xem được. Và bản chia sẻ đông
                cứng — hai điều này là thứ người ta hay hiểu sai nhất về một
                link chia sẻ, mà nhìn vào một cái URL trong ô thì không đoán ra. */}
            <p className="mt-3 text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
              Bất kỳ ai có link đều xem được, không cần đăng nhập. Trang này hiện
              cuộc trò chuyện tại thời điểm bạn bấm chia sẻ — bạn nhắn tiếp thì
              nội dung trên đó không đổi. Xoá link ở mục “Link công khai của bạn”
              trong phần cài đặt.
            </p>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
