// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ChatMessage from "@/components/chat/chat-message";
import { ToastProvider } from "@/components/ui/toast";

/**
 * Hàng nguồn dưới câu trả lời.
 *
 * Đây là phần jsdom vừa cài trả công: nó kiểm được thứ mà không hàm thuần nào
 * kiểm nổi — có thật sự có một cái link bấm được hiện ra trên màn hình không.
 */
afterEach(() => {
  cleanup();
});

function dung(sources?: { url: string; title: string }[]) {
  return render(
    <ToastProvider>
      <ChatMessage
        message={{
          id: "m1",
          role: "assistant",
          content: "Giá vàng hôm nay là 145 triệu.",
          sources,
        }}
      />
    </ToastProvider>
  );
}

describe("hàng nguồn dưới câu trả lời", () => {
  it("hiện một link cho mỗi nguồn, nhãn là tên miền", () => {
    dung([
      { url: "https://g/x", title: "giavang.org" },
      { url: "https://g/y", title: "pnj.com.vn" },
    ]);

    expect(screen.getByRole("link", { name: "giavang.org" }).getAttribute("href")).toBe(
      "https://g/x"
    );
    expect(screen.getByRole("link", { name: "pnj.com.vn" })).toBeTruthy();
  });

  it("hiện HẾT nguồn, không cắt bớt", () => {
    // Google trả về ít nguồn (đo thực tế: 3 cho một câu hỏi giá vàng), và cắt
    // bớt là bỏ đi đúng thứ người ta cần để kiểm chứng.
    dung(
      Array.from({ length: 7 }, (_, i) => ({ url: `https://g/${i}`, title: `nguon-${i}.vn` }))
    );

    expect(screen.getAllByRole("link")).toHaveLength(7);
  });

  it("KHÔNG dựng gì khi không có nguồn", () => {
    dung();

    expect(screen.queryByText("Nguồn")).toBeNull();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("mở link ở tab mới và chặn tab-nabbing", () => {
    dung([{ url: "https://g/x", title: "giavang.org" }]);

    const link = screen.getByRole("link", { name: "giavang.org" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
});
