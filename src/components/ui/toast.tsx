"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Toast tối giản, tự dựng thay vì kéo thêm thư viện: cả app chỉ cần đúng một
 * dòng thông báo ngắn sau khi gửi phản hồi.
 *
 * Mỗi lúc chỉ hiện MỘT toast — thông báo sau đè lên thông báo trước. Xếp chồng
 * nhiều toast là chuyện chưa ai cần, mà lại kéo theo quản lý hàng đợi.
 */

/**
 * `sticky` = ở lại cho tới khi có toast khác đè lên hoặc ai đó gọi hideToast().
 *
 * Có để phục vụ những việc KHÔNG biết trước bao lâu thì xong — xuất PDF/Word
 * chẳng hạn. Một cuộc trò chuyện dài mất quá 4 giây để dựng tệp, mà toast tự
 * tắt sau 4 giây thì lời nhắn "đang tạo" biến mất đúng lúc người dùng cần nó
 * nhất và họ tưởng nút bấm hỏng.
 */
type ToastOptions = { sticky?: boolean };

const ToastContext = createContext<{
  showToast: (message: string, options?: ToastOptions) => void;
  hideToast: () => void;
} | null>(null);

const VISIBLE_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const [sticky, setSticky] = useState(false);
  // Đổi khoá mỗi lần hiện, để thông báo mới luôn đặt lại đồng hồ tự ẩn kể cả
  // khi nội dung trùng hệt thông báo đang hiện.
  const [key, setKey] = useState(0);
  const mounted = useIsMounted();

  const showToast = useCallback((next: string, options?: ToastOptions) => {
    setMessage(next);
    setSticky(options?.sticky === true);
    setKey((k) => k + 1);
  }, []);

  const hideToast = useCallback(() => {
    setMessage(null);
    setSticky(false);
  }, []);

  // Ghi nhớ value của context: showToast đã ổn định nhờ useCallback, nhưng
  // nếu không bọc useMemo thì object { showToast } vẫn được tạo mới mỗi lần
  // render (do message/key đổi), khiến mọi consumer của useToast() render lại
  // dù showToast không đổi.
  const value = useMemo(() => ({ showToast, hideToast }), [showToast, hideToast]);

  useEffect(() => {
    if (message === null || sticky) return;
    const timer = setTimeout(() => setMessage(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [message, key, sticky]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Portal ra body: cột chat có nhiều lớp tạo stacking context, để nguyên
          tại chỗ thì z-index bị nhốt lại và toast chui xuống dưới nội dung. */}
      {mounted &&
        message !== null &&
        createPortal(
          // whitespace-pre-line: có thông báo gồm nhiều dòng (danh sách tệp bị từ
          // chối trong chat-input.tsx). Thiếu nó thì HTML nuốt sạch xuống dòng và
          // mọi lý do dính lại thành một dòng dài.
          <div
            key={key}
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] max-w-[90vw] whitespace-pre-line rounded-xl border px-4 py-2.5 text-[14px] shadow-xl animate-fade-in pointer-events-none"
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
