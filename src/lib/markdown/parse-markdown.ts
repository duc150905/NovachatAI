import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { Definition, Root, RootContent } from "mdast";

/**
 * Bộ phân tích markdown DÙNG CHUNG cho mọi đầu ra: màn hình (react-markdown),
 * PDF, và docx.
 *
 * Đây là thứ bắt buộc phải chung — không phải bộ dựng. Nếu mỗi định dạng tự
 * parse một kiểu, ba bên sẽ hiểu cùng một đoạn markdown theo ba kiểu khác nhau
 * và không có gì báo cho ta biết. Ngược lại, việc dựng ra component react-pdf
 * hay đối tượng docx thì không chia sẻ được gì ngoài hình dạng vòng lặp, nên
 * hai bộ dựng cố tình nằm riêng.
 */
export function parseMarkdown(markdown: string): Root {
  // remarkMath phải nằm Ở ĐÂY chứ không chỉ ở bộ dựng màn hình. Nó biến
  // "$...$" thành node inlineMath/math; thiếu nó thì PDF và Word nhìn thấy dấu
  // đô la như chữ thường và in ra nguyên xi — đúng lỗi mà system prompt từng
  // phải cấm LaTeX để né.
  return unified().use(remarkParse).use(remarkGfm).use(remarkMath).parse(markdown) as Root;
}

/**
 * Định nghĩa liên kết và chú thích cuối trang, gom trước khi dựng.
 *
 * Phải gom trong TOÀN cây trước, vì thứ tự xuất hiện trong markdown không đảm
 * bảo definition đứng trước chỗ dùng nó.
 */
export type Definitions = {
  links: Map<string, Definition>;
  footnotes: Map<string, RootContent[]>;
};

export function emptyDefinitions(): Definitions {
  return { links: new Map(), footnotes: new Map() };
}

export function collectDefinitions(nodes: RootContent[], defs: Definitions): void {
  for (const node of nodes) {
    switch (node.type) {
      case "definition":
        defs.links.set(node.identifier, node);
        break;
      case "footnoteDefinition":
        defs.footnotes.set(node.identifier, node.children);
        collectDefinitions(node.children, defs);
        break;
      case "blockquote":
        collectDefinitions(node.children, defs);
        break;
      case "list":
        node.children.forEach((item) => collectDefinitions(item.children, defs));
        break;
      default:
        break;
    }
  }
}
