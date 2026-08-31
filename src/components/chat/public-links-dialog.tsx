"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Loader2, Trash2, X } from "lucide-react";
import {
  deleteAllSharedChats,
  deleteSharedChat,
  getSharedChats,
  type SharedChatSummary,
} from "@/app/chat/share-actions";
import { useIsMounted } from "@/hooks/use-is-mounted";
import ConfirmDialog from "./confirm-dialog";

/**
 * Nơi xem và xoá mọi link công khai đã tạo.
 *
 * Đặt trong popup cài đặt chứ không trong menu của từng đoạn chat, vì mô hình
 * ảnh chụp làm link thành một vật thể RIÊNG: một đoạn chat có thể có nhiều link
 * ở nhiều thời điểm, và link vẫn tồn tại rất lâu sau khi người dùng thôi nghĩ
 * tới nó. Gemini đặt ở đúng chỗ này ("Settings & help → Your public links").
 */
export default function PublicLinksDialog({ onClose }: { onClose: () => void }) {
  const isMounted = useIsMounted();
  // null = đang tải. Mảng rỗng = đã tải xong và không có link nào. Hai trạng
  // thái này hiện ra hai thứ khác hẳn nhau nên không được gộp.
  const [links, setLinks] = useState<SharedChatSummary[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDeleteAllConfirm, setShowDeleteAllConfirm] = useState(false);

  const load = useCallback(() => {
    getSharedChats()
      .then(setLinks)
      .catch(() => setLinks([]));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDelete = async (shareId: string) => {
    setBusyId(shareId);
    await deleteSharedChat(shareId);
    setLinks((prev) => prev?.filter((l) => l.id !== shareId) ?? null);
    setBusyId(null);
  };

  const handleDeleteAll = async () => {
    setShowDeleteAllConfirm(false);
    await deleteAllSharedChats();
    setLinks([]);
  };

  if (!isMounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      <div
        className="relative flex max-h-[70vh] w-full max-w-lg flex-col rounded-2xl border p-5 shadow-2xl animate-scale-in"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-[16px] font-semibold">Link công khai của bạn</h2>
          <button onClick={onClose} className="rounded-lg p-1 cursor-pointer" aria-label="Đóng">
            <X className="h-4 w-4" />
          </button>
        </div>

        {links === null ? (
          <div className="flex items-center gap-2 py-6 text-[14px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải…</span>
          </div>
        ) : links.length === 0 ? (
          <p className="py-6 text-center text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
            Bạn chưa chia sẻ cuộc trò chuyện nào.
          </p>
        ) : (
          <>
            <div className="flex-1 space-y-1 overflow-y-auto">
              {links.map((link) => (
                <div key={link.id} className="flex items-center gap-2 rounded-xl px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px]">{link.title}</p>
                    <p className="text-[12px]" style={{ color: "var(--nc-sb-muted)" }}>
                      {new Date(link.createdAt).toLocaleDateString("vi-VN")}
                    </p>
                  </div>

                  <a
                    href={`/share/${link.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-shrink-0 rounded-lg p-2 cursor-pointer"
                    aria-label="Mở link"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>

                  <button
                    onClick={() => handleDelete(link.id)}
                    disabled={busyId === link.id}
                    className="flex-shrink-0 rounded-lg p-2 cursor-pointer disabled:opacity-50"
                    style={{ color: "#ef4444" }}
                    aria-label="Xoá link"
                  >
                    {busyId === link.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={() => setShowDeleteAllConfirm(true)}
              className="mt-3 w-full rounded-xl border py-2.5 text-[14px] cursor-pointer"
              style={{ borderColor: "var(--nc-popup-border)", color: "#ef4444" }}
            >
              Xoá tất cả link
            </button>
          </>
        )}
      </div>

      {/* Nằm SAU khung nội dung trong cùng portal: hai hộp thoại cùng z-[150]
          nên thứ tự trong DOM là thứ quyết định cái nào nằm trên. */}
      {showDeleteAllConfirm && (
        <ConfirmDialog
          title="Xoá tất cả link công khai"
          message="Mọi link đã chia sẻ sẽ ngừng hoạt động ngay lập tức. Ai đang giữ link cũng không mở được nữa. Không khôi phục lại được."
          confirmLabel="Xoá tất cả"
          onConfirm={handleDeleteAll}
          onClose={() => setShowDeleteAllConfirm(false)}
        />
      )}
    </div>,
    document.body
  );
}
