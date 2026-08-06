"use client";

import { useEffect, useMemo } from "react";
import { FileText, FileType, X } from "lucide-react";
import { isImageType } from "@/lib/attachments";

/**
 * Xem trước các tệp đang chờ gửi, hiện ngay trong ô nhập liệu.
 * Ảnh hiện thu nhỏ, tài liệu hiện thẻ có icon và tên tệp.
 */

interface AttachmentPreviewProps {
  files: File[];
  onRemove: (index: number) => void;
}

export default function AttachmentPreview({ files, onRemove }: AttachmentPreviewProps) {
  // Tạo URL tạm để hiện ảnh thu nhỏ mà không phải đọc toàn bộ tệp thành base64 —
  // rẻ hơn nhiều với ảnh vài MB.
  //
  // Dùng useMemo chứ không phải state + effect: đặt setState thẳng trong effect
  // gây thêm một vòng render mỗi lần đổi danh sách tệp (và vi phạm luật
  // react-hooks/set-state-in-effect). Việc thu hồi URL vẫn nằm ở effect cleanup,
  // nếu không mỗi lần chọn ảnh lại rò rỉ thêm một URL sống tới lúc tải lại trang.
  const previews = useMemo(
    () => files.map((f) => (isImageType(f.type) ? URL.createObjectURL(f) : null)),
    [files]
  );

  useEffect(() => {
    return () => {
      previews.forEach((url) => url && URL.revokeObjectURL(url));
    };
  }, [previews]);

  if (files.length === 0) return null;

  return (
    <div className="max-w-3xl mx-auto px-2 pb-2 flex flex-wrap gap-2">
      {files.map((file, i) => {
        const preview = previews[i];
        const isPdf = file.type === "application/pdf";

        return (
          <div
            key={`${file.name}-${file.size}-${i}`}
            className="relative group rounded-xl overflow-hidden border"
            style={{
              borderColor: "var(--nc-input-border)",
              backgroundColor: "var(--nc-sidebar-hover)",
            }}
          >
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview}
                alt={file.name}
                className="h-16 w-16 object-cover block"
              />
            ) : (
              <div className="h-16 w-[150px] px-2.5 flex items-center gap-2">
                {isPdf ? (
                  <FileType className="h-5 w-5 flex-shrink-0" style={{ color: "#ef4444" }} />
                ) : (
                  <FileText className="h-5 w-5 flex-shrink-0" style={{ color: "#3b82f6" }} />
                )}
                <div className="min-w-0">
                  <p
                    className="text-[11px] truncate leading-tight"
                    style={{ color: "var(--nc-msg-text)" }}
                  >
                    {file.name}
                  </p>
                  <p className="text-[10px]" style={{ color: "var(--nc-sidebar-muted)" }}>
                    {formatBytes(file.size)}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => onRemove(i)}
              aria-label={`Bỏ ${file.name}`}
              title="Bỏ tệp này"
              className="absolute top-1 right-1 h-5 w-5 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
              style={{ backgroundColor: "rgba(0,0,0,.65)", color: "#fff" }}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
