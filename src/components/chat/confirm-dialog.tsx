"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Hộp thoại xác nhận dùng chung — cố tình KHÔNG chứa sẵn nội dung của bất kỳ
 * hành động cụ thể nào (regenerate, xoá, v.v.). Nơi gọi tự truyền tiêu đề,
 * thông điệp và nhãn nút để dùng lại cho mọi trường hợp cần hỏi trước khi làm
 * một việc không thể hoàn tác.
 */

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const mounted = useIsMounted();
  const [confirmed, setConfirmed] = useState(false);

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
      aria-label={title}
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
          <h2 className="text-[16px] font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[13px] mt-1.5 opacity-70">{message}</p>

        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
            style={{ borderColor: "var(--nc-popup-border)" }}
          >
            Hủy
          </button>
          {/* Khoá ngay sau cú bấm đầu: hộp thoại này chỉ dùng cho hành động
              không hoàn tác được, mà bấm nhanh hai lần thì `onConfirm` chạy hai
              lần trước khi component kịp gỡ đi. */}
          <button
            type="button"
            onClick={() => {
              if (confirmed) return;
              setConfirmed(true);
              onConfirm();
            }}
            disabled={confirmed}
            className="rounded-full px-3.5 py-2 text-[13px] font-medium transition cursor-pointer text-white disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ backgroundColor: "#ef4444" }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
