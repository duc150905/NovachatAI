import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

/**
 * Mọi biến màu gọi bằng `var(--nc-…)` / `var(--code-…)` phải được khai báo.
 *
 * Gọi một biến không tồn tại thì KHÔNG có lỗi nào: trình duyệt lặng lẽ bỏ qua,
 * nền thành trong suốt, viền thành màu chữ. TypeScript, ESLint và build đều
 * xanh. Hai chỗ đã hỏng như vậy: đoạn chat đang mở không được tô nền trong kết
 * quả tìm kiếm, và viền bảng chọn model.
 */

const GOC = join(__dirname, "..", "src");

const tep = readdirSync(GOC, { recursive: true, encoding: "utf8" })
  .filter((ten) => /\.(tsx?|css)$/.test(ten))
  .map((ten) => ({ ten, noiDung: readFileSync(join(GOC, ten), "utf8") }));

describe("biến màu", () => {
  it("biến nào được gọi thì đều đã khai báo trong globals.css", () => {
    const css = readFileSync(join(GOC, "app", "globals.css"), "utf8");
    const daKhaiBao = new Set(
      [...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((khop) => khop[1])
    );

    const thieu = tep.flatMap(({ ten, noiDung }) =>
      [...noiDung.matchAll(/var\(\s*(--(?:nc|code)-[\w-]+)/g)]
        .filter((khop) => !daKhaiBao.has(khop[1]))
        .map((khop) => `${ten}: ${khop[1]}`)
    );

    expect(thieu).toEqual([]);
  });
});

/**
 * Cùng kiểu hỏng im lặng, ở tên LỚP: Tailwind 4 không sinh `hover:` cho lớp viết
 * trong `@layer utilities`, chỉ sinh cho lớp khai bằng `@utility`. Đã có bảy nút
 * rê chuột vào không đổi nền vì vậy.
 *
 * Cho chính Tailwind dịch globals.css thay vì tự đoán luật của nó.
 */
describe("lớp màu nc-*", () => {
  it("lớp nào được dùng thì đều có trong CSS dịch ra", async () => {
    const css = readFileSync(join(GOC, "app", "globals.css"), "utf8");
    const { build } = await compile(css.replace(/@import url\(.*\);/, ""), {
      loadStylesheet: async () => {
        const path = join(__dirname, "..", "node_modules", "tailwindcss", "index.css");
        return { path, base: "", content: readFileSync(path, "utf8") };
      },
    });

    const lop = new Set(
      tep
        .filter(({ ten }) => !ten.endsWith(".css"))
        .flatMap(({ noiDung }) => noiDung.match(/(?:[a-z-]+:)*(?:bg|text|border)-nc-[a-z-]+/g) ?? [])
    );
    const ketQua = build([...lop]);

    // Phải thật sự tìm thấy lớp để kiểm, không thì bài này xanh mà chẳng canh gì.
    expect(lop.size).toBeGreaterThan(5);
    expect(
      [...lop].filter((ten) => {
        const boChon = `\\.${ten.replaceAll(":", "\\\\:")}(?![\\w-])`;
        return !new RegExp(boChon).test(ketQua);
      })
    ).toEqual([]);
  });
});
