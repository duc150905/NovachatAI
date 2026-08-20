# Kế hoạch triển khai: xuất cuộc trò chuyện sang tệp Word (.docx)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mục "Xuất sang Tài liệu" tải về một tệp `.docx` mở được bằng Word và Google Docs, chứa đúng nội dung mà bản PDF chứa.

**Architecture:** Bộ phân tích markdown (`unified` + `remark-parse` + `remark-gfm`) được tách ra dùng chung cho cả PDF lẫn docx, để hai định dạng không bao giờ hiểu một đoạn chữ theo hai kiểu. Bộ dựng thì tách hẳn: cây cú pháp → đối tượng `docx` là một module riêng, không chia sẻ trừu tượng nào với bộ dựng PDF. Route `/api/chat/[chatId]/docx` sao đúng khuôn route PDF sẵn có.

**Tech Stack:** Next.js 16.2.6 App Router (route handler chạy Node), Drizzle ORM, `docx` (dolanmiu), `unified` + `remark-parse` + `remark-gfm`, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-20-docx-export-design.md`

**Nhánh:** `docx-export` (đã tồn tại, spec đã commit ở `b5e3259`).

## Global Constraints

- **Chia sẻ bộ PHÂN TÍCH, không chia sẻ bộ DỰNG.** Đừng dựng một tầng trừu tượng chung cho cả react-pdf lẫn docx — hai đầu ra không có gì chung ngoài hình dạng vòng lặp.
- **Nội dung giống hệt bản PDF**, trừ emoji: trần **500 tin nhắn** mỗi lần xuất, trần **10MB** cho ảnh nhúng, nhãn **"Người dùng:" / "NovaChat:"**, tiêu đề + ngày ở đầu, **không đánh số trang**, có dòng báo khi bị cắt bớt.
- **Bản docx GIỮ NGUYÊN emoji.** Bản PDF gọi `stripEmoji` vì font nhúng thiếu glyph; Word có sẵn font emoji. Đây là khác biệt cố ý — đừng "sửa cho giống PDF".
- Múi giờ **`Asia/Ho_Chi_Minh`** cho cả ngày trong thân tài liệu lẫn ngày trong tên tệp — dùng lại hằng số `PDF_TIMEZONE` đã export từ `src/lib/pdf/chat-document.tsx`.
- Route trả **404** cho cả "chatId sai dạng uuid" lẫn "không tìm thấy / không phải của người này". **Không** trả 400 riêng cho trường hợp sai dạng — hai response khác nhau biến endpoint thành công cụ dò xem một uuid có tồn tại hay không.
- Comment trong code viết tiếng Việt, giải thích **vì sao**. Commit message viết tiếng Anh, kết thúc bằng `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- Test cần Docker cho các test chạm DB sẵn có: `docker compose up -d` trước `npm test`. Các test mới trong kế hoạch này **không** chạm DB.

## File Structure

| Tệp | Trách nhiệm |
|---|---|
| `src/lib/markdown/parse-markdown.ts` (**tạo**) | Phân tích markdown và gom definition/footnote. Không biết gì về đầu ra. |
| `src/lib/pdf/markdown-to-pdf.tsx` (**sửa**) | Bỏ bản parse riêng, dùng module chung. |
| `src/lib/docx/markdown-to-docx.ts` (**tạo**) | Cây cú pháp → `Paragraph` / `Table` của `docx`. |
| `src/lib/docx/chat-document.ts` (**tạo**) | Khung tài liệu: tiêu đề, ngày, từng lượt nói, tệp đính kèm, cấu hình đánh số. |
| `src/app/api/chat/[chatId]/docx/route.ts` (**tạo**) | Route tải xuống. |
| `src/components/chat/chat-menu.tsx` (**sửa**) | Nối mục menu, tham số hoá tên tệp dự phòng, gỡ `notYetBuilt`. |
| `tests/helpers/docx.ts` (**tạo**) | Đóng gói tài liệu rồi giải nén lấy `word/document.xml` để test đọc được. |
| `tests/markdown-to-docx.test.ts` (**tạo**) | Test theo từng loại nút markdown. |

Hai phụ thuộc mới: **`docx`** (dependency) và **`jszip`** (devDependency, chỉ để test giải nén).

## Cách test một tệp .docx

Đây là phần dễ làm sai nhất, nên nói trước.

Một tệp `.docx` là một **tệp zip** chứa XML. Kiểm "buffer có dài không" hay "có bắt đầu bằng `PK` không" thì gần như vô giá trị — nó xanh cả khi tài liệu rỗng.

Cách kiểm thật: đóng gói tài liệu, giải nén lấy `word/document.xml`, rồi khẳng định trên chuỗi XML đó. Chữ đậm ra `<w:b/>`, tiêu đề ra `w:val="Heading1"`, bảng ra `<w:tbl>`. Đây là **đầu ra thật** mà Word sẽ đọc, không phải trạng thái nội bộ của đối tượng JavaScript.

Vẫn còn một khoảng trống mà không test nào lấp được: XML hợp lệ không đảm bảo Word mở ra đẹp. Vì vậy **mở tệp thật bằng Word hoặc Google Docs là bước bắt buộc ở Task 6**, không phải tuỳ chọn.

## Bẫy đã biết trước

1. **Danh sách đánh số sẽ đếm nối tiếp nhau.** `docx` đánh số theo `reference` khai ở `Document`; hai danh sách khác nhau dùng chung một `reference` mà không đổi `instance` thì danh sách thứ hai bắt đầu từ chỗ danh sách thứ nhất dừng lại. Một cuộc trò chuyện thường có nhiều danh sách, nên phải cấp `instance` tăng dần cho mỗi danh sách gốc.
2. **Tên tệp dự phòng đang cứng là `.pdf`.** `filenameFromContentDisposition` trong `chat-menu.tsx` trả `"cuoc-tro-chuyen.pdf"` khi header lỗi định dạng. Dùng lại nguyên si cho docx sẽ cho ra tệp Word mang đuôi `.pdf` — Windows mở bằng trình đọc PDF rồi báo hỏng.
3. **`Packer.toBuffer` trả `Buffer` của Node.** Route phải bọc qua `new Uint8Array(buffer)` trước khi đưa vào `Response`, đúng như route PDF đang làm.

---

### Task 1: Tách bộ phân tích markdown ra dùng chung

**Files:**
- Create: `src/lib/markdown/parse-markdown.ts`
- Modify: `src/lib/pdf/markdown-to-pdf.tsx`

**Interfaces:**
- Produces (export từ `src/lib/markdown/parse-markdown.ts`):
  - `type Definitions = { links: Map<string, Definition>; footnotes: Map<string, RootContent[]> }`
  - `parseMarkdown(markdown: string): Root`
  - `collectDefinitions(nodes: RootContent[], defs: Definitions): void`
  - `emptyDefinitions(): Definitions`

Task này **không đổi hành vi gì**. Nếu bản PDF khác đi một chút nào, tức là đã làm sai.

- [ ] **Bước 1: Tạo `src/lib/markdown/parse-markdown.ts`**

```ts
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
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
  return unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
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
```

- [ ] **Bước 2: Cho `markdown-to-pdf.tsx` dùng module mới**

Trong `src/lib/pdf/markdown-to-pdf.tsx`:

Xoá các import `unified`, `remarkParse`, `remarkGfm`; xoá hàm `parse` (khoảng dòng 15–17) cùng khối comment phía trên nó; xoá `type Definitions` (khoảng dòng 103–106) và hàm `collectDefinitions` (khoảng dòng 108–128).

Thêm import:

```ts
import {
  collectDefinitions,
  emptyDefinitions,
  parseMarkdown,
  type Definitions,
} from "@/lib/markdown/parse-markdown";
```

Và sửa `renderMarkdown` ở cuối tệp:

```ts
export function renderMarkdown(markdown: string): ReactElement[] {
  const root = parseMarkdown(markdown);
  const defs = emptyDefinitions();
  collectDefinitions(root.children, defs);
  return blocks(root.children, "md", defs);
}
```

Giữ nguyên `Definitions` trong chữ ký của `inline()` và `blocks()` — giờ nó là kiểu import chứ không phải kiểu khai tại chỗ.

- [ ] **Bước 3: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Kỳ vọng: cả hai sạch. ESLint sẽ chỉ ra import nào còn thừa trong `markdown-to-pdf.tsx` (`Definition`, `Root` có thể không còn dùng) — xoá hết, đừng để lại import chết.

- [ ] **Bước 4: Kiểm rằng PDF vẫn y như cũ**

```bash
npm run dev
```

Mở một đoạn chat có nội dung phong phú (khối code, bảng, danh sách, liên kết), menu "⋮" → "Tải bản PDF xuống". Mở tệp và xác nhận nó vẫn như trước: khối code có nền, bảng có khung, danh sách có dấu đầu dòng, liên kết có màu.

Đây là task refactor thuần — nếu tệp PDF khác đi bất kỳ chỗ nào, dừng lại và tìm chỗ đã chuyển sai.

- [ ] **Bước 5: Commit**

```bash
git add src/lib/markdown/parse-markdown.ts src/lib/pdf/markdown-to-pdf.tsx && git commit -F - << 'EOF'
Share the markdown parser, since the docx export needs the same one

The parser was a private function inside the PDF renderer with a comment
explaining that it must match what react-markdown does on screen. That comment
is about to apply to a third output format, so the function moves somewhere all
three can reach it.

collectDefinitions moves with it: gathering link and footnote definitions is
pure AST work with no opinion about the output format.

Nothing else moves. Turning markdown into react-pdf components and turning it
into docx objects share nothing but the shape of the loop.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 2: Cài `docx`, dựng bộ chuyển nút INLINE

**Files:**
- Modify: `package.json`
- Create: `src/lib/docx/markdown-to-docx.ts`
- Create: `tests/helpers/docx.ts`
- Test: `tests/markdown-to-docx.test.ts`

**Interfaces:**
- Consumes: `Definitions` từ Task 1.
- Produces (export từ `src/lib/docx/markdown-to-docx.ts`):
  - `type Marks = { bold?: boolean; italics?: boolean; strike?: boolean; code?: boolean; link?: string }`
  - `inlineRuns(nodes: PhrasingContent[], defs: Definitions, baseMarks?: Marks): (TextRun | ExternalHyperlink)[]`
- Produces (export từ `tests/helpers/docx.ts`):
  - `documentXml(children: (Paragraph | Table)[]): Promise<string>`

- [ ] **Bước 1: Cài hai gói**

```bash
npm install docx && npm install --save-dev jszip
```

- [ ] **Bước 2: Viết helper đọc XML cho test**

Tạo `tests/helpers/docx.ts`:

```ts
import { Document, Packer, type Paragraph, type Table } from "docx";
import JSZip from "jszip";

/**
 * Đóng gói vài phần tử thành một tài liệu rồi trả về XML thân tài liệu.
 *
 * Test phải khẳng định trên ĐẦU RA THẬT — chuỗi XML mà Word sẽ đọc — chứ không
 * phải trạng thái nội bộ của đối tượng docx. Kiểm "buffer dài hơn 0" hay "bắt
 * đầu bằng PK" thì xanh cả khi tài liệu rỗng, tức là không kiểm gì cả.
 */
export async function documentXml(children: (Paragraph | Table)[]): Promise<string> {
  const doc = new Document({ sections: [{ children }] });
  const buffer = await Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")!.async("string");
  return xml;
}
```

- [ ] **Bước 3: Viết test TRƯỚC cho các nút inline**

Tạo `tests/markdown-to-docx.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { Paragraph } from "docx";
import type { Paragraph as MdParagraph } from "mdast";
import { parseMarkdown, emptyDefinitions, collectDefinitions } from "@/lib/markdown/parse-markdown";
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
```

- [ ] **Bước 4: Chạy test cho chắc là ĐỎ**

```bash
npm test -- markdown-to-docx
```

Kỳ vọng: FAIL vì `inlineRuns` chưa tồn tại. Nếu có test nào xanh ngay thì test đó viết sai.

- [ ] **Bước 5: Viết `inlineRuns`**

Tạo `src/lib/docx/markdown-to-docx.ts`:

```ts
import { ExternalHyperlink, TextRun } from "docx";
import type { PhrasingContent } from "mdast";
import type { Definitions } from "@/lib/markdown/parse-markdown";

/**
 * Font đơn cách cho code. "Courier New" thay vì một font đẹp hơn vì nó có sẵn
 * trên mọi máy Windows, macOS và trong Google Docs — tệp xuất ra để người khác
 * mở, không phải để đọc trên máy đã cài sẵn font của dự án.
 */
const MONO_FONT = "Courier New";

export type Marks = {
  bold?: boolean;
  italics?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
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
        // Ảnh trong markdown (khác với tệp đính kèm) trỏ ra URL ngoài; tệp xuất
        // ra là tài liệu tĩnh nên hiện phần chữ thay thế thay vì tải ảnh về.
        out.push(runOf(node.alt || "[ảnh]", { ...marks, italics: true }));
        break;
      case "imageReference":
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
    style: marks.link ? "Hyperlink" : undefined,
  });
}

function hyperlink(
  children: (TextRun | ExternalHyperlink)[],
  url: string
): ExternalHyperlink {
  return new ExternalHyperlink({
    children: children.filter((c): c is TextRun => c instanceof TextRun),
    link: url,
  });
}
```

- [ ] **Bước 6: Chạy test cho tới khi XANH**

```bash
npm test -- markdown-to-docx
```

Kỳ vọng: tất cả PASS. Nếu test hyperlink đỏ vì `style: "Hyperlink"` chưa có trong tài liệu, bỏ thuộc tính `style` khỏi `runOf` và để `ExternalHyperlink` tự lo phần định dạng.

- [ ] **Bước 7: Lint và kiểm kiểu**

```bash
npm run lint
```

```bash
npx tsc --noEmit
```

- [ ] **Bước 8: Commit**

```bash
git add package.json package-lock.json src/lib/docx tests/helpers/docx.ts tests/markdown-to-docx.test.ts && git commit -F - << 'EOF'
Turn inline markdown into docx runs

The tests read the real output: they pack the document, unzip it and assert on
word/document.xml, because a test that checks the buffer is longer than zero
passes just as happily for an empty document.

Emoji survive here, unlike in the PDF path. That one strips them because the
embedded fonts have no glyphs and leave white boxes; Word ships fonts that do.

An unrecognised node falls back to its text rather than throwing. One odd node
should never cost the reader the whole file.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 3: Bộ chuyển nút KHỐI

**Files:**
- Modify: `src/lib/docx/markdown-to-docx.ts`
- Test: `tests/markdown-to-docx.test.ts`

**Interfaces:**
- Consumes: `inlineRuns` (Task 2), `parseMarkdown` / `collectDefinitions` / `emptyDefinitions` (Task 1).
- Produces (export từ `src/lib/docx/markdown-to-docx.ts`):
  - `NUMBERING_REFERENCE = "nc-ordered"` — hằng số tên cấu hình đánh số.
  - `renderMarkdownToDocx(markdown: string, listInstance: { next: number }): (Paragraph | Table)[]`

`listInstance` là một hộp đếm truyền vào chứ không phải biến toàn cục: mỗi danh sách đánh số phải có `instance` riêng, nếu không danh sách thứ hai sẽ đếm tiếp danh sách thứ nhất thay vì bắt đầu lại từ 1. Truyền vào để `chat-document.ts` giữ một bộ đếm chung cho toàn tài liệu, thay vì mỗi tin nhắn đếm lại từ đầu và đụng nhau.

- [ ] **Bước 1: Viết test TRƯỚC cho các nút khối**

Thêm vào `tests/markdown-to-docx.test.ts` (nhớ bổ sung `renderMarkdownToDocx` vào dòng import từ `@/lib/docx/markdown-to-docx`):

```ts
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
    // Mỗi danh sách phải mang một numId khác nhau. Dùng chung một numId nghĩa
    // là danh sách thứ hai bắt đầu từ 3 chứ không phải 1.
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
```

- [ ] **Bước 2: Chạy test cho chắc là ĐỎ**

```bash
npm test -- markdown-to-docx
```

Kỳ vọng: các test mới FAIL vì `renderMarkdownToDocx` chưa tồn tại; các test inline của Task 2 vẫn PASS.

- [ ] **Bước 3: Viết bộ chuyển nút khối**

Thêm vào `src/lib/docx/markdown-to-docx.ts`. Bổ sung import:

```ts
import {
  ExternalHyperlink,
  HeadingLevel,
  Paragraph,
  Table,
  TableCell,
  TableRow,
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
```

Và phần thân:

```ts
/** Tên cấu hình đánh số, khai ở Document trong chat-document.ts. */
export const NUMBERING_REFERENCE = "nc-ordered";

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
 * docx đánh số theo `reference`; hai danh sách dùng chung một `instance` sẽ
 * nối tiếp nhau — danh sách thứ hai bắt đầu từ 3 thay vì từ 1. Nên mỗi danh
 * sách gốc phải lấy một `instance` mới, và bộ đếm phải sống ở phạm vi tài liệu
 * chứ không phải từng tin nhắn, kẻo hai tin nhắn cấp trùng số cho nhau.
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
        // Lấy một instance MỚI cho mỗi danh sách gốc (depth 0). Danh sách con
        // dùng lại instance của cha để chúng thuộc cùng một dãy số.
        const instance = node.ordered && depth === 0 ? listInstance.next++ : listInstance.next;
        out.push(...listItems(node, defs, listInstance, depth, instance));
        break;
      }

      case "code":
        // Mỗi dòng một Paragraph: Word không có khái niệm "khối code", và một
        // Paragraph chứa cả khối sẽ bị bẻ dòng theo lề thay vì giữ nguyên xuống
        // dòng của mã.
        out.push(
          ...node.value.split("\n").map(
            (line) =>
              new Paragraph({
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
```

Và hai hàm phụ:

```ts
function listItems(
  node: Extract<RootContent, { type: "list" }>,
  defs: Definitions,
  listInstance: ListInstanceCounter,
  depth: number,
  instance: number
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];

  for (const item of node.children) {
    for (const child of item.children) {
      if (child.type === "paragraph") {
        out.push(
          new Paragraph({
            children: inlineRuns(child.children, defs),
            ...(node.ordered
              ? { numbering: { reference: NUMBERING_REFERENCE, level: Math.min(depth, 4), instance } }
              : { bullet: { level: Math.min(depth, 4) } }),
          })
        );
      } else {
        out.push(...blocks([child], defs, listInstance, depth + 1));
      }
    }
  }

  return out;
}

function tableOf(
  node: Extract<RootContent, { type: "table" }>,
  defs: Definitions
): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: node.children.map(
      (row, rowIndex) =>
        new TableRow({
          children: row.children.map(
            (cell) =>
              new TableCell({
                children: [
                  new Paragraph({
                    // Hàng đầu là tiêu đề bảng — in đậm để phân biệt, giống cách
                    // bản PDF làm.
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
```

- [ ] **Bước 4: Chạy test cho tới khi XANH**

```bash
npm test -- markdown-to-docx
```

Kỳ vọng: tất cả PASS. Test "hai danh sách đánh số KHÔNG đếm nối tiếp nhau" là test dễ đỏ nhất — nếu nó đỏ, kiểm lại rằng `listInstance.next++` thật sự chạy một lần cho mỗi danh sách gốc.

- [ ] **Bước 5: Lint và kiểm kiểu**

```bash
npm run lint
```

```bash
npx tsc --noEmit
```

- [ ] **Bước 6: Commit**

```bash
git add src/lib/docx/markdown-to-docx.ts tests/markdown-to-docx.test.ts && git commit -F - << 'EOF'
Turn block markdown into docx paragraphs and tables

Ordered lists carry an instance number that increments per list. Without it
docx continues one numbering sequence across the whole document, so the second
list in a conversation starts at three — a bug no type checker sees and no
reader misses. There is a test for exactly that.

Code blocks become one paragraph per line. Word has no notion of a code block,
and a single paragraph holding the whole thing rewraps at the margin instead of
keeping the line breaks the code needs.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 4: Khung tài liệu

**Files:**
- Create: `src/lib/docx/chat-document.ts`

**Interfaces:**
- Consumes: `renderMarkdownToDocx`, `NUMBERING_REFERENCE` (Task 3); `PDF_TIMEZONE` từ `@/lib/pdf/chat-document`; `attachmentUrlBytes` từ `@/lib/attachments`; `MessageAttachment` từ `@/db/schema`.
- Produces (export từ `src/lib/docx/chat-document.ts`):
  - `type DocxMessage = { id: string; role: string; content: string; attachments?: MessageAttachment[] | null }`
  - `buildChatDocx(args: { title: string; createdAt: Date; messages: DocxMessage[]; truncated: boolean }): Promise<Buffer>`

- [ ] **Bước 1: Viết khung tài liệu**

Tạo `src/lib/docx/chat-document.ts`:

```ts
import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TextRun,
} from "docx";
import type { MessageAttachment } from "@/db/schema";
import { attachmentUrlBytes } from "@/lib/attachments";
import { PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import { NUMBERING_REFERENCE, renderMarkdownToDocx } from "./markdown-to-docx";

export type DocxMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
};

/**
 * Trần dung lượng ảnh NHÚNG vào tài liệu — trần cho ĐẦU RA, không phải đầu vào.
 * Toàn bộ `attachments` đã nằm trong bộ nhớ trước khi hàm này chạy; trần cho
 * bước đọc là MAX_EXPORTED_MESSAGES trong route. Giữ đúng con số của bản PDF.
 */
const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;

// Giữ đúng danh sách của bản PDF để hai tệp xuất ra khớp nhau về việc ảnh nào
// được nhúng và ảnh nào chỉ còn lại tên.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png"];

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "long",
    timeZone: PDF_TIMEZONE,
  }).format(date);
}

/** data URL → Buffer. Trả về null nếu chuỗi không đúng dạng. */
function dataUrlToBuffer(url: string): Buffer | null {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma === -1) return null;
  try {
    return Buffer.from(url.slice(comma + 1), "base64");
  } catch {
    return null;
  }
}

export async function buildChatDocx({
  title,
  createdAt,
  messages,
  truncated,
}: {
  title: string;
  createdAt: Date;
  messages: DocxMessage[];
  truncated: boolean;
}): Promise<Buffer> {
  // Bộ đếm sống ở phạm vi TÀI LIỆU, không phải từng tin nhắn: hai tin nhắn
  // cùng cấp instance sẽ làm danh sách của tin nhắn sau đếm tiếp tin nhắn trước.
  const listInstance = { next: 1 };
  let embeddedBytes = 0;

  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [new TextRun({ text: formatDate(createdAt), italics: true })],
    }),
  ];

  if (messages.length === 0) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: "Cuộc trò chuyện này chưa có tin nhắn nào.", italics: true })],
      })
    );
  }

  for (const message of messages) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: message.role === "user" ? "Người dùng:" : "NovaChat:",
            bold: true,
          }),
        ],
      })
    );

    for (const attachment of message.attachments ?? []) {
      const name = attachment.filename ?? "tệp đính kèm";

      if (!RENDERABLE_MEDIA_TYPES.includes(attachment.mediaType)) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: `[tệp đính kèm: ${name}]`, italics: true })],
          })
        );
        continue;
      }

      const bytes = attachmentUrlBytes(attachment.url);
      const data = dataUrlToBuffer(attachment.url);

      if (!data || embeddedBytes + bytes > MAX_EMBEDDED_IMAGE_BYTES) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: `[ảnh quá lớn, không nhúng: ${name}]`, italics: true })],
          })
        );
        continue;
      }

      embeddedBytes += bytes;
      children.push(
        new Paragraph({
          children: [
            new ImageRun({
              type: attachment.mediaType === "image/png" ? "png" : "jpg",
              data,
              // Kích thước cố định thay vì đo ảnh: đo được kích thước thật cần
              // giải mã ảnh ở server, tốn CPU cho một tệp xuất ra để đọc. 400px
              // bề ngang vừa khổ A4 với lề mặc định.
              transformation: { width: 400, height: 300 },
            }),
          ],
        })
      );
    }

    if (message.content.trim()) {
      children.push(...renderMarkdownToDocx(message.content, listInstance));
    }
  }

  if (truncated) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: "Cuộc trò chuyện quá dài — tệp này chỉ chứa phần đầu.",
            italics: true,
          }),
        ],
      })
    );
  }

  const doc = new Document({
    title,
    numbering: {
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
    },
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
```

- [ ] **Bước 2: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Kỳ vọng: sạch. Nếu `ImageRun` báo lỗi kiểu ở `type`, mở `node_modules/docx/build/index.d.ts` tìm khai báo `IImageOptions` để lấy đúng tên định dạng nó chấp nhận — đừng đoán.

- [ ] **Bước 3: Chạy toàn bộ test**

```bash
npm test
```

Kỳ vọng: tất cả PASS (23 test cũ + các test docx mới).

- [ ] **Bước 4: Commit**

```bash
git add src/lib/docx/chat-document.ts && git commit -F - << 'EOF'
Frame the exported conversation: title, date, who said what

Every content decision here is copied from the PDF export rather than made
again: the ten megabyte ceiling on embedded images, which media types get
embedded at all, the role labels, the note when the conversation was too long
to fit. Two exports of the same conversation should not disagree.

The list counter lives at document scope. Per message, two messages would hand
out the same instance number and the second one's list would continue the
first one's count.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 5: Route tải xuống

**Files:**
- Create: `src/app/api/chat/[chatId]/docx/route.ts`

**Interfaces:**
- Consumes: `buildChatDocx`, `DocxMessage` (Task 4); `PDF_TIMEZONE` từ `@/lib/pdf/chat-document`.

- [ ] **Bước 1: Viết route**

Tạo `src/app/api/chat/[chatId]/docx/route.ts`. Đây là bản sao có chủ ý của route PDF — cùng thứ tự kiểm, cùng mã trạng thái, cùng cách ghép tên tệp:

```ts
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { PDF_TIMEZONE } from "@/lib/pdf/chat-document";
import { buildChatDocx } from "@/lib/docx/chat-document";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cùng lý do như route PDF: chats.id là cột uuid, truyền chuỗi sai dạng xuống
// driver Postgres sẽ ném lỗi thay vì trả rỗng.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Giữ đúng con số của route PDF. Lý do đầy đủ nằm ở đó: cột attachments chứa
// data URL, đọc không giới hạn số dòng đủ làm chết tiến trình Node.
const MAX_EXPORTED_MESSAGES = 500;

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * Ghép tên tệp cho phần tải xuống — cùng cách route PDF làm.
 *
 * Trả về HAI dạng vì header HTTP chỉ an toàn với ASCII: `filename=` đã bỏ dấu
 * cho trình duyệt cũ, và `filename*` theo RFC 5987 giữ nguyên tiếng Việt.
 */
function contentDisposition(title: string, date: Date) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: PDF_TIMEZONE }).format(date);
  const pretty = `${title} - ${day}.docx`;
  const ascii = pretty
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/"/g, "'");
  const encoded = encodeURIComponent(pretty);

  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ chatId: string }> }
) {
  try {
    const { chatId } = await params;
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return new Response("Unauthorized", { status: 401 });
    }

    // 404 chứ không phải 400 cho chuỗi sai dạng: hai response khác nhau biến
    // endpoint thành công cụ dò xem một uuid có tồn tại hay không.
    if (!UUID_RE.test(chatId)) {
      return new Response("Not found", { status: 404 });
    }

    // Endpoint này trả về TOÀN BỘ nội dung một cuộc trò chuyện, nên bước kiểm
    // quyền là thứ duy nhất chặn việc đổi chatId trên URL để đọc chat người khác.
    const chatRows = await db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
      .limit(1);

    if (chatRows.length === 0) {
      return new Response("Not found", { status: 404 });
    }

    const chat = chatRows[0];

    // +1 để biết có bị cắt hay không mà không cần một query COUNT riêng.
    const rows = await db
      .select()
      .from(dbMessages)
      .where(eq(dbMessages.chatId, chatId))
      .orderBy(asc(dbMessages.createdAt))
      .limit(MAX_EXPORTED_MESSAGES + 1);

    const truncated = rows.length > MAX_EXPORTED_MESSAGES;
    const limitedRows = truncated ? rows.slice(0, MAX_EXPORTED_MESSAGES) : rows;

    const buffer = await buildChatDocx({
      title: chat.title,
      createdAt: chat.createdAt,
      messages: limitedRows.map((row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        attachments: row.attachments,
      })),
      truncated,
    });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": DOCX_MIME,
        "Content-Disposition": contentDisposition(chat.title, chat.createdAt),
      },
    });
  } catch (error) {
    console.error("Chat DOCX export error:", error);
    return new Response(JSON.stringify({ error: "Lỗi máy chủ nội bộ." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
```

- [ ] **Bước 2: Kiểm kiểu, lint, build**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

```bash
npm run build
```

Kỳ vọng: build xong và bảng route có dòng `/api/chat/[chatId]/docx`.

- [ ] **Bước 3: Kiểm hai nhánh từ chối, chưa cần đăng nhập**

```bash
npm run dev
```

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/chat/khong-phai-uuid/docx
```

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/chat/00000000-0000-4000-8000-000000000000/docx
```

Kỳ vọng: **cả hai đều `401`** — chưa đăng nhập thì bước kiểm phiên chặn trước, đúng thứ tự trong code. Nếu một trong hai ra 404 hoặc 500 thì thứ tự kiểm đã sai: kiểm phiên phải đứng trước mọi thứ khác.

- [ ] **Bước 4: Commit**

```bash
git add "src/app/api/chat/[chatId]/docx" && git commit -F - << 'EOF'
Serve the conversation as a Word file

A deliberate copy of the PDF route, down to the order of the checks. A
malformed chat id returns 404 rather than 400 for the same reason it does
there: two different responses would turn the endpoint into a way to ask
whether a given uuid exists without being allowed to read it.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 6: Nối vào menu và gỡ `notYetBuilt`

**Files:**
- Modify: `src/components/chat/chat-menu.tsx`

**Interfaces:**
- Consumes: route `/api/chat/[chatId]/docx` (Task 5).

- [ ] **Bước 1: Tham số hoá tên tệp dự phòng**

Trong `chat-menu.tsx`, sửa `filenameFromContentDisposition` (khoảng dòng 34):

```ts
function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      // Header lỗi định dạng — rơi xuống nhánh filename= ASCII bên dưới.
    }
  }
  const asciiMatch = /filename="?([^";]+)"?/i.exec(header);
  return asciiMatch ? asciiMatch[1] : fallback;
}
```

Giá trị dự phòng phải là tham số: để nguyên chuỗi cứng `"cuoc-tro-chuyen.pdf"` thì mỗi lần header lỗi định dạng sẽ cho ra một tệp Word mang đuôi `.pdf`, và Windows sẽ mở nó bằng trình đọc PDF rồi báo tệp hỏng.

- [ ] **Bước 2: Gộp phần tải xuống thành một hàm dùng chung**

`handleDownloadPdf` và phần tải docx khác nhau đúng hai chuỗi. Thay `handleDownloadPdf` bằng:

```ts
  /**
   * Tải một tệp xuất ra từ route.
   *
   * fetch + blob thay vì điều hướng thẳng (window.location.href): khi route trả
   * lỗi (401 hết phiên, 500 lỗi server — middleware.ts CỐ Ý loại trừ api/ khỏi
   * matcher nên phiên hết hạn là chuyện thực tế xảy ra), điều hướng thẳng thay
   * nguyên khung chat bằng trang chữ "Unauthorized" hoặc một cục JSON lỗi. Kiểm
   * response.ok trước khi động vào DOM, báo lỗi bằng toast và giữ người dùng ở
   * lại màn hình chat nếu thất bại.
   */
  const downloadExport = useCallback(
    (format: "pdf" | "docx", fallbackName: string, failureMessage: string) => {
      if (!session) return;
      setIsMenuOpen(false);
      startTransition(async () => {
        let objectUrl: string | null = null;
        try {
          const response = await fetch(`/api/chat/${session.id}/${format}`);
          if (!response.ok) {
            showToast(failureMessage);
            return;
          }
          const blob = await response.blob();
          objectUrl = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = objectUrl;
          link.download = filenameFromContentDisposition(
            response.headers.get("content-disposition"),
            fallbackName
          );
          document.body.appendChild(link);
          link.click();
          link.remove();
        } catch (err) {
          console.error(`Export ${format} error:`, err);
          showToast(failureMessage);
        } finally {
          if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
      });
    },
    [session, startTransition, showToast]
  );
```

- [ ] **Bước 3: Nối hai mục menu và gỡ `notYetBuilt`**

Mục "Tải bản PDF xuống":

```tsx
                onClick={() =>
                  downloadExport("pdf", "cuoc-tro-chuyen.pdf", "Không tải được PDF. Vui lòng thử lại.")
                }
```

Mục "Xuất sang Tài liệu":

```tsx
                onClick={() =>
                  downloadExport("docx", "cuoc-tro-chuyen.docx", "Không xuất được tài liệu. Vui lòng thử lại.")
                }
```

Rồi **xoá hẳn** hàm `notYetBuilt` cùng khối comment giải thích nó, và bỏ `useToast`/`showToast` nếu không còn chỗ nào dùng (ESLint sẽ báo). Cập nhật luôn comment "Thứ tự các mục bám theo bản thiết kế tham chiếu…" phía trên danh sách mục: không còn mục nào chưa xây.

- [ ] **Bước 4: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Kỳ vọng: sạch, và **không còn** khai báo nào không dùng.

- [ ] **Bước 5: Mở tệp thật — bước không thể bỏ**

Chạy `npm run dev`, đăng nhập, mở một đoạn chat có **đủ loại nội dung**: tiêu đề, danh sách có thứ tự (ít nhất **hai** danh sách riêng biệt), danh sách lồng nhau, khối code, bảng, liên kết, chữ đậm, emoji, và một ảnh đính kèm.

Menu "⋮" → "Xuất sang Tài liệu". Rồi **mở tệp bằng Word hoặc tải lên Google Docs** và kiểm:

1. Tiêu đề và ngày ở đầu tài liệu.
2. Nhãn "Người dùng:" / "NovaChat:" phân biệt được các lượt nói.
3. **Danh sách đánh số thứ hai bắt đầu lại từ 1**, không đếm tiếp danh sách thứ nhất. Đây là lỗi mà XML nhìn qua vẫn thấy hợp lệ.
4. Danh sách lồng nhau thụt vào đúng cấp.
5. Khối code giữ nguyên xuống dòng, dùng font đơn cách.
6. Bảng có khung và đủ ô.
7. Liên kết bấm được.
8. **Emoji hiện ra được** (khác bản PDF).
9. Ảnh đính kèm hiện trong tài liệu.
10. Tên tệp tải về có đuôi `.docx` và giữ dấu tiếng Việt.

Và mở lại bản PDF của cùng đoạn chat đó để so: hai tệp phải chứa cùng nội dung, chỉ khác cách trình bày và khác ở chỗ emoji.

- [ ] **Bước 6: Chạy toàn bộ test và build**

```bash
npm test
```

```bash
npm run build
```

- [ ] **Bước 7: Commit**

```bash
git add src/components/chat/chat-menu.tsx && git commit -F - << 'EOF'
Wire the last unbuilt menu item, and delete the excuse

Every item in the chat menu now does something, so notYetBuilt and the comment
explaining why it had to speak up both go away. That comment existed because
this repo once shipped a button that did nothing at all; there is nothing left
for it to guard.

The two exports differ by two strings, so they share one download function. The
fallback filename had to become an argument — left as it was, a Word file whose
header failed to parse would have been saved as .pdf, and Windows would have
opened it in a PDF reader and called it corrupt.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

## Sau khi xong cả sáu task

Cập nhật `AGENTS.md`: mục Stack hiện ghi "PDF export: `@react-pdf/renderer`, driven from the same `unified` + `remark-parse` + `remark-gfm` AST the screen renders". Sửa lại cho đúng: bộ phân tích giờ nằm ở `src/lib/markdown/parse-markdown.ts` và phục vụ **ba** đầu ra — màn hình, PDF, docx — còn ba bộ dựng thì cố tình tách rời.

## Việc cố ý KHÔNG làm

Tích hợp Google Docs thật, chọn khoảng tin nhắn để xuất, tuỳ chọn kiểu chữ/khổ giấy/mục lục, và xuất nhiều đoạn chat cùng lúc. Lý do từng cái nằm trong mục "Ngoài phạm vi" của spec.
