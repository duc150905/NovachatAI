"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Toast tối giản, tự dựng thay vì kéo thêm thư viện: cả app chỉ cần đúng một
 * dòng thông báo ngắn sau khi gửi phản hồi.
 *
 * Mỗi lúc chỉ hiện MỘT toast — thông báo sau đè lên thông báo trước. Xếp chồng
 * nhiều toast là chuyện chưa ai cần, mà lại kéo theo quản lý hàng đợi.
 */

const ToastContext = createContext<{ showToast: (message: string) => void } | null>(null);

const VISIBLE_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  // Đổi khoá mỗi lần hiện, để thông báo mới luôn đặt lại đồng hồ tự ẩn kể cả
  // khi nội dung trùng hệt thông báo đang hiện.
  const [key, setKey] = useState(0);
  const [mounted, setMounted] = useState(false);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);

  const showToast = useCallback((next: string) => {
    setMessage(next);
    setKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [message, key]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {/* Portal ra body: cột chat có nhiều lớp tạo stacking context, để nguyên
          tại chỗ thì z-index bị nhốt lại và toast chui xuống dưới nội dung. */}
      {mounted &&
        message !== null &&
        createPortal(
          <div
            key={key}
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] max-w-[90vw] rounded-xl border px-4 py-2.5 text-[14px] shadow-xl animate-fade-in pointer-events-none"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            {message}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast phải nằm trong <ToastProvider>");
  return context;
}
