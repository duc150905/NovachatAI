import { describe, expect, it } from "vitest";
import { Paragraph } from "docx";
import type { Paragraph as MdParagraph } from "mdast";
import {
  collectDefinitions,
  emptyDefinitions,
  parseMarkdown,
} from "@/lib/markdown/parse-markdown";
import { inlineRuns } from "@/lib/docx/markdown-to-docx";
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
