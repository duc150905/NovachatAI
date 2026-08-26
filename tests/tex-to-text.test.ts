import { describe, expect, it } from "vitest";
import { texToText } from "@/lib/markdown/tex-to-text";

/**
 * Đây là thứ đứng giữa "bật LaTeX lên" và "bản xuất PDF/Word tệ hơn trước".
 * Không có nó, chỗ đang in "O(n log n)" sẽ thành "$O(n \log n)$" — thêm cả dấu
 * đô la lẫn gạch chéo vào giữa câu.
 */
describe("texToText", () => {
  it("bỏ gạch chéo của các hàm quen thuộc — trường hợp hay gặp nhất", () => {
    expect(texToText("O(n \\log n)")).toBe("O(n log n)");
    expect(texToText("\\ln x")).toBe("ln x");
  });

  it("đổi mũ sang ký tự Unicode", () => {
    expect(texToText("O(n^2)")).toBe("O(n²)");
    expect(texToText("x^{10}")).toBe("x¹⁰");
    expect(texToText("2^n")).toBe("2ⁿ");
  });

  it("đổi chỉ số dưới sang ký tự Unicode", () => {
    expect(texToText("a_1")).toBe("a₁");
    expect(texToText("x_{i}")).toBe("xᵢ");
  });

  it("mũ nhiều ký tự vẫn đổi được khi từng ký tự có bản Unicode", () => {
    expect(texToText("x^{2n}")).toBe("x²ⁿ");
  });

  it("mũ KHÔNG đổi được thì giữ nguyên cú pháp, không bịa", () => {
    // "abc" không có ký tự mũ Unicode. Thà đọc ra "x^(abc)" còn hơn mất thông tin.
    expect(texToText("x^{abc}")).toBe("x^(abc)");
  });

  it("phân số thành dấu gạch chéo, có ngoặc khi cần", () => {
    expect(texToText("\\frac{1}{2}")).toBe("1/2");
    // Thiếu ngoặc thì "a+b/c" mang nghĩa khác hẳn.
    expect(texToText("\\frac{a+b}{c}")).toBe("(a+b)/c");
  });

  it("căn bậc hai", () => {
    expect(texToText("\\sqrt{n}")).toBe("√n");
    expect(texToText("\\sqrt{n+1}")).toBe("√(n+1)");
  });

  it("ký hiệu toán và chữ Hy Lạp", () => {
    expect(texToText("a \\times b")).toBe("a × b");
    expect(texToText("x \\le y")).toBe("x ≤ y");
    // "π r²" chứ không phải "πr²": TeX nuốt dấu cách đứng sau tên lệnh, bản
    // này thì không — cố ý, xem ghi chú cuối tex-to-text.ts.
    expect(texToText("\\pi r^2")).toBe("π r²");
    expect(texToText("n \\to \\infty")).toBe("n → ∞");
  });

  it("giữ nội dung của \\text mà bỏ tên lệnh", () => {
    expect(texToText("\\text{số phần tử}")).toBe("số phần tử");
  });

  it("lệnh lạ thì giữ tên, không nuốt mất chữ", () => {
    const out = texToText("\\weirdcommand x");
    expect(out).toContain("weirdcommand");
    expect(out).toContain("x");
  });

  it("gộp khoảng trắng thừa, vì TeX vốn bỏ qua chúng", () => {
    expect(texToText("O(n   \\log    n)")).toBe("O(n log n)");
  });

  it("ngoặc nhọn không đóng thì vẫn trả về chữ, không mất phần đuôi", () => {
    expect(texToText("\\sqrt{n")).toContain("n");
  });

  it("chuỗi rỗng ra chuỗi rỗng, không nổ", () => {
    expect(texToText("")).toBe("");
  });
});
