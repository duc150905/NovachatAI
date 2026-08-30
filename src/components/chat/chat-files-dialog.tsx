"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, FileType, ImageIcon, Loader2, X, type LucideIcon } from "lucide-react";
import type { MessageAttachment } from "@/db/schema";
import { getChatAttachments } from "@/app/chat/actions";
import { isImageType } from "@/lib/attachments";
import { attachmentSource } from "@/lib/attachment-source";
import { useIsMounted } from "@/hooks/use-is-mounted";
import ImageLightbox from "./image-lightbox";

/**
 * Danh sách tệp đính kèm của một cuộc trò chuyện, mở từ menu ở header.
 *
 * Đọc qua `getChatAttachments` (đọc lại từ DB) thay vì nhận props từ
 * ChatClient: menu mở dialog này nằm ở header, ngoài phạm vi state của khung
 * chat nên không với tới được state tin nhắn hiện có trên client.
 *
 * Chia hai mục theo đúng mẫu: "Đã tạo" (nội dung do trợ lý tạo ra) và "Đã
 * thêm" (tệp người dùng tải lên, tức `attachments`). NovaChat hiện chưa có
 * tính năng nào tạo ra nội dung — mục "Đã tạo" CỐ TÌNH luôn ở trạng thái
 * rỗng, không phải lỗi hiển thị. Khi nào có tính năng đó thì mới nối dữ liệu
 * vào đây.
 */

interface ChatFilesDialogProps {
  chatId: string;
  onClose: () => void;
}

type FileKind = "image" | "pdf" | "doc";

// Màu icon theo loại tệp — dùng lại đúng hai màu đã có ở attachment-preview.tsx
// và chat-message.tsx (PDF đỏ, tài liệu khác xanh dương) để ba nơi hiện tệp
// đính kèm trong app trông đồng bộ. Ảnh có tông riêng (xanh lá) vì nó không
// phải PDF cũng không phải "tài liệu" theo nghĩa hai màu kia đang biểu thị.
// Nền ô icon dùng bản trong suốt (alpha thấp) của cùng màu đó thay vì một biến
// --nc-* riêng, để tự ăn khớp với cả theme sáng lẫn tối mà không cần khai báo
// thêm cặp biến sáng/tối cho từng loại tệp.
const KIND_STYLES: Record<FileKind, { icon: LucideIcon; color: string; bg: string }> = {
  image: { icon: ImageIcon, color: "#10b981", bg: "rgba(16, 185, 129, 0.15)" },
  pdf: { icon: FileType, color: "#ef4444", bg: "rgba(239, 68, 68, 0.15)" },
  doc: { icon: FileText, color: "#3b82f6", bg: "rgba(59, 130, 246, 0.15)" },
};

function getFileKind(mediaType: string): FileKind {
  if (isImageType(mediaType)) return "image";
  if (mediaType === "application/pdf") return "pdf";
  return "doc";
}

/**
 * Nhãn loại tệp hiện dưới tên (VD: "JPG", "PDF", "TXT").
 *
 * Ưu tiên đuôi tệp trong tên file vì đó là thứ người dùng quen nhìn. Nếu tên
 * tệp không có đuôi (hoặc không có tên), lùi về phần subtype của mediaType
 * (VD: "image/png" → "PNG"). `mediaType` ở đây chỉ được gõ kiểu `string`
 * (không phải union hẹp), nên trường hợp cả hai đều thiếu — mediaType rỗng
 * hoặc không có dấu "/" — vẫn có thể xảy ra trên lý thuyết; khi đó hiện chữ
 * "TỆP" thay vì để trống hoặc vỡ giao diện.
 */
function getTypeLabel(att: MessageAttachment): string {
  const filename = att.filename ?? "";
  const dotIndex = filename.lastIndexOf(".");
  if (dotIndex > 0 && dotIndex < filename.length - 1) {
    return filename.slice(dotIndex + 1).toUpperCase();
  }
  const subtype = att.mediaType.split("/")[1];
  return subtype ? subtype.toUpperCase() : "TỆP";
}

function AttachmentIconTile({ kind }: { kind: FileKind }) {
  const { icon: Icon, color, bg } = KIND_STYLES[kind];
  return (
    <div
      className="h-10 w-10 flex items-center justify-center rounded-lg flex-shrink-0"
      style={{ backgroundColor: bg }}
    >
      <Icon className="h-5 w-5" style={{ color }} />
    </div>
  );
}

function AttachmentRowText({ filename, typeLabel }: { filename: string; typeLabel: string }) {
  return (
    <div className="min-w-0 flex-1 text-left">
      <p className="text-[13px] truncate" style={{ color: "var(--nc-popup-text)" }}>
        {filename}
      </p>
      <p className="text-[11px] mt-0.5" style={{ color: "var(--nc-sidebar-muted)" }}>
        {typeLabel}
      </p>
    </div>
  );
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
            className="w-full max-w-[440px] max-h-[75vh] flex flex-col rounded-2xl border p-5 shadow-2xl"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            <div className="flex items-start justify-between gap-3 flex-shrink-0">
              <h2 className="text-[20px] font-semibold">Tệp</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng"
                className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* flex-1 min-h-0 để vùng này (chứ không phải cả panel) là chỗ cuộn
                khi danh sách dài — panel giữ nguyên max-h-[75vh], không phồng
                to hơn viewport. */}
            <div className="mt-4 flex-1 min-h-0 overflow-y-auto -mx-1 px-1">
              <section>
                <h3 className="text-[12px] font-medium uppercase tracking-wide opacity-60 px-1 mb-2">
                  Đã tạo
                </h3>
                {/* Mục này CỐ TÌNH luôn rỗng: NovaChat chưa có tính năng nào để
                    trợ lý tạo ra nội dung (ảnh, tài liệu, ...) cho người dùng.
                    Không phải lỗi — chỗ này chỉ chờ sẵn tính năng đó. */}
                <p className="text-[13px] opacity-60 text-center py-6">
                  Bạn chưa tạo ra bất cứ nội dung nào
                </p>
              </section>

              <section className="mt-5">
                <h3 className="text-[12px] font-medium uppercase tracking-wide opacity-60 px-1 mb-2">
                  Đã thêm
                </h3>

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
                  <div className="flex flex-col gap-1">
                    {attachments.map((att, i) => {
                      const kind = getFileKind(att.mediaType);
                      const typeLabel = getTypeLabel(att);
                      const filename = att.filename || "Tệp đính kèm";
                      // Dạng Storage chưa có URL dùng được ở client (cần signed
                      // URL từ server, bước 4). Vẫn LIỆT KÊ nó ra — giấu tệp đi
                      // thì người dùng tưởng mình mất tệp — chỉ là chưa bấm
                      // được. Hôm nay chưa hàng nào rơi vào nhánh này.
                      const source = attachmentSource(att);
                      if (source?.kind !== "data") {
                        return (
                          <div
                            key={i}
                            className="w-full flex items-center gap-3 rounded-xl px-2 py-2 opacity-60"
                          >
                            <AttachmentIconTile kind={kind} />
                            <AttachmentRowText filename={filename} typeLabel={typeLabel} />
                          </div>
                        );
                      }

                      return kind === "image" ? (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setZoomed({ url: source.url, filename: att.filename })}
                          title="Xem ảnh"
                          aria-label={`Xem ${filename}`}
                          className="w-full flex items-center gap-3 rounded-xl px-2 py-2 cursor-pointer hover:bg-nc-popup-hover transition"
                        >
                          <AttachmentIconTile kind={kind} />
                          <AttachmentRowText filename={filename} typeLabel={typeLabel} />
                        </button>
                      ) : (
                        <a
                          key={i}
                          href={source.url}
                          download={filename}
                          className="w-full flex items-center gap-3 rounded-xl px-2 py-2 no-underline hover:bg-nc-popup-hover transition"
                        >
                          <AttachmentIconTile kind={kind} />
                          <AttachmentRowText filename={filename} typeLabel={typeLabel} />
                        </a>
                      );
                    })}
                  </div>
                )}
              </section>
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
