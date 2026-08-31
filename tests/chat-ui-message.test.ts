import { describe, expect, it } from "vitest";
import { toUIMessage } from "@/lib/chat-ui-message";

/**
 * Không có bước dựng lại này thì mở lại một đoạn chat cũ là nguồn biến mất, và
 * câu trả lời còn lại trông y hệt như model tự bịa ra số liệu — đúng lúc người
 * đọc muốn kiểm chứng nhất.
 */
const tinCoBan = {
  id: "m1",
  chatId: "c1",
  role: "assistant" as const,
  content: "Giá vàng hôm nay là 145 triệu.",
  createdAt: new Date("2026-08-31T10:00:00Z"),
};

describe("toUIMessage dựng lại nguồn", () => {
  it("tạo một part source-url cho mỗi nguồn đã lưu", () => {
    const ui = toUIMessage({
      ...tinCoBan,
      sources: [
        { url: "https://g/x", title: "giavang.org" },
        { url: "https://g/y", title: "pnj.com.vn" },
      ],
    });

    const nguon = ui.parts.filter((p) => p.type === "source-url");
    expect(nguon).toHaveLength(2);
    expect(nguon[0]).toMatchObject({ url: "https://g/x", title: "giavang.org" });
  });

  it("không tạo part nào khi sources là null", () => {
    const ui = toUIMessage({ ...tinCoBan, sources: null });

    expect(ui.parts.some((p) => p.type === "source-url")).toBe(false);
  });

  it("giữ nguyên phần chữ ở đầu", () => {
    const ui = toUIMessage({ ...tinCoBan, sources: [{ url: "https://g/x", title: "g" }] });

    expect(ui.parts[0]).toMatchObject({
      type: "text",
      text: "Giá vàng hôm nay là 145 triệu.",
    });
  });
});
