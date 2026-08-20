import { ExternalHyperlink, TextRun } from "docx";
import type { PhrasingContent } from "mdast";
import type { Definitions } from "@/lib/markdown/parse-markdown";

/**
 * Font đơn cách cho code. "Courier New" thay vì một font đẹp hơn vì nó có sẵn
 * trên mọi máy Windows, macOS và trong Google Docs — tệp xuất ra để người khác
 * mở, không phải để đọc trên máy đã cài sẵn font của dự án.
 */
export const MONO_FONT = "Courier New";

export type Marks = {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  code?: boolean;
};

/**
 * Cây cú pháp inline → các run của docx.
 *
 * CỐ TÌNH giữ nguyên emoji, khác bản PDF (`stripEmoji`). Bản PDF phải bỏ vì
 * font nhúng không có glyph và để lại ô vuông trắng; Word có sẵn font emoji.
 * Đây không phải quên gọi hàm.
 */
export function inlineRuns(
  nodes: PhrasingContent[],
  defs: Definitions,
  baseMarks: Marks = {}
): (TextRun | ExternalHyperlink)[] {
  return flatten(nodes, baseMarks, defs);
}

function flatten(
  nodes: PhrasingContent[],
  marks: Marks,
  defs: Definitions
): (TextRun | ExternalHyperlink)[] {
  const out: (TextRun | ExternalHyperlink)[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case "text":
        out.push(runOf(node.value, marks));
        break;
      case "strong":
        out.push(...flatten(node.children, { ...marks, bold: true }, defs));
        break;
      case "emphasis":
        out.push(...flatten(node.children, { ...marks, italics: true }, defs));
        break;
      case "delete":
        out.push(...flatten(node.children, { ...marks, strike: true }, defs));
        break;
      case "inlineCode":
        out.push(runOf(node.value, { ...marks, code: true }));
        break;
      case "break":
        out.push(new TextRun({ break: 1 }));
        break;
      case "link":
        out.push(hyperlink(flatten(node.children, marks, defs), node.url));
        break;
      case "linkReference": {
        // Definition có thể nằm ở bất cứ đâu trong tài liệu nên đã được gom
        // trước (collectDefinitions). Không tìm thấy thì hiện chữ như văn bản
        // thường — mất liên kết còn hơn mất chữ.
        const def = defs.links.get(node.identifier);
        const children = flatten(node.children, marks, defs);
        if (def) {
          out.push(hyperlink(children, def.url));
        } else {
          out.push(...children);
        }
        break;
      }
      case "image":
      case "imageReference":
        // Ảnh trong markdown (khác với tệp đính kèm) trỏ ra URL ngoài; tệp xuất
        // ra là tài liệu tĩnh nên hiện phần chữ thay thế thay vì tải ảnh về.
        out.push(runOf(node.alt || "[ảnh]", { ...marks, italics: true }));
        break;
      case "footnoteReference":
        out.push(runOf(`[^${node.label ?? node.identifier}]`, marks));
        break;
      default:
        // Nút lạ: lấy phần chữ nếu có, bỏ qua nếu không. Không bao giờ ném lỗi —
        // một nút không nhận ra không được làm hỏng cả tệp.
        if ("value" in node && typeof node.value === "string") {
          out.push(runOf(node.value, marks));
        } else if ("children" in node) {
          out.push(...flatten(node.children as PhrasingContent[], marks, defs));
        }
        break;
    }
  }

  return out;
}

function runOf(text: string, marks: Marks): TextRun {
  return new TextRun({
    text,
    bold: marks.bold,
    italics: marks.italics,
    strike: marks.strike,
    font: marks.code ? MONO_FONT : undefined,
  });
}

function hyperlink(
  children: (TextRun | ExternalHyperlink)[],
  url: string
): ExternalHyperlink {
  return new ExternalHyperlink({
    // ExternalHyperlink chỉ nhận run, không nhận hyperlink lồng nhau. Liên kết
    // lồng trong liên kết không hợp lệ trong markdown nên trường hợp này chỉ
    // xảy ra với cây dị dạng — lọc bỏ còn hơn ném lỗi giữa lúc xuất tệp.
    children: children.filter((child): child is TextRun => child instanceof TextRun),
    link: url,
  });
}
