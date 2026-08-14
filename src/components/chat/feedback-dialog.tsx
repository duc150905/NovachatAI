"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Hỏi lý do khi người dùng bấm không thích, theo mẫu của Gemini.
 *
 * Danh sách lý do CỐ TÌNH ngắn hơn mẫu: mẫu có thêm mục về tính năng cá nhân
 * hoá, mà NovaChat không có tính năng đó — để lại thì thành một lựa chọn không
 * ai chọn đúng được.
 */

const REASONS = [
  "Phản cảm / Không an toàn",
  "Không đúng sự thật",
  "Không tuân theo chỉ dẫn",
  "Khác",
];

interface FeedbackDialogProps {
  onSelect: (reason: string) => void;
  onClose: () => void;
}

// Không dùng useState + useEffect(() => setMounted(true), []) cho cờ "đã mount
// ở client": eslint-plugin-react-hooks (react-hooks/set-state-in-effect) coi
// setState đồng bộ trong effect là lỗi, kể cả khi effect chỉ chạy một lần lúc
// mount. useSyncExternalStore là cách chuẩn để lấy giá trị "chỉ đúng ở client"
// mà không tự gọi setState: getServerSnapshot trả false lúc SSR/hydrate,
// getSnapshot trả true sau đó — React tự render lại, không cần effect nào set
// state cả.
const emptySubscribe = () => () => {};

export default function FeedbackDialog({ onSelect, onClose }: FeedbackDialogProps) {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.55)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Phản hồi"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[16px] font-semibold">Đã xảy ra lỗi gì?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[13px] mt-1.5 opacity-70">
          Ý kiến của bạn sẽ giúp NovaChat trả lời tốt hơn.
        </p>

        <div className="flex flex-wrap gap-2 mt-4">
          {REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              onClick={() => onSelect(reason)}
              className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              {reason}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
