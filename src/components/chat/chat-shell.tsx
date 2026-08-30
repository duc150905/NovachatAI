"use client";

import { useCallback, useEffect, useState } from "react";
import { Menu } from "lucide-react";
import ChatSidebar from "./chat-sidebar";
import type { ChatSession } from "./sidebar-chat-item";

interface ChatShellProps {
  initialSessions: ChatSession[];
  /** Còn đoạn chat cũ hơn trang đầu hay không. */
  initialHasMore: boolean;
  /** Chỉ để quyết định có hiện lối vào trang Phản hồi hay không. */
  isOwner: boolean;
  /** Số lần lỗi chủ app chưa xem. Luôn 0 với người khác. */
  unseenErrors: number;
}

/**
 * Giữ trạng thái đóng/mở của ngăn kéo ở tầng ≤639px.
 *
 * Phải là một component riêng vì `chat/layout.tsx` là server component nên
 * không giữ state được, còn nút mở ngăn kéo thì bắt buộc phải nằm NGOÀI thanh
 * bên: nút đóng/mở sẵn có nằm bên trong thanh bên, nên khi thanh bên trượt ra
 * ngoài màn hình thì nút mở nó cũng biến mất theo và người dùng bị kẹt.
 */
export default function ChatShell({
  initialSessions,
  initialHasMore,
  isOwner,
  unseenErrors,
}: ChatShellProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);
  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  // Escape đóng ngăn kéo, giống ChatMenu và các hộp thoại khác trong dự án.
  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen]);

  return (
    <>
      <ChatSidebar
        initialSessions={initialSessions}
        initialHasMore={initialHasMore}
        isOwner={isOwner}
        unseenErrors={unseenErrors}
        isDrawerOpen={isDrawerOpen}
        onCloseDrawer={closeDrawer}
        onOpenDrawer={openDrawer}
      />

      {/* Nền mờ: z-40 nằm trên ChatMenu (z-30) nên nút "⋮" không đè lên ngăn
          kéo đang mở, nhưng vẫn dưới lightbox (z-100) và hộp thoại (z-150). */}
      {isDrawerOpen && (
        <div
          className="sm:hidden fixed inset-0 z-40 bg-black/50 animate-fade-in"
          onClick={closeDrawer}
          aria-hidden="true"
        />
      )}

      {/* `fixed` chứ không `absolute` trong <main>: ở tầng này thanh bên đã ra
          khỏi bố cục nên <main> chiếm trọn khung nhìn — hai cách cho ra đúng
          cùng một vị trí, mà `fixed` thì không phải chuyển <main> thành client
          component. 44px là mức tối thiểu bấm không trượt trên cảm ứng. */}
      <button
        type="button"
        onClick={() => setIsDrawerOpen(true)}
        className="sm:hidden fixed top-3 left-3 z-30 h-11 w-11 flex items-center justify-center rounded-full border transition-colors cursor-pointer"
        style={{ borderColor: "var(--nc-divider)", color: "var(--nc-msg-text)" }}
        title="Danh sách cuộc trò chuyện"
        aria-label="Mở danh sách cuộc trò chuyện"
      >
        {/* Ba gạch ngang, KHÔNG phải PanelLeft như nút bên trong thanh bên.
            Hai nút hai nghĩa khác nhau: PanelLeft là ẩn dụ của máy tính ("thu
            cột này lại"), còn ☰ là thứ ai cầm điện thoại cũng đọc ra ngay là
            "mở danh sách" — cùng chỗ, cùng hình dáng với Gemini, ChatGPT và mọi
            app chat khác trên điện thoại. */}
        <Menu className="h-[18px] w-[18px]" />
      </button>
    </>
  );
}
