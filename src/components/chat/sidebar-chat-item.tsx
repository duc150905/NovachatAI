"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Loader2,
  MessageSquare,
  MoreHorizontal,
  PencilLine,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  pinned: boolean;
  createdAt: Date;
}

interface SidebarChatItemProps {
  session: ChatSession;
  isActive: boolean;
  isDeleting: boolean;
  isEditing: boolean;
  isMenuOpen: boolean;
  editValue: string;
  onEditValueChange: (value: string) => void;
  onConfirmRename: (chatId: string) => void;
  onCancelRename: () => void;
  onToggleMenu: (chatId: string | null) => void;
  onStartRename: (session: ChatSession) => void;
  onTogglePin: (session: ChatSession) => void;
  onDelete: (chatId: string) => void;
  /** Bấm vào tên đoạn chat. Ở tầng điện thoại đây là lúc phải đóng ngăn kéo. */
  onNavigate: () => void;
}

const ACCENT = "#8B5CF6";

export default function SidebarChatItem({
  session,
  isActive,
  isDeleting,
  isEditing,
  isMenuOpen,
  editValue,
  onEditValueChange,
  onConfirmRename,
  onCancelRename,
  onToggleMenu,
  onStartRename,
  onTogglePin,
  onDelete,
  onNavigate,
}: SidebarChatItemProps) {
  const titleRef = useRef<HTMLSpanElement>(null);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);

  // Chỉ hiện tooltip khi tên thật sự bị cắt: so chiều rộng nội dung với chiều
  // rộng hiển thị của ô tên. Toạ độ đo bằng getBoundingClientRect + position
  // fixed, vì khung danh sách là overflow-y-auto nên overflow-x cũng thành auto
  // — tooltip đặt bằng absolute sẽ bị cắt ngay mép sidebar, không tràn ra vùng
  // chat được. Toạ độ này chỉ đo một lần lúc hover, nên nếu người dùng cuộn
  // danh sách mà không di chuột thì hàng trôi đi còn tooltip (position: fixed)
  // đứng yên — effect bên dưới tự tắt tooltip khi có sự kiện cuộn để tránh lệch.
  const showTooltipIfTruncated = (e: React.MouseEvent<HTMLElement>) => {
    const span = titleRef.current;
    if (!span || span.scrollWidth <= span.clientWidth) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltipPos({ top: rect.top + rect.height / 2, left: rect.right + 8 });
  };

  // Tắt tooltip khi cuộn: sự kiện scroll không nổi bọt (không bubble), nên
  // phải gắn listener ở pha capture trên window mới bắt được cả cuộn bên
  // trong khung overflow-y-auto của danh sách chat. Đặt trong useEffect, khoá
  // theo việc tooltip có đang hiện hay không, để cleanup lo luôn cả 3 trường
  // hợp: chuột rời hàng, tooltip tự tắt do state khác, và component unmount
  // giữa lúc đang hover (xoá chat, lọc tìm kiếm, sắp xếp lại danh sách).
  useEffect(() => {
    if (!tooltipPos) return;
    const handleScroll = () => setTooltipPos(null);
    window.addEventListener("scroll", handleScroll, { capture: true });
    return () => window.removeEventListener("scroll", handleScroll, { capture: true });
  }, [tooltipPos]);

  // ── Chế độ đổi tên: thay cả hàng bằng ô nhập ──
  if (isEditing) {
    return (
      <div
        className="flex items-center gap-2 rounded-lg px-2 h-9"
        style={{ backgroundColor: "var(--nc-sb-hover)" }}
      >
        <PencilLine
          className="h-4 w-4 flex-shrink-0"
          style={{ color: "var(--nc-sb-muted)" }}
        />
        <input
          autoFocus
          value={editValue}
          onChange={(e) => onEditValueChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onConfirmRename(session.id);
            if (e.key === "Escape") onCancelRename();
          }}
          onBlur={() => onConfirmRename(session.id)}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px]"
          style={{ color: "var(--nc-sb-text)" }}
        />
      </div>
    );
  }

  const LeadingIcon = session.pinned ? Pin : MessageSquare;

  return (
    <div className="relative">
      {/* Liên kết và nút tuỳ chọn là ANH EM, không lồng nhau.
          HTML không cho đặt phần tử tương tác bên trong `<a>`: trình đọc màn
          hình xử lý mỗi công cụ một kiểu, và thứ tự Tab thành khó đoán vì tiêu
          điểm phải đi qua liên kết cha rồi mới tới nút con. Cái bọc ngoài là
          một `<div>` KHÔNG tương tác, chỉ lo phần nhìn của cả hàng: nền hover,
          trạng thái đang mở, và `group` cho nút hiện theo hover.
          `tests/sidebar-chat-item-structure.test.tsx` canh việc này. */}
      <div
        className={`group flex items-center gap-2 rounded-lg pl-2 pr-1 h-9 max-sm:h-11 text-[14px] transition-colors ${
          isDeleting ? "opacity-50 pointer-events-none" : ""
        }`}
        style={{
          // Đồng bộ với màu chữ của vùng nội dung chat (--nc-msg-text), thay vì
          // một tông riêng cho sidebar — để tên đoạn chat và nội dung chat khi mở
          // ra đọc cùng một sắc độ. Việc "đang mở hay không" đã có nền tím mờ +
          // vạch trái đảm nhiệm, không cần đổi màu chữ nữa.
          color: "var(--nc-msg-text)",
          backgroundImage: isActive
            ? "linear-gradient(135deg, rgba(139,92,246,.28), rgba(99,102,241,.18))"
            : "none",
          borderLeft: isActive ? `2px solid ${ACCENT}` : "2px solid transparent",
        }}
        onMouseEnter={(e) => {
          if (!isActive) e.currentTarget.style.backgroundColor = "var(--nc-sb-hover)";
          showTooltipIfTruncated(e);
        }}
        onMouseLeave={(e) => {
          if (!isActive) e.currentTarget.style.backgroundColor = "transparent";
          setTooltipPos(null);
        }}
      >
        <Link
          href={`/chat/${session.id}`}
          // Bắt ở đây chứ không ở pathname trong ChatShell: bấm lại đúng đoạn chat
          // đang mở thì pathname không đổi, nên ngăn kéo sẽ nằm ì đó che màn hình.
          onClick={onNavigate}
          // Chiếm hết phần còn lại của hàng: vùng bấm được phải là cả dải chứ
          // không co lại vừa chữ, nếu không thì khoảng trống sau một cái tên
          // ngắn trở thành chỗ bấm không ăn.
          className="flex flex-1 min-w-0 items-center gap-2 h-full"
          style={{ color: "var(--nc-msg-text)" }}
        >
          <LeadingIcon className="h-4 w-4 flex-shrink-0" style={{ color: "var(--nc-msg-text)" }} />

          {/* Mờ dần thay vì cắt bằng dấu ba chấm: `truncate` của Tailwind kèm sẵn
              text-overflow: ellipsis. Mask theo kênh alpha nên không phụ thuộc màu
              nền, dùng chung được cho cả chế độ sáng và tối. Tên ngắn nằm gọn
              trước vùng mờ nên không bị ảnh hưởng. */}
          <span
            ref={titleRef}
            className="flex-1 min-w-0 whitespace-nowrap overflow-hidden"
            style={{
              maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
              WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
            }}
          >
            {session.title}
          </span>
        </Link>

        <button
          type="button"
          // Không còn cần preventDefault/stopPropagation: nút đã ra khỏi thẻ
          // liên kết nên cú bấm không đi qua nó nữa.
          onClick={() => onToggleMenu(isMenuOpen ? null : session.id)}
          // Giữ nút hiện khi menu đang mở, nếu không nó biến mất ngay lúc chuột
          // rời hàng để đi xuống menu.
          // Trên màn hình cảm ứng KHÔNG có hover, nên `opacity-0
          // group-hover:opacity-100` làm nút này không bao giờ hiện ra — tức là
          // đổi tên, ghim và xoá đoạn chat đều không chạm tới được. Ở tầng
          // ≤639px nó phải hiện sẵn; trên máy tính giữ nguyên nếp ẩn theo hover.
          className={`flex-shrink-0 p-1 rounded transition-opacity cursor-pointer max-sm:h-11 max-sm:w-11 max-sm:flex max-sm:items-center max-sm:justify-center max-sm:opacity-100 ${
            isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
          style={{ color: "var(--nc-sb-muted)" }}
          title="Tuỳ chọn"
          aria-label="Tuỳ chọn cuộc trò chuyện"
        >
          {isDeleting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MoreHorizontal className="h-4 w-4" />
          )}
        </button>
      </div>

      {tooltipPos && (
        <div
          className="fixed z-50 max-w-[280px] -translate-y-1/2 whitespace-normal break-words rounded-lg border px-2.5 py-1.5 text-[13px] pointer-events-none shadow-xl"
          aria-hidden="true"
          style={{
            top: tooltipPos.top,
            left: tooltipPos.left,
            backgroundColor: "var(--nc-popup-bg)",
            borderColor: "var(--nc-popup-border)",
            color: "var(--nc-popup-text)",
          }}
        >
          {session.title}
        </div>
      )}

      {isMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => onToggleMenu(null)}
          />
          <div
            className="absolute right-1 top-9 z-50 w-44 rounded-xl border p-1 shadow-xl animate-scale-in"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            <MenuItem
              icon={session.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
              label={session.pinned ? "Bỏ ghim" : "Ghim"}
              onClick={() => {
                onTogglePin(session);
                onToggleMenu(null);
              }}
            />
            <MenuItem
              icon={<PencilLine className="h-4 w-4" />}
              label="Đổi tên"
              onClick={() => {
                onStartRename(session);
                onToggleMenu(null);
              }}
            />
            <MenuItem
              icon={<Trash2 className="h-4 w-4" />}
              label="Xóa"
              danger
              onClick={() => {
                onToggleMenu(null);
                onDelete(session.id);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-2.5 px-3 py-2 text-[14px] rounded-lg transition cursor-pointer text-left"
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
