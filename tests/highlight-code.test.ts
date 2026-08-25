import { describe, it, expect } from "vitest";
import { tokenizeCode, type CodeToken } from "@/lib/markdown/highlight-code";

/** Nối các mảnh lại — dùng để kiểm bất biến "không mất ký tự nào". */
const rejoin = (tokens: CodeToken[]) => tokens.map((t) => t.text).join("");

/** Loại của mảnh chứa đoạn chữ này. */
const kindOf = (tokens: CodeToken[], text: string) =>
  tokens.find((t) => t.text === text)?.kind;

describe("tokenizeCode — bất biến không mất ký tự", () => {
  /**
   * ĐÂY LÀ TEST QUAN TRỌNG NHẤT CỦA FILE.
   *
   * Lỗi đã gặp trên máy thật không phải "tô sai màu" mà là "có mảnh không được
   * tô màu nào cả": bản cũ chỉ bọc span quanh phần regex khớp, phần còn lại rơi
   * ra ngoài dưới dạng văn bản trần và lấy màu mặc định — chữ tiếng Việt có dấu
   * hiện trắng giữa dòng code có màu. Bất biến này chặn hẳn lớp lỗi đó: mọi ký
   * tự đều thuộc về đúng một mảnh, nên chỗ gọi có thể bọc span cho tất cả.
   */
  const samples = [
    "",
    "   ",
    "const a = 1;",
    "<li>Trang chủ</li>",
    "const tênBiến = 1;",
    "// Bình luận tiếng Việt có dấu\nconst x = 2;",
    '<a href="#home">Ưu điểm</a>',
    "print('Xin chào, thế giới')",
    "SELECT * FROM `bảng`;",
    "emoji 🎉 và ký hiệu ∑ ≠ ∞",
    "日本語のテキスト",
    "a\tb\r\nc",
    "0900 123 456",
    "contact@luxedecor.vn",
  ];

  for (const sample of samples) {
    it(`không mất ký tự nào: ${JSON.stringify(sample.slice(0, 34))}`, () => {
      expect(rejoin(tokenizeCode(sample))).toBe(sample);
    });
  }
});

describe("tokenizeCode — chữ tiếng Việt", () => {
  // Ca đã hỏng trên máy thật, thấy trong ảnh chụp màn hình của chủ dự án.
  it("giữ nguyên một từ có dấu thành MỘT mảnh, không băm nhỏ", () => {
    const tokens = tokenizeCode("<li>Trang chủ</li>");
    expect(kindOf(tokens, "chủ")).toBe("variable");
    // Bản cũ cắt thành "ch" + "ủ"; nếu tái diễn thì "ch" sẽ xuất hiện thành mảnh riêng.
    expect(tokens.some((t) => t.text === "ch")).toBe(false);
  });

  it("tên biến có dấu là một mảnh, không phải năm mảnh", () => {
    const tokens = tokenizeCode("const tênBiến = 1;");
    expect(kindOf(tokens, "tênBiến")).toBe("variable");
    expect(kindOf(tokens, "const")).toBe("keyword");
  });

  it("không còn mảnh nào chứa chữ mà lại mang loại plain", () => {
    const tokens = tokenizeCode("<h4>Dịch Vụ</h4>");
    const chữMàKhôngTôMàu = tokens.filter(
      (t) => t.kind === "plain" && /\p{L}/u.test(t.text)
    );
    expect(chữMàKhôngTôMàu).toEqual([]);
  });

  it("bình luận tiếng Việt vẫn là một bình luận trọn vẹn", () => {
    const tokens = tokenizeCode("// Bình luận tiếng Việt");
    expect(tokens).toHaveLength(1);
    expect(tokens[0].kind).toBe("comment");
  });

  it("chuỗi chứa tiếng Việt vẫn là một chuỗi trọn vẹn", () => {
    const tokens = tokenizeCode('const a = "Xin chào";');
    expect(kindOf(tokens, '"Xin chào"')).toBe("string");
  });
});

describe("tokenizeCode — phân loại", () => {
  it("từ khoá, builtin, số, toán tử", () => {
    const tokens = tokenizeCode("const x = 1 + true;");
    expect(kindOf(tokens, "const")).toBe("keyword");
    expect(kindOf(tokens, "true")).toBe("builtin");
    expect(kindOf(tokens, "1")).toBe("number");
    expect(kindOf(tokens, "+")).toBe("operator");
  });

  it("tên đứng trước dấu ngoặc là lời gọi hàm", () => {
    expect(kindOf(tokenizeCode("doThing()"), "doThing")).toBe("function");
    expect(kindOf(tokenizeCode("doThing ()"), "doThing")).toBe("function");
  });

  it("tên không đứng trước ngoặc chỉ là biến", () => {
    expect(kindOf(tokenizeCode("doThing = 1"), "doThing")).toBe("variable");
  });

  // Từ khoá đứng trước ngoặc vẫn là từ khoá, không bị đổi thành lời gọi hàm.
  it("if( vẫn là từ khoá", () => {
    expect(kindOf(tokenizeCode("if (x) {}"), "if")).toBe("keyword");
  });

  it("hàm có tên tiếng Việt cũng nhận ra là lời gọi hàm", () => {
    expect(kindOf(tokenizeCode("tínhTổng()"), "tínhTổng")).toBe("function");
  });
});
