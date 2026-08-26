import { describe, expect, it } from "vitest";
import { snippetAround } from "@/lib/search-snippet";

describe("snippetAround", () => {
  it("lấy chữ ở CẢ HAI phía chỗ khớp, không phải chỉ đầu tin nhắn", () => {
    const content = "a".repeat(200) + "quicksort" + "b".repeat(200);
    const snippet = snippetAround(content, "quicksort");
    expect(snippet).toContain("quicksort");
    expect(snippet.startsWith("…")).toBe(true);
    expect(snippet.endsWith("…")).toBe(true);
  });

  it("không thêm dấu … khi không cắt mất gì", () => {
    expect(snippetAround("Quicksort là gì", "Quicksort")).toBe("Quicksort là gì");
  });

  it("tìm không phân biệt hoa thường, giống ILIKE của Postgres", () => {
    expect(snippetAround("Thuật toán QUICKSORT rất nhanh", "quicksort")).toContain("QUICKSORT");
  });

  it("gộp xuống dòng thành khoảng trắng để kết quả nằm gọn một dòng", () => {
    const snippet = snippetAround("dòng một\n\n  dòng hai\ttab", "dòng hai");
    expect(snippet).not.toMatch(/[\n\t]/);
    expect(snippet).toContain("dòng một dòng hai tab");
  });

  it("không tìm thấy thì vẫn trả về phần đầu, không trả chuỗi rỗng", () => {
    const snippet = snippetAround("nội dung nào đó", "không có trong này");
    expect(snippet).toBe("nội dung nào đó");
  });

  it("giữ nguyên dấu tiếng Việt trong đoạn trích", () => {
    expect(snippetAround("cách sắp xếp mảng", "sắp xếp")).toContain("sắp xếp");
  });
});
