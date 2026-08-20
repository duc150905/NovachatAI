import { describe, expect, it } from "vitest";
import { Paragraph } from "docx";
import type { Paragraph as MdParagraph } from "mdast";
import {
  collectDefinitions,
  emptyDefinitions,
  parseMarkdown,
} from "@/lib/markdown/parse-markdown";
import { inlineRuns, renderMarkdownToDocx } from "@/lib/docx/markdown-to-docx";
import { documentXml } from "./helpers/docx";

/** Parse một đoạn markdown một dòng rồi trả về các nút inline của nó. */
function inlineOf(markdown: string) {
  const root = parseMarkdown(markdown);
  const defs = emptyDefinitions();
  collectDefinitions(root.children, defs);
  const first = root.children[0] as MdParagraph;
  return { nodes: first.children, defs };
}

async function xmlOfInline(markdown: string) {
  const { nodes, defs } = inlineOf(markdown);
  return documentXml([new Paragraph({ children: inlineRuns(nodes, defs) })]);
}

describe("inlineRuns", () => {
  it("chữ thường giữ nguyên nội dung", async () => {
    const xml = await xmlOfInline("xin chào");
    expect(xml).toContain("xin chào");
  });

  it("chữ đậm sinh ra thẻ bold", async () => {
    const xml = await xmlOfInline("**đậm**");
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("đậm");
  });

  it("chữ nghiêng sinh ra thẻ italics", async () => {
    const xml = await xmlOfInline("*nghiêng*");
    expect(xml).toContain("<w:i/>");
  });

  it("gạch ngang sinh ra thẻ strike", async () => {
    const xml = await xmlOfInline("~~bỏ~~");
    expect(xml).toContain("<w:strike/>");
  });

  it("code trong dòng dùng font đơn cách", async () => {
    const xml = await xmlOfInline("`mã`");
    expect(xml).toContain("Courier New");
    expect(xml).toContain("mã");
  });

  it("liên kết sinh ra hyperlink ngoài, giữ cả chữ hiển thị", async () => {
    const xml = await xmlOfInline("[trang chủ](https://example.com)");
    expect(xml).toContain("<w:hyperlink");
    expect(xml).toContain("trang chủ");
  });

  it("GIỮ NGUYÊN emoji — khác bản PDF, Word có font cho chúng", async () => {
    const xml = await xmlOfInline("xin chào 🎉");
    expect(xml).toContain("🎉");
  });

  it("chữ đậm lồng trong liên kết vẫn còn cả hai", async () => {
    const xml = await xmlOfInline("[**đậm**](https://example.com)");
    expect(xml).toContain("<w:hyperlink");
    expect(xml).toContain("<w:b/>");
  });
});

async function xmlOfBlocks(markdown: string) {
  return documentXml(renderMarkdownToDocx(markdown, { next: 1 }));
}

describe("renderMarkdownToDocx", () => {
  it("tiêu đề dùng style Heading của Word", async () => {
    const xml = await xmlOfBlocks("# Tiêu đề lớn\n\n## Tiêu đề nhỏ");
    expect(xml).toContain('w:val="Heading1"');
    expect(xml).toContain('w:val="Heading2"');
    expect(xml).toContain("Tiêu đề lớn");
  });

  it("danh sách không thứ tự dùng bullet", async () => {
    const xml = await xmlOfBlocks("- một\n- hai");
    expect(xml).toContain("<w:numPr>");
    expect(xml).toContain("một");
    expect(xml).toContain("hai");
  });

  it("danh sách lồng nhau giữ đúng cấp", async () => {
    const xml = await xmlOfBlocks("- ngoài\n  - trong");
    expect(xml).toContain('<w:ilvl w:val="0"');
    expect(xml).toContain('<w:ilvl w:val="1"');
  });

  it("hai danh sách đánh số KHÔNG đếm nối tiếp nhau", async () => {
    const counter = { next: 1 };
    const blocks = [
      ...renderMarkdownToDocx("1. a\n2. b", counter),
      ...renderMarkdownToDocx("1. c\n2. d", counter),
    ];
    const xml = await documentXml(blocks);
    const numIds = [...xml.matchAll(/<w:numId w:val="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(numIds).size).toBeGreaterThan(1);
  });

  it("khối code giữ nguyên nội dung và dùng font đơn cách", async () => {
    const xml = await xmlOfBlocks("```ts\nconst a = 1;\n```");
    expect(xml).toContain("Courier New");
    expect(xml).toContain("const a = 1;");
  });

  it("bảng sinh ra thẻ bảng thật với đủ ô", async () => {
    const xml = await xmlOfBlocks("| A | B |\n|---|---|\n| 1 | 2 |");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("A");
    expect(xml).toContain("2");
  });

  it("trích dẫn vẫn giữ chữ", async () => {
    const xml = await xmlOfBlocks("> lời trích");
    expect(xml).toContain("lời trích");
  });

  it("đường kẻ ngang không làm vỡ tài liệu", async () => {
    const xml = await xmlOfBlocks("trên\n\n---\n\ndưới");
    expect(xml).toContain("trên");
    expect(xml).toContain("dưới");
  });

  it("chú thích cuối trang hiện được cả chỗ tham chiếu lẫn nội dung", async () => {
    const xml = await xmlOfBlocks("Câu có chú thích[^1]\n\n[^1]: Nội dung chú thích");
    expect(xml).toContain("Câu có chú thích");
    expect(xml).toContain("Nội dung chú thích");
  });

  it("markdown rỗng trả về mảng rỗng, không ném lỗi", () => {
    expect(renderMarkdownToDocx("", { next: 1 })).toEqual([]);
  });
});
