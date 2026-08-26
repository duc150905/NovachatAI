"use client";

import { useEffect } from "react";

/**
 * Hai phím tắt của khu vực chat.
 *
 * Chỉ hai, và cả hai đều là thứ ai dùng app chat cũng đã quen từ chỗ khác:
 *
 *   Ctrl/Cmd + K          mở ô tìm kiếm
 *   Ctrl/Cmd + Shift + O  cuộc trò chuyện mới
 *
 * Không thêm phím tắt cho "dừng sinh": phím tự nhiên cho việc đó là Escape, mà
 * Escape đang đóng ngăn kéo, menu và các hộp thoại. Gắn thêm nghĩa thứ tư vào
 * một phím thì có lúc nó làm đúng cái người dùng không muốn.
 */
export interface KeyboardShortcuts {
  onSearch: () => void;
  onNewChat: () => void;
}

/** Đang gõ trong ô nhập thì phần lớn phím tắt phải im lặng. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

export function useKeyboardShortcuts({ onSearch, onNewChat }: KeyboardShortcuts) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // metaKey cho macOS, ctrlKey cho phần còn lại. Kiểm cả hai chứ không đoán
      // theo hệ điều hành: đoán sai thì phím tắt câm trên đúng một nền tảng.
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;

      // So theo event.code chứ không phải event.key: với bố cục bàn phím không
      // phải QWERTY, `key` cho ra chữ cái khác trong khi `code` vẫn là phím ở
      // đúng vị trí đó.
      if (event.code === "KeyK" && !event.shiftKey) {
        // Ctrl+K chạy KỂ CẢ khi đang gõ: đang viết dở một câu hỏi mà muốn tra
        // lại đoạn chat cũ là chuyện bình thường.
        event.preventDefault();
        onSearch();
        return;
      }

      if (event.code === "KeyO" && event.shiftKey) {
        // Cái này thì không: đang gõ mà lỡ bấm là mất luôn thứ đang viết.
        if (isTyping(event.target)) return;
        event.preventDefault();
        onNewChat();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSearch, onNewChat]);
}
