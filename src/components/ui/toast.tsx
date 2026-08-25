"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Toast tối giản, tự dựng thay vì kéo thêm thư viện.
 *
 * Nhiều toast XẾP CHỒNG được, mới nhất nằm dưới cùng. Trước đây mỗi lúc chỉ
 * hiện đúng một cái và cái sau đè cái trước — đủ dùng cho tới khi việc chọn tệp
 * cần báo mỗi tệp hỏng một dòng riêng: bắn bốn thông báo liên tiếp thì người
 * dùng chỉ kịp thấy cái cuối cùng, ba cái kia biến mất không dấu vết.
 *
 * KHÔNG có trần số toast ở đây. Nơi gọi biết rõ nó sắp bắn bao nhiêu cái và tự
 * giới hạn (xem chat-input.tsx); đặt trần ở đây thì thông báo bị nuốt âm thầm,
 * đúng thứ vừa đi sửa.
 */

/**
 * `sticky` = ở lại cho tới khi ai đó gọi hideToast().
 *
 * Có để phục vụ những việc KHÔNG biết trước bao lâu thì xong — xuất PDF/Word
 * chẳng hạn. Một cuộc trò chuyện dài mất quá 4 giây để dựng tệp, mà toast tự
 * tắt sau 4 giây thì lời nhắn "đang tạo" biến mất đúng lúc người dùng cần nó
 * nhất và họ tưởng nút bấm hỏng.
 */
type ToastOptions = { sticky?: boolean };

type ToastItem = { id: number; message: string; sticky: boolean };

const ToastContext = createContext<{
  showToast: (message: string, options?: ToastOptions) => void;
  hideToast: () => void;
} | null>(null);

const VISIBLE_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const mounted = useIsMounted();

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const showToast = useCallback(
    (message: string, options?: ToastOptions) => {
      const id = nextId.current++;
      const sticky = options?.sticky === true;
      setToasts((prev) => [...prev, { id, message, sticky }]);
      // Mỗi toast giữ đồng hồ của riêng nó. Một đồng hồ dùng chung sẽ khiến cái
      // hiện sau bị tắt sớm theo cái hiện trước.
      if (!sticky) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), VISIBLE_MS)
        );
      }
    },
    [dismiss]
  );

  /**
   * Chỉ gỡ những toast `sticky` — thứ duy nhất không tự tắt được.
   *
   * Cố ý KHÔNG xoá sạch: nơi gọi thường gỡ thông báo "đang làm" rồi hiện ngay
   * một thông báo lỗi, và xoá tất cả sẽ nuốt luôn thông báo lỗi đó nếu hai lời
   * gọi đảo thứ tự.
   */
  const hideToast = useCallback(() => {
    setToasts((prev) => prev.filter((toast) => !toast.sticky));
  }, []);

  const value = useMemo(() => ({ showToast, hideToast }), [showToast, hideToast]);

  // Dọn mọi đồng hồ còn treo khi provider bị gỡ.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Portal ra body: cột chat có nhiều lớp tạo stacking context, để nguyên
          tại chỗ thì z-index bị nhốt lại và toast chui xuống dưới nội dung. */}
      {mounted &&
        toasts.length > 0 &&
        createPortal(
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] flex flex-col items-center gap-2 pointer-events-none">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                role="status"
                aria-live="polite"
                // truncate (nowrap + cắt kèm dấu ba chấm): mỗi thông báo phải
                // nằm gọn trên MỘT dòng. Tên tệp dài thì cắt bớt, chứ không được
                // xuống dòng — một hộp toast hai ba dòng chữ trông như lỗi hiển
                // thị chứ không như một lời nhắn. `title` giữ lại nguyên văn để
                // rê chuột vào vẫn đọc được tên đầy đủ.
                className="max-w-[90vw] truncate rounded-xl border px-4 py-2.5 text-[14px] shadow-xl animate-fade-in"
                style={{
                  backgroundColor: "var(--nc-popup-bg)",
                  borderColor: "var(--nc-popup-border)",
                  color: "var(--nc-popup-text)",
                }}
                title={toast.message}
              >
                {toast.message}
              </div>
            ))}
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
