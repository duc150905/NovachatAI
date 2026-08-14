"use client";

import { useState, useTransition, useCallback, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { deleteChatSession, renameChatSession, togglePinChatSession } from "@/app/chat/actions";
import type { ChatSession } from "./sidebar-chat-item";
import ChatFilesDialog from "./chat-files-dialog";
import { MoreVertical, Pin, PinOff, PencilLine, Paperclip, Trash2 } from "lucide-react";

interface ChatHeaderProps {
  sessions: ChatSession[];
}

/**
 * Thanh tiêu đề phía trên khung chat, cho phép ghim / đổi tên / xoá / xem tệp
 * ngay tại đây thay vì bắt người dùng phải tìm đúng hàng trong sidebar.
 *
 * Gọi thẳng các server action mà sidebar đã dùng (không bọc thêm một action
 * khác làm cùng việc), để hai lối vào không thể lệch nhau về hành vi.
 */
export default function ChatHeader({ sessions }: ChatHeaderProps) {
  const params = useParams();
  const router = useRouter();
  const chatId = params.chatId as string;

  const session = sessions.find((s) => s.id === chatId);

  const [isPending, startTransition] = useTransition();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState("");
  const [showFilesDialog, setShowFilesDialog] = useState(false);

  const handleTogglePin = useCallback(() => {
    if (!session) return;
    setIsMenuOpen(false);
    startTransition(async () => {
      await togglePinChatSession(session.id, !session.pinned);
      router.refresh();
    });
  }, [session, router]);

  const handleStartRename = useCallback(() => {
    if (!session) return;
    setEditValue(session.title);
    setIsEditing(true);
    setIsMenuOpen(false);
  }, [session]);

  const handleConfirmRename = useCallback(() => {
    if (!session) return;
    const title = editValue.trim();
    setIsEditing(false);
    if (!title || title === session.title) return;
    startTransition(async () => {
      await renameChatSession(session.id, title);
      router.refresh();
    });
  }, [session, editValue, router]);

  const handleDelete = useCallback(() => {
    if (!session) return;
    setIsMenuOpen(false);
    // Giữ đúng nguyên văn xác nhận của sidebar để hai lối xoá đọc giống nhau.
    if (!confirm("Xóa cuộc trò chuyện này?")) return;
    startTransition(async () => {
      await deleteChatSession(session.id);
      router.push("/chat");
    });
  }, [session, router]);

  // Escape đóng menu "⋮" giống như popup tệp đính kèm bên dưới đóng bằng Escape.
  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMenuOpen]);

  // Chưa xác định được đoạn chat (route /chat, hoặc id lạ) thì không có gì để
  // hiển thị — đây là điều giữ cho màn hình chào mừng không bị dính header.
  if (!session) return null;

  return (
    <div
      className="flex items-center justify-between gap-3 px-4 h-12 flex-shrink-0 border-b"
      style={{ borderColor: "var(--nc-divider)", backgroundColor: "transparent" }}
    >
      {isEditing ? (
        <input
          autoFocus
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleConfirmRename();
            if (e.key === "Escape") setIsEditing(false);
          }}
          onBlur={handleConfirmRename}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] font-medium"
          style={{ color: "var(--nc-msg-text)" }}
        />
      ) : (
        <span
          className="flex-1 min-w-0 truncate text-[14px] font-medium"
          style={{ color: "var(--nc-msg-text)" }}
        >
          {session.title}
        </span>
      )}

      <div className="relative flex-shrink-0">
        <button
          type="button"
          onClick={() => setIsMenuOpen((prev) => !prev)}
          disabled={isPending}
          className="p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          style={{ color: "var(--nc-msg-text)" }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          title="Tuỳ chọn"
          aria-label="Tuỳ chọn cuộc trò chuyện"
        >
          <MoreVertical className="h-[18px] w-[18px]" />
        </button>

        {isMenuOpen && (
          <>
            <div
              className="fixed inset-0 z-40 cursor-default"
              onClick={() => setIsMenuOpen(false)}
            />
            <div
              className="absolute right-0 top-9 z-50 w-56 rounded-xl border p-1 shadow-xl animate-scale-in"
              style={{
                backgroundColor: "var(--nc-popup-bg)",
                borderColor: "var(--nc-popup-border)",
                color: "var(--nc-popup-text)",
              }}
            >
              <MenuItem
                icon={session.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                label={session.pinned ? "Bỏ ghim" : "Ghim"}
                disabled={isPending}
                onClick={handleTogglePin}
              />
              <MenuItem
                icon={<PencilLine className="h-4 w-4" />}
                label="Đổi tên"
                disabled={isPending}
                onClick={handleStartRename}
              />
              <MenuItem
                icon={<Paperclip className="h-4 w-4" />}
                label="Tệp trong cuộc trò chuyện này"
                disabled={isPending}
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowFilesDialog(true);
                }}
              />
              <MenuItem
                icon={<Trash2 className="h-4 w-4" />}
                label="Xoá"
                danger
                disabled={isPending}
                onClick={handleDelete}
              />
            </div>
          </>
        )}
      </div>

      {showFilesDialog && (
        <ChatFilesDialog chatId={session.id} onClose={() => setShowFilesDialog(false)} />
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center gap-2.5 px-3 py-2 text-[14px] rounded-lg transition cursor-pointer text-left disabled:opacity-50 disabled:cursor-not-allowed"
      style={{ color: danger ? "#ef4444" : "var(--nc-popup-text)" }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = danger
          ? "rgba(239,68,68,.1)"
          : "var(--nc-popup-hover)";
      }}
      onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
