// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import SidebarChatItem, { type ChatSession } from "@/components/chat/sidebar-chat-item";

/**
 * Cấu trúc một hàng đoạn chat trong thanh bên.
 *
 * Nút "..." từng nằm BÊN TRONG thẻ `<a>` của hàng. HTML không cho phép đặt phần
 * tử tương tác bên trong `<a>`: trình đọc màn hình xử lý không nhất quán giữa
 * các công cụ, và thứ tự Tab trở nên khó đoán vì tiêu điểm phải đi qua liên kết
 * cha rồi mới tới nút con.
 *
 * Bài đầu là bài canh bản sửa: hai phần tử phải là ANH EM. Hai bài sau canh thứ
 * KHÔNG được đổi khi tái cấu trúc — chúng xanh cả trước lẫn sau, và có mặt ở
 * đây đúng vì lý do đó: đây là đường điều hướng chính của thanh bên, một bản
 * sửa làm hỏng nó thì tệ hơn nhiều so với lỗi nó đang sửa.
 */

const phien: ChatSession = {
  id: "c1",
  userId: "u",
  title: "Hỏi về thuế thu nhập cá nhân",
  pinned: false,
  createdAt: new Date(Date.UTC(2026, 0, 1)),
};

function dung(props: Partial<React.ComponentProps<typeof SidebarChatItem>> = {}) {
  const onNavigate = vi.fn();
  const onToggleMenu = vi.fn();

  render(
    <SidebarChatItem
      session={phien}
      isActive={false}
      isDeleting={false}
      isEditing={false}
      isMenuOpen={false}
      editValue=""
      onEditValueChange={() => {}}
      onConfirmRename={() => {}}
      onCancelRename={() => {}}
      onToggleMenu={onToggleMenu}
      onStartRename={() => {}}
      onTogglePin={() => {}}
      onDelete={() => {}}
      onNavigate={onNavigate}
      {...props}
    />
  );

  return {
    onNavigate,
    onToggleMenu,
    lienKet: screen.getByRole("link"),
    nutTuyChon: screen.getByRole("button", { name: "Tuỳ chọn cuộc trò chuyện" }),
  };
}

afterEach(() => {
  cleanup();
});

describe("hàng đoạn chat trong thanh bên", () => {
  it("nút tuỳ chọn KHÔNG nằm bên trong thẻ liên kết", () => {
    const { lienKet, nutTuyChon } = dung();

    expect(lienKet.contains(nutTuyChon)).toBe(false);
  });

  it("bấm nút tuỳ chọn mở menu và KHÔNG điều hướng", () => {
    const { nutTuyChon, onToggleMenu, onNavigate } = dung();

    fireEvent.click(nutTuyChon);

    expect(onToggleMenu).toHaveBeenCalledWith("c1");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("bấm vào tên đoạn chat thì điều hướng", () => {
    const { lienKet, onNavigate } = dung();

    fireEvent.click(lienKet);

    expect(onNavigate).toHaveBeenCalled();
  });

  it("liên kết trỏ đúng đoạn chat", () => {
    const { lienKet } = dung();

    expect(lienKet.getAttribute("href")).toBe("/chat/c1");
  });
});
