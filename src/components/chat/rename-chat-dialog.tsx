"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useIsMounted } from "@/hooks/use-is-mounted";
import { LOGO_GRADIENT } from "@/lib/brand";

/**
 * Hộp thoại đổi tên cuộc trò chuyện, mở từ menu "⋮" nổi phía trên khung chat.
 *
 * Trước đây tiêu đề nằm ngay trên thanh header nên đổi tên chỉ cần chuyển
 * chữ đó thành ô nhập. Thanh header đã bị bỏ (không còn tiêu đề để bấm vào),
 * nên đổi tên cần một chỗ để gõ riêng — dựng theo đúng khuôn của
 * feedback-dialog.tsx / chat-files-dialog.tsx để trông như một anh em của
 * hai hộp thoại đó, không phải một kiểu popup khác.
 *
 * Việc lưu (gọi renameChatSession + router.refresh qua useTransition) vẫn do
 * chat-menu.tsx nắm giữ, giống hệt cách nó đã nắm pin/xoá — dialog này chỉ lo
 * phần nhập liệu và trả về tiêu đề đã trim.
 */

interface RenameChatDialogProps {
  currentTitle: string;
  onCancel: () => void;
  onConfirm: (title: string) => void;
}

export default function RenameChatDialog({ currentTitle, onCancel, onConfirm }: RenameChatDialogProps) {
  const mounted = useIsMounted();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  // Chọn sẵn toàn bộ chữ trong ô nhập ngay khi hộp thoại xuất hiện, để gõ là
  // thay thế luôn tên cũ thay vì phải tự bôi đen trước.
  useEffect(() => {
    inputRef.current?.select();
  }, []);

  // Khớp đúng quy tắc renameChatSession trong chat-sidebar.tsx: trim rồi bỏ
  // qua nếu rỗng (không lưu), luôn đóng hộp thoại dù có lưu hay không.
  const commit = () => {
    const title = inputRef.current?.value.trim() ?? "";
    onCancel();
    if (!title) return;
    onConfirm(title);
  };

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.55)" }}
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
      aria-label="Đổi tên cuộc trò chuyện"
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
          <h2 className="text-[16px] font-semibold">Đổi tên cuộc trò chuyện</h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng"
            className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <input
          ref={inputRef}
          autoFocus
          defaultValue={currentTitle}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          className="w-full mt-4 rounded-lg border px-3 py-2 text-[14px] outline-none"
          style={{
            backgroundColor: "var(--nc-popup-bg)",
            borderColor: "var(--nc-popup-border)",
            color: "var(--nc-popup-text)",
          }}
        />

        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
            style={{ borderColor: "var(--nc-popup-border)" }}
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={commit}
            // Cùng gradient với ô logo, không phải một sắc tím riêng: hai nút chính của
            // app mà lệch màu nhau thì nhìn như hai sản phẩm khác nhau.
            className="rounded-full px-4 py-2 text-[13px] font-medium text-white transition cursor-pointer hover:opacity-90"
            style={{ backgroundImage: LOGO_GRADIENT }}
          >
            Lưu
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
