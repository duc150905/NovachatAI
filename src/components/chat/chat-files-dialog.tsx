"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { FileText, FileType, Loader2, X } from "lucide-react";
import type { MessageAttachment } from "@/db/schema";
import { getChatAttachments } from "@/app/chat/actions";
import { useIsMounted } from "@/hooks/use-is-mounted";
import ImageLightbox from "./image-lightbox";

/**
 * Danh sách tệp đính kèm của một cuộc trò chuyện, mở từ menu ở header.
 *
 * Đọc qua `getChatAttachments` (đọc lại từ DB) thay vì nhận props từ
 * ChatClient: menu mở dialog này nằm ở header, ngoài phạm vi state của khung
 * chat nên không với tới được state tin nhắn hiện có trên client.
 *
 * Ảnh dùng `next/image` thay vì thẻ `<img>` trần: `src` là data URL, và
 * get-img-props của Next tự set `unoptimized` cho mọi `src` bắt đầu bằng
 * "data:" — không cần thêm cấu hình gì, mà vẫn tránh được cảnh báo
 * @next/next/no-img-element.
 */

interface ChatFilesDialogProps {
  chatId: string;
  onClose: () => void;
}

export default function ChatFilesDialog({ chatId, onClose }: ChatFilesDialogProps) {
  const mounted = useIsMounted();
  const [attachments, setAttachments] = useState<MessageAttachment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<{ url: string; filename?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;

    getChatAttachments(chatId)
      .then((result) => {
        if (!cancelled) setAttachments(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Không thể tải danh sách tệp.");
      });

    return () => {
      cancelled = true;
    };
  }, [chatId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!mounted) return null;

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-fade-in"
          style={{ backgroundColor: "rgba(0,0,0,.55)" }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Tệp trong cuộc trò chuyện"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] max-h-[70vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            <div className="flex items-start justify-between gap-3 flex-shrink-0">
              <h2 className="text-[16px] font-semibold">Tệp trong cuộc trò chuyện</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 overflow-y-auto -mx-1 px-1">
              {error ? (
                <p className="text-[13px] opacity-70 py-6 text-center">{error}</p>
              ) : attachments === null ? (
                <div className="flex items-center justify-center gap-2 text-[13px] opacity-70 py-6">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang tải...</span>
                </div>
              ) : attachments.length === 0 ? (
                <p className="text-[13px] opacity-70 py-6 text-center">
                  Cuộc trò chuyện này chưa có tệp nào.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att, i) =>
                    att.mediaType.startsWith("image/") ? (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setZoomed({ url: att.url, filename: att.filename })}
                        title="Xem ảnh"
                        aria-label={`Xem ${att.filename || "ảnh đính kèm"}`}
                        className="flex-shrink-0 cursor-pointer rounded-xl overflow-hidden"
                      >
                        <Image
                          src={att.url}
                          alt={att.filename || "Ảnh đính kèm"}
                          width={80}
                          height={80}
                          className="h-20 w-20 object-cover block"
                        />
                      </button>
                    ) : (
                      <a
                        key={i}
                        href={att.url}
                        download={att.filename || "tep-dinh-kem"}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 border no-underline flex-shrink-0 hover:bg-nc-popup-hover transition"
                        style={{ borderColor: "var(--nc-popup-border)" }}
                      >
                        {att.mediaType === "application/pdf" ? (
                          <FileType className="h-4 w-4 flex-shrink-0" style={{ color: "#ef4444" }} />
                        ) : (
                          <FileText className="h-4 w-4 flex-shrink-0" style={{ color: "#3b82f6" }} />
                        )}
                        <span className="text-[13px] truncate max-w-[160px]">
                          {att.filename || "Tệp đính kèm"}
                        </span>
                      </a>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {zoomed && (
        <ImageLightbox url={zoomed.url} filename={zoomed.filename} onClose={() => setZoomed(null)} />
      )}
    </>
  );
}
