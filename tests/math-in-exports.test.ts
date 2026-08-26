import { describe, expect, it } from "vitest";
import { createElement } from "react";
import JSZip from "jszip";
import { renderToBuffer } from "@react-pdf/renderer";
import { buildChatDocx } from "@/lib/docx/chat-document";
import { ChatDocument } from "@/lib/pdf/chat-document";
import { registerPdfFonts } from "@/lib/pdf/fonts";

/**
 * Bật LaTeX lên chỉ an toàn nếu CẢ BA đầu ra xử lý được công thức. Màn hình có
 * KaTeX; hai file này thì không vẽ được toán, nên chúng đổi sang chữ.
 *
 * Không có chuỗi đó thì bật LaTeX làm bản xuất TỆ HƠN trước: chỗ đang in
 * "O(n log n)" sẽ thành "$O(n \log n)$". Đó đúng là lý do system prompt từng
 * phải cấm LaTeX, nên đây là bài test giữ cho lệnh cấm không cần quay lại.
 */
const MARKDOWN = [
  "Thuật toán chạy với độ phức tạp $O(n \\log n)$ trong trường hợp trung bình.",
  "",
  "$$A = \\pi r^2$$",
].join("\n");

const MESSAGES = [
  { id: "1", role: "assistant" as const, content: MARKDOWN, attachments: null },
];

describe("công thức toán trong bản xuất Word", () => {
  it("đổi thành chữ đọc được, không còn dấu đô la hay gạch chéo", async () => {
    const buffer = await buildChatDocx({
      title: "Kiểm công thức",
      createdAt: new Date("2026-08-26T00:00:00Z"),
      messages: MESSAGES,
      truncated: false,
    });

    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("word/document.xml")!.async("string");
    // Lấy riêng phần chữ, tránh khớp nhầm vào thuộc tính XML.
    const text = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

    expect(text).toContain("O(n log n)");
    expect(text).toContain("A = π r²");
    // Đây là phần quan trọng nhất: cú pháp LaTeX KHÔNG được lọt ra tài liệu.
    expect(text).not.toContain("$");
    expect(text).not.toContain("\\log");
    expect(text).not.toContain("\\pi");
  });
});

describe("công thức toán trong bản xuất PDF", () => {
  it("dựng được tài liệu thay vì bỏ qua node công thức", async () => {
    registerPdfFonts();
    const buffer = await renderToBuffer(
      createElement(ChatDocument, {
        title: "Kiểm công thức",
        createdAt: new Date("2026-08-26T00:00:00Z"),
        messages: MESSAGES,
        truncated: false,
      }) as never
    );
    expect(buffer.length).toBeGreaterThan(1000);
  }, 30_000);
});
