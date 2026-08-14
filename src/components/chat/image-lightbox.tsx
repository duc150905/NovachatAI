"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ImageIcon } from "lucide-react";

/**
 * Xem ảnh toàn màn hình. Tách riêng khỏi attachment-preview vì phần khung chat
 * sau này cũng cần xem ảnh đã gửi bằng đúng giao diện này.
 */

interface ImageLightboxProps {
  url: string;
  filename?: string;
  onClose: () => void;
}

export default function ImageLightbox({ url, filename = "Ảnh đính kèm", onClose }: ImageLightboxProps) {
  // Esc để đóng. Gắn ở window vì lớp phủ không giữ focus — người dùng vừa bấm
  // vào ảnh thu nhỏ nên focus vẫn đang ở nút đó.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Portal thẳng ra document.body: nếu render tại chỗ, lớp phủ sẽ nằm trong
  // stacking context z-20 của khung nhập liệu (chat-input.tsx), khiến z-[100]
  // dưới đây chỉ có độ sâu hiệu lực là 20 trên toàn trang — banner lỗi z-50
  // của khung chat khi đó lại vẽ đè lên trên. Component này chỉ mount từ tay
  // cầm sự kiện click phía client nên document luôn tồn tại, không cần chặn SSR.
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.92)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={filename}
    >
      <div className="flex items-center gap-3 px-4 py-3 flex-shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          title="Đóng"
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer flex-shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <ImageIcon className="h-4 w-4 text-white/60 flex-shrink-0" />
        <p className="text-[13px] text-white/90 truncate min-w-0">{filename}</p>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        {/* Chặn nổi bọt: bấm vào chính tấm ảnh thì không đóng, chỉ bấm ra nền mới đóng. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={filename}
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full object-contain rounded-lg"
        />
      </div>
    </div>,
    document.body
  );
}
