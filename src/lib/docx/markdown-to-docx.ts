import {
  AlignmentType,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TableLayoutType,
  TextRun,
  WidthType,
} from "docx";
import type { PhrasingContent, RootContent } from "mdast";
import {
  collectDefinitions,
  emptyDefinitions,
  parseMarkdown,
  type Definitions,
} from "@/lib/markdown/parse-markdown";
import { CODE_STYLE_ID } from "./styles";
import { texToText } from "@/lib/markdown/tex-to-text";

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
      // Word không vẽ được công thức (thư viện docx không sinh OMML), nên đổi
      // sang chữ đọc được. Không có nhánh này thì node math rơi xuống default
      // và biến mất khỏi tài liệu — mất hẳn thông tin, tệ hơn cả in ra thô.
      case "inlineMath":
        out.push(runOf(texToText(node.value), { ...marks, code: true }));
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

/** Tên cấu hình đánh số. */
export const NUMBERING_REFERENCE = "nc-ordered";

/**
 * Cấu hình đánh số cho `Document`, để CẠNH bộ dựng chứ không nằm ở
 * chat-document.ts.
 *
 * Lý do: `numbering: { reference }` mà bộ dựng gắn vào từng đoạn chỉ có tác
 * dụng nếu Document khai đúng cái tên đó. Tách hai thứ ra hai tệp thì chúng
 * lệch nhau lúc nào không hay, và biểu hiện rất khó đoán — docx vẫn phát ra
 * <w:numPr> nhưng KHÔNG có <w:numId>, nên Word hiện danh sách không có số nào
 * cả, không báo lỗi gì. Đây đúng là thứ đã làm test đỏ lần đầu.
 */
export const NUMBERING_CONFIG = {
  config: [
    {
      reference: NUMBERING_REFERENCE,
      levels: [0, 1, 2, 3, 4].map((level) => ({
        level,
        format: LevelFormat.DECIMAL,
        text: `%${level + 1}.`,
        alignment: AlignmentType.START,
        style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
      })),
    },
  ],
};

const HEADING_LEVELS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];

/**
 * Bộ đếm danh sách đánh số cho TOÀN tài liệu.
 *
 * docx đánh số theo `reference`; hai danh sách dùng chung một `instance` sẽ nối
 * tiếp nhau — danh sách thứ hai bắt đầu từ 3 thay vì từ 1. Nên mỗi danh sách
 * gốc phải lấy một `instance` mới, và bộ đếm phải sống ở phạm vi tài liệu chứ
 * không phải từng tin nhắn, kẻo hai tin nhắn cấp trùng số cho nhau.
 */
export type ListInstanceCounter = { next: number };

export function renderMarkdownToDocx(
  markdown: string,
  listInstance: ListInstanceCounter
): (Paragraph | Table)[] {
  const root = parseMarkdown(markdown);
  const defs = emptyDefinitions();
  collectDefinitions(root.children, defs);
  return blocks(root.children, defs, listInstance, 0);
}

function blocks(
  nodes: RootContent[],
  defs: Definitions,
  listInstance: ListInstanceCounter,
  depth: number
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case "paragraph":
        out.push(new Paragraph({ children: inlineRuns(node.children, defs) }));
        break;

      case "heading":
        out.push(
          new Paragraph({
            children: inlineRuns(node.children, defs),
            heading: HEADING_LEVELS[Math.min(node.depth, 6) - 1],
          })
        );
        break;

      case "list": {
        // Lấy một instance MỚI cho mỗi danh sách gốc. Danh sách con dùng lại
        // instance của cha để chúng thuộc cùng một dãy số.
        const instance = depth === 0 ? listInstance.next++ : listInstance.next;
        out.push(...listItems(node, defs, listInstance, depth, instance));
        break;
      }

      // Công thức đứng riêng một khối. Dựng như một dòng code: Word không vẽ
      // được toán, nên thứ tốt nhất làm được là chữ đọc được ở font đơn cách,
      // tách khỏi văn xuôi để vẫn nhìn ra đó là công thức.
      case "math":
        out.push(
          new Paragraph({
            style: CODE_STYLE_ID,
            children: [new TextRun(texToText(node.value))],
          })
        );
        break;
      case "code":
        // Mỗi dòng một Paragraph: Word không có khái niệm "khối code", và một
        // Paragraph chứa cả khối sẽ bị bẻ dòng theo lề thay vì giữ nguyên xuống
        // dòng của mã.
        //
        // Dùng style CODE_STYLE_ID chứ không chỉ đặt font trên từng run: style
        // mang theo cả khoảng cách dưới = 0, nếu không mỗi DÒNG mã lại lĩnh 8pt
        // mặc định và cả khối bị giãn đôi ra.
        out.push(
          ...node.value.split("\n").map(
            (line) =>
              new Paragraph({
                style: CODE_STYLE_ID,
                children: [new TextRun({ text: line, font: MONO_FONT })],
              })
          )
        );
        break;

      case "blockquote":
        // Giữ nguyên các block con, không bọc thêm gì. Vạch dọc kiểu trích dẫn
        // trong Word là thuộc tính viền của đoạn và hiện không đồng nhất giữa
        // Word với Google Docs, nên không dùng — nội dung quan trọng hơn kiểu.
        out.push(...blocks(node.children, defs, listInstance, depth));
        break;

      case "table":
        out.push(tableOf(node, defs));
        break;

      case "thematicBreak":
        out.push(new Paragraph({ children: [new TextRun("———")] }));
        break;

      case "footnoteDefinition":
        out.push(
          new Paragraph({
            children: [
              new TextRun({ text: `[^${node.label ?? node.identifier}]: `, bold: true }),
            ],
          }),
          ...blocks(node.children, defs, listInstance, depth)
        );
        break;

      case "definition":
        // Definition chỉ để cho linkReference dùng (đã gom ở collectDefinitions),
        // bản thân nó không hiện ra chữ nào.
        break;

      default:
        break;
    }
  }

  return out;
}

function listItems(
  node: Extract<RootContent, { type: "list" }>,
  defs: Definitions,
  listInstance: ListInstanceCounter,
  depth: number,
  instance: number
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const level = Math.min(depth, 4);

  for (const item of node.children) {
    for (const child of item.children) {
      if (child.type === "paragraph") {
        out.push(
          new Paragraph({
            children: inlineRuns(child.children, defs),
            ...(node.ordered
              ? { numbering: { reference: NUMBERING_REFERENCE, level, instance } }
              : { bullet: { level } }),
          })
        );
      } else {
        out.push(...blocks([child], defs, listInstance, depth + 1));
      }
    }
  }

  return out;
}

/**
 * Bề ngang dùng được của một trang A4 với lề mặc định của tài liệu, tính bằng
 * DXA (1/20 point): 11906 - 1440 - 1440. Xem sectionProperties ở chat-document.
 */
const USABLE_WIDTH_DXA = 9026;

/** Lấy chữ trần của một ô, chỉ để ước lượng nó cần bao nhiêu bề ngang. */
function cellTextLength(cell: { children: unknown[] }): number {
  let length = 0;
  const walk = (nodes: unknown[]) => {
    for (const node of nodes) {
      const item = node as { value?: string; children?: unknown[] };
      if (typeof item.value === "string") length += item.value.length;
      if (Array.isArray(item.children)) walk(item.children);
    }
  };
  walk(cell.children);
  return length;
}

/**
 * Chia bề ngang cho các cột theo lượng chữ chúng phải chứa.
 *
 * KHÔNG chia đều: một bảng "Trường hợp | Độ phức tạp | Giải thích" thì cột giải
 * thích dài gấp mấy lần hai cột kia, chia đều là nó xuống dòng mỗi từ một dòng
 * trong khi hai cột đầu bỏ trống nửa chỗ.
 *
 * Chặn dưới ở 6 và chặn trên ở 40 ký tự: không có chặn dưới thì một cột toàn ô
 * rỗng co lại còn vài pixel, không có chặn trên thì một ô văn xuôi dài nuốt gần
 * hết bảng.
 */
function columnWidths(node: Extract<RootContent, { type: "table" }>): number[] {
  const count = Math.max(1, ...node.children.map((row) => row.children.length));
  const weights = Array.from({ length: count }, (_, column) => {
    const longest = Math.max(
      0,
      ...node.children.map((row) =>
        row.children[column] ? cellTextLength(row.children[column]) : 0
      )
    );
    return Math.min(40, Math.max(6, longest));
  });

  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const widths = weights.map((weight) => Math.round((USABLE_WIDTH_DXA * weight) / total));
  // Dồn phần lẻ do làm tròn vào cột cuối, để tổng khớp đúng bề ngang trang.
  widths[widths.length - 1] += USABLE_WIDTH_DXA - widths.reduce((s, w) => s + w, 0);
  return widths;
}

function tableOf(
  node: Extract<RootContent, { type: "table" }>,
  defs: Definitions
): Table {
  const widths = columnWidths(node);
  return new Table({
    // Bề ngang tính bằng DXA chứ không phải phần trăm, kèm layout FIXED và một
    // lưới cột rõ ràng. Không có ba thứ này, thư viện docx xuất ra lưới mặc
    // định 100 DXA mỗi cột (0,07 inch) và không ghi tblW lẫn tblLayout — Word
    // phải tự đoán, và nó đoán ra đúng cái bảng bị bóp mà chủ dự án chụp lại.
    width: { size: USABLE_WIDTH_DXA, type: WidthType.DXA },
    layout: TableLayoutType.FIXED,
    columnWidths: widths,
    rows: node.children.map(
      (row, rowIndex) =>
        new TableRow({
          children: row.children.map(
            (cell, cellIndex) =>
              new TableCell({
                // Lặp lại bề ngang ở từng ô: Word đọc tblGrid để dựng bảng
                // nhưng đọc tcW của ô khi tính lại lúc chỉnh sửa. Thiếu một
                // trong hai thì bảng nhảy về autofit ngay lần chạm đầu tiên.
                width: { size: widths[cellIndex] ?? 0, type: WidthType.DXA },
                children: [
                  new Paragraph({
                    // Hàng đầu là tiêu đề bảng — in đậm để phân biệt.
                    children: inlineRuns(
                      cell.children as PhrasingContent[],
                      defs,
                      rowIndex === 0 ? { bold: true } : {}
                    ),
                  }),
                ],
              })
          ),
        })
    ),
  });
}
