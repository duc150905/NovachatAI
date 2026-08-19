# Chat PDF Export Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make "Tải bản PDF xuống" download a real PDF of the conversation, laid out as a document rather than a screenshot of the chat UI.

**Architecture:** A Node-runtime route handler authenticates the caller, verifies chat ownership, loads the conversation, parses each message's markdown with the same unified/remark pipeline the screen uses, maps the resulting mdast onto `@react-pdf/renderer` components, and returns the buffer with `Content-Disposition: attachment`.

**Tech Stack:** Next.js 16.2.6 App Router (Node runtime), `@react-pdf/renderer`, `unified` + `remark-parse` + `remark-gfm`, Drizzle ORM over Supabase Postgres.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-18-chat-pdf-export-design.md`. Written against the code as it stands and its claims were checked against the repo.
- **This project has no automated test framework.** No vitest, jest, or pytest exists; adding one is separate work already queued. Do NOT add one and do NOT write test files. Per-task verification is `npx tsc --noEmit`, `npm run lint`, and the named manual checks in each task.
- **Lint baseline is 0 problems.** `npm run lint` currently prints nothing. Any output is a regression you introduced.
- Every route handler that touches a chat verifies ownership in application code. `messages` holds no `user_id` and `chats.user_id` has no FK to `auth.users`, so ownership is resolved by joining through `chats`.
- Comments are Vietnamese and explain WHY, not WHAT. Do not add comments restating the line below them.
- No print stylesheet. That approach was considered and rejected — see the spec's opening section. Do not partially reintroduce it.
- Only `image/jpeg` and `image/png` render as images. `ACCEPTED_FILE_TYPES` permits seven types; the other five get a text placeholder.
- Embedded images are capped at **10MB total per document**.
- Font is **Noto Sans**, committed to the repo. The PDF will not match the on-screen Geist, which is accepted.

## Verified starting state

Checked against the repo before writing this plan — do not re-derive:

- `unified@11.0.5`, `remark-parse@11.0.0`, `remark-gfm@4.0.1` are already installed. `remark-gfm` is a direct dependency; `unified` and `remark-parse` are only indirect (via `react-markdown`) and must be promoted.
- `@react-pdf/renderer` is not installed.
- `src/components/chat/chat-menu.tsx` renders the menu item with `onClick={notYetBuilt}`, which shows a toast. Its comment records why a dead button is not acceptable here (commit `468b35b` removed one).
- `ACCEPTED_FILE_TYPES` in `src/lib/attachments.ts` is exactly: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `text/plain`, `text/markdown`, `text/csv`. Limits are `MAX_FILE_BYTES` 5MB, `MAX_FILES` 10, `MAX_TOTAL_BYTES` 15MB per message.
- `src/app/api/chat/route.ts` declares `export const runtime = "nodejs"` and `export const dynamic = "force-dynamic"`. Follow that.
- `next.config.ts` sets only `compress: false` and a turbopack root.
- API-verified against the library docs: `renderToBuffer(element)` returns a Promise of a Buffer in the Node entry; `Font.register({ family, src })` accepts a local file path in Node; `Page` accepts `wrap`; base64 data URIs are valid `Image` sources.

## File Structure

| File | Responsibility |
| --- | --- |
| `public/fonts/NotoSans-*.ttf` | Four static weights plus their licence, committed. In `public/` because it is always deployed — files read with `fs` from elsewhere depend on Next's file tracing, which is a known way to work locally and 404 on Vercel. |
| `src/lib/pdf/fonts.ts` | Register the family exactly once. Nothing else. |
| `src/lib/pdf/styles.ts` | The single `StyleSheet` both the document shell and the markdown mapper read, so they cannot drift. |
| `src/lib/pdf/markdown-to-pdf.tsx` | mdast to react-pdf elements. The bulk of the work. Knows nothing about chats. |
| `src/lib/pdf/chat-document.tsx` | Document shell: title, date, role labels, rules. Knows nothing about markdown internals. |
| `src/app/api/chat/[chatId]/pdf/route.tsx` | Auth, ownership, data loading, headers. Knows nothing about layout. |
| `src/components/chat/chat-menu.tsx` | One menu item stops calling `notYetBuilt`. |

---

### Task 1: Dependencies, font, and a smoke-test PDF

This task exists to fail fast. It proves the three riskiest unknowns — that the library bundles under Next, that `renderToBuffer` works in a route handler, and that Vietnamese diacritics render — before any markdown work is built on top of them.

**Files:**
- Already present (downloaded and committed before dispatch): `public/fonts/NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`, `NotoSans-Italic.ttf`, `NotoSans-BoldItalic.ttf`, `OFL.txt`
- Create: `src/lib/pdf/fonts.ts`
- Create: `src/app/api/chat/[chatId]/pdf/route.tsx`
- Modify: `package.json`

**Interfaces:**
- Consumes: nothing.
- Produces: `registerPdfFonts(): void` and `PDF_FONT_FAMILY: string` from `src/lib/pdf/fonts.ts`. A route at `GET /api/chat/[chatId]/pdf`.

- [ ] **Step 1: Install the dependencies**

```bash
npm install @react-pdf/renderer
```

```bash
npm install unified remark-parse
```

`unified` and `remark-parse` are already present as indirect dependencies, so the second command only writes them into `package.json` — it does not download anything new. Promote them because relying on `react-markdown`'s dependency tree breaks silently when that package is upgraded.

- [ ] **Step 2: The font files are already in place**

These were downloaded and committed before this task was dispatched:

```
public/fonts/NotoSans-Regular.ttf      (621KB)
public/fonts/NotoSans-Bold.ttf         (631KB)
public/fonts/NotoSans-Italic.ttf       (639KB)
public/fonts/NotoSans-BoldItalic.ttf   (646KB)
public/fonts/OFL.txt
```

Do not download anything. Confirm the four `.ttf` files exist and move on.

**Where they came from, and why it matters:** `google/fonts` no longer publishes
static per-weight instances of Noto Sans — that directory holds only variable
fonts. A first attempt used those, and bold did not render: react-pdf drew the
default instance instead of resolving the weight axis, measured at ~2.5% heavier
than plain where italic differed by ~13%. These four files come from the Noto
project's own repository (`notofonts/notofonts.github.io`, `fonts/NotoSans/hinted/ttf`),
which does ship statics. Bold now has its own file, exactly like italic — which is
why italic worked when bold did not.

`OFL.txt` accompanies them because the SIL Open Font License requires the licence
text to travel with redistributed fonts.

- [ ] **Step 3: Write the font registration**

Create `src/lib/pdf/fonts.ts`:

```ts
import path from "node:path";
import { Font } from "@react-pdf/renderer";

export const PDF_FONT_FAMILY = "NotoSans";

let registered = false;

/**
 * Nạp font cho bản PDF. Gọi được nhiều lần — cờ `registered` chặn việc đăng ký
 * lại, vì route handler chạy lại ở mỗi request nhưng module thì được dùng lại
 * giữa các request trong cùng một tiến trình.
 *
 * Font đặt trong `public/` chứ không phải cạnh file này: thư mục public luôn
 * được deploy, còn file đọc bằng `fs` từ chỗ khác thì phụ thuộc vào cơ chế lần
 * vết tệp của Next — chạy tốt ở máy rồi 404 trên Vercel là lỗi kinh điển.
 *
 * Phải đủ bốn file, mỗi kiểu chữ một file. Bản variable của Noto Sans đã được thử
 * và KHÔNG dùng được: react-pdf vẽ ra instance mặc định thay vì đọc trục weight,
 * nên chữ đậm ra y hệt chữ thường. Đừng gộp lại thành hai file để tiết kiệm.
 */
export function registerPdfFonts() {
  if (registered) return;

  const dir = path.join(process.cwd(), "public", "fonts");

  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: path.join(dir, "NotoSans-Regular.ttf"), fontWeight: "normal", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Bold.ttf"), fontWeight: "bold", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Italic.ttf"), fontWeight: "normal", fontStyle: "italic" },
      { src: path.join(dir, "NotoSans-BoldItalic.ttf"), fontWeight: "bold", fontStyle: "italic" },
    ],
  });

  registered = true;
}
```

- [ ] **Step 4: Write the smoke-test route**

Create `src/app/api/chat/[chatId]/pdf/route.tsx`. This version ignores the chat entirely and renders fixed text — real data arrives in Task 2.

```tsx
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDF_FONT_FAMILY, registerPdfFonts } from "@/lib/pdf/fonts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  registerPdfFonts();

  const buffer = await renderToBuffer(
    <Document>
      <Page size="A4" style={{ fontFamily: PDF_FONT_FAMILY, padding: 48 }}>
        <View>
          <Text>Kiểm tra dấu tiếng Việt: ệ ỉ ữ ơ ă Đ đ ườ ạ</Text>
          <Text style={{ fontWeight: "bold" }}>Chữ đậm: Trò chuyện thông minh</Text>
          <Text style={{ fontStyle: "italic" }}>Chữ nghiêng: Người dùng hỏi gì đó</Text>
        </View>
      </Page>
    </Document>
  );

  return new Response(new Uint8Array(buffer), {
    headers: { "Content-Type": "application/pdf" },
  });
}
```

If TypeScript rejects the import of `renderToBuffer`, read `node_modules/@react-pdf/renderer/index.d.ts` to find the exact Node export rather than guessing — do not reach for `any`.

- [ ] **Step 5: Verify the build survives the new dependency**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

```bash
npm run build
```

Expected: tsc and lint silent, build succeeds. If the build fails complaining about `@react-pdf/renderer` internals (fontkit and friends are the usual culprits), add it to `serverExternalPackages` in `next.config.ts` so Next leaves it unbundled, and say so in your report.

- [ ] **Step 6: Look at the PDF**

Start the dev server, fetch `http://localhost:3000/api/chat/anything/pdf`, save the result, and open it.

Check three things and report each one separately:

1. **Diacritics.** Every Vietnamese mark renders as a letter, not an empty box. If
   these are boxes, STOP and report — the font is wrong and nothing downstream is
   worth building.
2. **Italic.** The italic line is visibly slanted.
3. **Bold.** The bold line is visibly heavier than the plain one. A first attempt
   with variable fonts failed here — react-pdf drew the default instance rather
   than resolving the weight axis. The four static files now in `public/fonts/`
   were fetched specifically to fix that, so bold is expected to work. If it still
   does not, STOP and report with what you measured; do not improvise another font.

Comparing by eye is not enough for bold — a small weight difference is easy to
imagine. Measure it, for example by rasterising the page and comparing ink density
between the plain and bold lines, and put the numbers in your report.

Also confirm the text can be selected and copied out of the PDF.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json public/fonts src/lib/pdf/fonts.ts "src/app/api/chat/[chatId]/pdf/route.tsx"
git commit -m "Prove a PDF with Vietnamese text renders before building on it"
```

---

### Task 2: Real conversation data, ownership, and the document shell

**Files:**
- Create: `src/lib/pdf/styles.ts`
- Create: `src/lib/pdf/chat-document.tsx`
- Modify: `src/app/api/chat/[chatId]/pdf/route.tsx`

**Interfaces:**
- Consumes: `registerPdfFonts()`, `PDF_FONT_FAMILY` (Task 1).
- Produces:
  - `pdfStyles` from `src/lib/pdf/styles.ts`
  - `export type PdfMessage = { id: string; role: string; content: string }`
  - `export function ChatDocument(props: { title: string; createdAt: Date; messages: PdfMessage[] })`

  Task 3 changes how `ChatDocument` renders `content`; the prop shape does not change. Task 5 adds one optional field to `PdfMessage`.

- [ ] **Step 1: Write the shared stylesheet**

Create `src/lib/pdf/styles.ts`:

```ts
import { StyleSheet } from "@react-pdf/renderer";
import { PDF_FONT_FAMILY } from "./fonts";

/**
 * Một bảng style duy nhất cho cả khung tài liệu lẫn phần dựng markdown. Để hai
 * bên tự khai style riêng thì cỡ chữ và khoảng cách sẽ lệch nhau dần mà không ai
 * nhận ra, vì chúng nằm ở hai file khác nhau.
 */
export const pdfStyles = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 11,
    lineHeight: 1.5,
    paddingTop: 48,
    paddingBottom: 56,
    paddingHorizontal: 48,
    color: "#1f1f1f",
  },
  docTitle: { fontSize: 22, fontWeight: "bold", marginBottom: 4 },
  docDate: { fontSize: 10, color: "#666666", marginBottom: 20 },
  turn: { marginBottom: 14 },
  roleLabel: { fontSize: 10, fontWeight: "bold", color: "#555555", marginBottom: 4 },
  rule: { borderBottomWidth: 1, borderBottomColor: "#dddddd", marginTop: 14, marginBottom: 4 },
  paragraph: { marginBottom: 8 },
  heading1: { fontSize: 17, fontWeight: "bold", marginTop: 10, marginBottom: 6 },
  heading2: { fontSize: 14, fontWeight: "bold", marginTop: 10, marginBottom: 5 },
  heading3: { fontSize: 12, fontWeight: "bold", marginTop: 8, marginBottom: 4 },
  listItem: { flexDirection: "row", marginBottom: 3 },
  listBullet: { width: 16 },
  listContent: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  codeBlock: {
    backgroundColor: "#f4f4f5",
    padding: 8,
    marginBottom: 8,
    fontSize: 9.5,
    lineHeight: 1.4,
  },
  blockquote: {
    borderLeftWidth: 3,
    borderLeftColor: "#cccccc",
    paddingLeft: 10,
    marginBottom: 8,
    color: "#444444",
  },
  image: { marginBottom: 8, maxWidth: 420 },
  placeholder: { fontSize: 9.5, fontStyle: "italic", color: "#777777", marginBottom: 8 },
  pageNumber: {
    position: "absolute",
    bottom: 28,
    left: 48,
    right: 48,
    textAlign: "center",
    fontSize: 9,
    color: "#999999",
  },
});
```

- [ ] **Step 2: Write the document shell**

Create `src/lib/pdf/chat-document.tsx`. It renders `content` as plain text for now; Task 3 swaps that one line.

```tsx
import { Document, Page, Text, View } from "@react-pdf/renderer";
import { pdfStyles } from "./styles";

export type PdfMessage = { id: string; role: string; content: string };

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(date);
}

export function ChatDocument({
  title,
  createdAt,
  messages,
}: {
  title: string;
  createdAt: Date;
  messages: PdfMessage[];
}) {
  return (
    <Document title={title} creationDate={createdAt}>
      <Page size="A4" style={pdfStyles.page} wrap>
        <Text style={pdfStyles.docTitle}>{title}</Text>
        <Text style={pdfStyles.docDate}>{formatDate(createdAt)}</Text>

        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <View key={message.id} style={pdfStyles.turn}>
              {/* Nhãn để chung, KHÔNG dùng tên hay email chủ tài khoản: file PDF
                  này là thứ đem gửi cho người khác. */}
              <Text style={pdfStyles.roleLabel}>{isUser ? "Người dùng:" : "NovaChat:"}</Text>
              <Text style={{ fontStyle: isUser ? "italic" : "normal" }}>{message.content}</Text>
              {!isUser && <View style={pdfStyles.rule} />}
            </View>
          );
        })}

        <Text
          style={pdfStyles.pageNumber}
          render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  );
}
```

Số trang dùng prop `render` và `fixed` của `Text`. KHÁC với `renderToBuffer`,
`Font.register` và `wrap` — ba thứ đó đã được đối chiếu với tài liệu chính thức —
hai prop này tôi viết theo trí nhớ và CHƯA xác minh. Trước khi chạy, mở
`node_modules/@react-pdf/renderer/index.d.ts` kiểm lại chữ ký thật. Nếu API khác,
sửa theo file đó và ghi vào báo cáo; nếu bản này không hỗ trợ đánh số trang thì bỏ
khối đó đi và nói rõ, đừng bịa một cách khác.

- [ ] **Step 3: Rewrite the route with auth, ownership, and headers**

Replace the entire contents of `src/app/api/chat/[chatId]/pdf/route.tsx`:

```tsx
import { renderToBuffer } from "@react-pdf/renderer";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ChatDocument } from "@/lib/pdf/chat-document";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ghép tên tệp cho phần tải xuống.
 *
 * Trả về HAI dạng vì header HTTP chỉ an toàn với ASCII: `filename=` đã bỏ dấu
 * cho trình duyệt cũ, và `filename*` theo RFC 5987 giữ nguyên tiếng Việt cho
 * trình duyệt hiện đại. Chỉ đưa dạng có dấu thì một số trình duyệt lưu ra tên rác.
 */
function contentDisposition(title: string, date: Date) {
  const day = date.toISOString().slice(0, 10);
  const pretty = `${title} - ${day}.pdf`;
  const ascii = pretty
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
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
  const { chatId } = await params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return new Response("Unauthorized", { status: 401 });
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

  const rows = await db
    .select()
    .from(dbMessages)
    .where(eq(dbMessages.chatId, chatId))
    .orderBy(asc(dbMessages.createdAt));

  registerPdfFonts();

  const buffer = await renderToBuffer(
    <ChatDocument
      title={chat.title}
      createdAt={chat.createdAt}
      messages={rows.map((row) => ({ id: row.id, role: row.role, content: row.content }))}
    />
  );

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": contentDisposition(chat.title, chat.createdAt),
    },
  });
}
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Expected: both silent.

- [ ] **Step 5: Check it by hand, including the security case**

Start the app, log in, open a conversation, and copy its id from the URL. Then:

1. Visit the PDF route for that id. Expected: a PDF downloads, named after the conversation, containing the title, the date, and every message labelled "Người dùng:" or "NovaChat:" with a rule after each answer. Markdown still looks raw — that is Task 3's job.
2. **Take the id of a conversation belonging to a different account** and visit the same route. Expected: `404`, no PDF. If a PDF comes back, stop and report — the ownership check is not working and nothing else matters.
3. Visit the route logged out, in a private window. Expected: `401`.

- [ ] **Step 6: Commit**

```bash
git add src/lib/pdf "src/app/api/chat/[chatId]/pdf/route.tsx"
git commit -m "Render a real conversation to PDF, guarded by an ownership check"
```

---

### Task 3: Map markdown onto PDF components

**Files:**
- Create: `src/lib/pdf/markdown-to-pdf.tsx`
- Modify: `src/lib/pdf/chat-document.tsx`

**Interfaces:**
- Consumes: `pdfStyles` (Task 2).
- Produces: `export function renderMarkdown(markdown: string, italic?: boolean): ReactElement[]` — block-level elements ready to drop inside a `View`. Task 4 extends the same function with tables.

- [ ] **Step 1: Write the mapper**

Create `src/lib/pdf/markdown-to-pdf.tsx`:

```tsx
import type { ReactElement, ReactNode } from "react";
import { Text, View } from "@react-pdf/renderer";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Root, RootContent, PhrasingContent } from "mdast";
import { pdfStyles } from "./styles";

/**
 * Dùng ĐÚNG bộ parser mà react-markdown dùng trên màn hình (unified +
 * remark-parse + remark-gfm). Nếu bản PDF tự parse bằng cách khác, hai bản sẽ
 * hiểu cùng một đoạn markdown theo hai kiểu, và không có gì báo cho ta biết.
 */
function parse(markdown: string): Root {
  return unified().use(remarkParse).use(remarkGfm).parse(markdown) as Root;
}

/**
 * Dựng phần chữ nội dòng. Trả về ReactNode chứ không phải phần tử khối, vì
 * react-pdf chỉ cho lồng Text trong Text — bọc bằng View ở đây sẽ cắt đứt dòng
 * chảy của câu và làm ngắt dòng sai chỗ.
 */
function inline(nodes: PhrasingContent[], key: string): ReactNode[] {
  return nodes.map((node, index) => {
    const k = `${key}-${index}`;
    switch (node.type) {
      case "text":
        return node.value;
      case "strong":
        return (
          <Text key={k} style={{ fontWeight: "bold" }}>
            {inline(node.children, k)}
          </Text>
        );
      case "emphasis":
        return (
          <Text key={k} style={{ fontStyle: "italic" }}>
            {inline(node.children, k)}
          </Text>
        );
      case "delete":
        return (
          <Text key={k} style={{ textDecoration: "line-through" }}>
            {inline(node.children, k)}
          </Text>
        );
      case "inlineCode":
        return (
          <Text key={k} style={{ backgroundColor: "#f4f4f5", fontSize: 9.5 }}>
            {node.value}
          </Text>
        );
      case "link":
        // In kèm URL trong ngoặc: PDF không bấm được như trang web, nên giấu địa
        // chỉ đi là làm mất hẳn thông tin.
        return (
          <Text key={k}>
            {inline(node.children, k)}
            <Text style={{ color: "#555555" }}> ({node.url})</Text>
          </Text>
        );
      case "break":
        return "\n";
      default:
        return null;
    }
  });
}
```

Continue the same file with the block-level walker and the exported entry point:

```tsx
function blocks(nodes: RootContent[], key: string): ReactElement[] {
  const out: ReactElement[] = [];

  nodes.forEach((node, index) => {
    const k = `${key}-${index}`;
    switch (node.type) {
      case "paragraph":
        out.push(
          <Text key={k} style={pdfStyles.paragraph}>
            {inline(node.children, k)}
          </Text>
        );
        break;
      case "heading": {
        const style =
          node.depth === 1
            ? pdfStyles.heading1
            : node.depth === 2
              ? pdfStyles.heading2
              : pdfStyles.heading3;
        out.push(
          <Text key={k} style={style}>
            {inline(node.children, k)}
          </Text>
        );
        break;
      }
      case "code":
        // Khối ngắn thì cấm ngắt trang để nó không bị xé đôi; khối dài hơn một
        // trang thì BẮT BUỘC phải cho ngắt, nếu không react-pdf sẽ đẩy phần thừa
        // ra ngoài mép giấy và mất luôn.
        out.push(
          <View key={k} style={pdfStyles.codeBlock} wrap={node.value.split("\n").length > 30}>
            <Text>{node.value}</Text>
          </View>
        );
        break;
      case "blockquote":
        out.push(
          <View key={k} style={pdfStyles.blockquote}>
            {blocks(node.children, k)}
          </View>
        );
        break;
      case "list":
        node.children.forEach((item, itemIndex) => {
          const marker = node.ordered ? `${(node.start ?? 1) + itemIndex}.` : "•";
          out.push(
            <View key={`${k}-${itemIndex}`} style={pdfStyles.listItem}>
              <Text style={pdfStyles.listBullet}>{marker}</Text>
              <View style={pdfStyles.listContent}>
                {blocks(item.children, `${k}-${itemIndex}`)}
              </View>
            </View>
          );
        });
        break;
      case "thematicBreak":
        out.push(<View key={k} style={pdfStyles.rule} />);
        break;
      default:
        break;
    }
  });

  return out;
}

export function renderMarkdown(markdown: string, italic = false): ReactElement[] {
  const rendered = blocks(parse(markdown).children, "md");
  if (!italic) return rendered;
  return [
    <View key="md-italic" style={{ fontStyle: "italic" }}>
      {rendered}
    </View>,
  ];
}
```

- [ ] **Step 2: Use it in the document shell**

In `src/lib/pdf/chat-document.tsx`, add the import:

```tsx
import { renderMarkdown } from "./markdown-to-pdf";
```

Replace this line:

```tsx
              <Text style={{ fontStyle: isUser ? "italic" : "normal" }}>{message.content}</Text>
```

with:

```tsx
              {renderMarkdown(message.content, isUser)}
```

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Expected: both silent. The `mdast` types ship with `@types/mdast`, already present via `react-markdown` — import from `"mdast"` as written and confirm it resolves rather than installing anything.

- [ ] **Step 4: Check it by hand**

Download the PDF of a conversation containing bold text, a bulleted list, a numbered list, at least one heading, inline code, a fenced code block, and a link.

Expected: bold is visibly bold, italic visibly italic, list markers hang to the left of wrapped text, headings are larger, code blocks sit on a grey background, and links show their URL in brackets. Markdown syntax characters must NOT appear as literal text.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pdf
git commit -m "Render message markdown into the PDF instead of raw text"
```

---

### Task 4: Tables

**Files:**
- Modify: `src/lib/pdf/styles.ts`
- Modify: `src/lib/pdf/markdown-to-pdf.tsx`

**Interfaces:**
- Consumes: `blocks`, `inline`, `pdfStyles` (Tasks 2 and 3).
- Produces: nothing new. `renderMarkdown` gains table support.

- [ ] **Step 1: Add table styles**

Add these four entries to the object in `src/lib/pdf/styles.ts`, next to the other block styles:

```ts
  table: { marginBottom: 8, borderTopWidth: 1, borderTopColor: "#dddddd" },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dddddd" },
  tableCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0, padding: 5, fontSize: 10 },
  tableHeaderCell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    padding: 5,
    fontSize: 10,
    fontWeight: "bold",
    backgroundColor: "#f4f4f5",
  },
```

- [ ] **Step 2: Handle the table nodes**

In `src/lib/pdf/markdown-to-pdf.tsx`, add this case to the `switch` inside `blocks`, immediately before `case "thematicBreak"`:

```tsx
      case "table":
        // react-pdf không có thẻ bảng, nên bảng là flexbox dựng tay: mỗi hàng một
        // View ngang, mỗi ô chia đều. Không đo được nội dung như trình duyệt nên
        // cột luôn bằng nhau — chấp nhận được cho một tài liệu.
        out.push(
          <View key={k} style={pdfStyles.table}>
            {node.children.map((row, rowIndex) => (
              <View key={`${k}-r${rowIndex}`} style={pdfStyles.tableRow}>
                {row.children.map((cell, cellIndex) => (
                  <Text
                    key={`${k}-r${rowIndex}-c${cellIndex}`}
                    style={rowIndex === 0 ? pdfStyles.tableHeaderCell : pdfStyles.tableCell}
                  >
                    {inline(cell.children, `${k}-r${rowIndex}-c${cellIndex}`)}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        );
        break;
```

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Expected: both silent.

- [ ] **Step 4: Check it by hand**

Ask the AI for a comparison table, then download that conversation's PDF.

Expected: a real grid — header row bold on grey, cells separated by rules, columns of equal width, nothing running off the page edge.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pdf
git commit -m "Draw markdown tables as a flexbox grid in the PDF"
```

---

### Task 5: Attachments, with placeholders and a size cap

**Files:**
- Modify: `src/lib/pdf/chat-document.tsx`
- Modify: `src/app/api/chat/[chatId]/pdf/route.tsx`

**Interfaces:**
- Consumes: `PdfMessage` (Task 2).
- Produces: `PdfMessage` gains `attachments?: MessageAttachment[] | null`, reusing the type already exported from `@/db/schema`.

- [ ] **Step 1: Widen the message type**

In `src/lib/pdf/chat-document.tsx`, change the import line to include `Image`, add the schema type import, and widen `PdfMessage`:

```tsx
import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import type { MessageAttachment } from "@/db/schema";

export type PdfMessage = {
  id: string;
  role: string;
  content: string;
  attachments?: MessageAttachment[] | null;
};
```

- [ ] **Step 2: Pass attachments through from the route**

In `src/app/api/chat/[chatId]/pdf/route.tsx`, extend the mapping inside `ChatDocument`:

```tsx
      messages={rows.map((row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        attachments: row.attachments,
      }))}
```

- [ ] **Step 3: Add the budget and the two fallbacks**

In `src/lib/pdf/chat-document.tsx`, above the `ChatDocument` function:

```tsx
/**
 * Trần tổng dung lượng ảnh nhúng trong MỘT file PDF.
 *
 * `attachments.ts` giới hạn 15MB mỗi tin nhắn, nhưng không có gì chặn tổng của cả
 * một đoạn chat dài. `renderToBuffer` giữ toàn bộ file trong bộ nhớ, nên không có
 * trần thì một cuộc trò chuyện nhiều ảnh sẽ giết request mà không ai hiểu vì sao.
 * Thà ra PDF thiếu ảnh còn hơn.
 */
const MAX_EMBEDDED_IMAGE_BYTES = 10 * 1024 * 1024;

// react-pdf chỉ render được hai định dạng này. ACCEPTED_FILE_TYPES cho phép bảy
// loại, nên năm loại còn lại (webp, pdf, txt, markdown, csv) phải có chỗ đứng
// bằng chữ — không được để một tệp lạ làm hỏng cả file PDF.
const RENDERABLE_MEDIA_TYPES = ["image/jpeg", "image/png"];

function dataUrlBytes(url: string) {
  const base64 = url.slice(url.indexOf(",") + 1);
  return Math.floor((base64.length * 3) / 4);
}
```

Inside `ChatDocument`, declare the running total immediately before the `return`:

```tsx
  let embeddedBytes = 0;
```

Then, inside the turn's `View` and directly after the `renderMarkdown(...)` call, add:

```tsx
              {(message.attachments ?? []).map((attachment, attachmentIndex) => {
                const key = `${message.id}-att-${attachmentIndex}`;
                const name = attachment.filename ?? "tệp đính kèm";

                if (!RENDERABLE_MEDIA_TYPES.includes(attachment.mediaType)) {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Tệp đính kèm không hiển thị được trong PDF: {name}]
                    </Text>
                  );
                }

                const bytes = dataUrlBytes(attachment.url);
                if (embeddedBytes + bytes > MAX_EMBEDDED_IMAGE_BYTES) {
                  return (
                    <Text key={key} style={pdfStyles.placeholder}>
                      [Ảnh bị bỏ qua vì PDF đã đạt giới hạn dung lượng: {name}]
                    </Text>
                  );
                }

                embeddedBytes += bytes;
                return <Image key={key} src={attachment.url} style={pdfStyles.image} />;
              })}
```

- [ ] **Step 4: Verify**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Expected: both silent.

- [ ] **Step 5: Check it by hand**

1. A conversation with a PNG or JPEG attachment. Expected: the image appears in the PDF, scaled inside the page margins.
2. A conversation with a `.txt` or `.csv` attachment. Expected: the PDF still generates, and that spot reads `[Tệp đính kèm không hiển thị được trong PDF: <name>]`.

If you cannot produce a non-image attachment through the UI, say so in your report rather than claiming the check passed.

- [ ] **Step 6: Commit**

```bash
git add src/lib/pdf "src/app/api/chat/[chatId]/pdf/route.tsx"
git commit -m "Put attachments in the PDF, with a placeholder for what cannot render"
```

---

### Task 6: Wire the menu item, and the full manual pass

**Files:**
- Modify: `src/components/chat/chat-menu.tsx`

**Interfaces:**
- Consumes: the route from Tasks 2-5.
- Produces: nothing.

- [ ] **Step 1: Wire the button**

In `src/components/chat/chat-menu.tsx`, add a handler beside the existing `notYetBuilt`:

```tsx
  // Điều hướng thẳng tới route thay vì fetch rồi tự dựng blob: header
  // Content-Disposition đã bảo trình duyệt tải xuống, và cách này gửi kèm cookie
  // phiên đăng nhập mà không phải thêm state chờ hay nhánh xử lý lỗi nào.
  const handleDownloadPdf = useCallback(() => {
    if (!session) return;
    setIsMenuOpen(false);
    window.location.href = `/api/chat/${session.id}/pdf`;
  }, [session]);
```

Change the PDF menu item from `onClick={notYetBuilt}` to `onClick={handleDownloadPdf}`. Leave the other two items on `notYetBuilt`, and keep that function — Chia sẻ and Xuất sang Tài liệu still use it.

Update the comment block above `notYetBuilt` so it no longer says three items are unbuilt; it is now two.

- [ ] **Step 2: Verify**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

```bash
npm run build
```

Expected: all three clean.

- [ ] **Step 3: Full manual pass**

Report the actual observation for each, not "should work":

1. Open a conversation, "..." menu, "Tải bản PDF xuống". Expected: a PDF downloads with the conversation's name in the filename.
2. Open it: title and date at the top, turns labelled, user turns italic, a rule after each answer.
3. Select and copy text out of the PDF. Expected: it is real text, and Vietnamese diacritics survive the copy — not just look right on screen.
4. A conversation long enough to span several pages. Expected: a page number at the foot of each page, and no turn cut mid-line across a break.
5. A conversation with a table, a code block, nested lists, bold, and a link. Expected: all formatted, never raw markdown characters.
6. A conversation with a JPEG or PNG attachment. Expected: the image is in the PDF.
7. A conversation with a non-image attachment. Expected: the placeholder line, and the rest of the PDF intact.
8. **Security:** request the PDF route with a conversation id belonging to a different account. Expected: `404`. Then request it logged out. Expected: `401`. This check must not be skipped.
9. The other two menu items still show the "đang được phát triển" toast.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/chat-menu.tsx
git commit -m "Connect the PDF menu item to the export route"
```

---

## Out of scope

- Print stylesheet. Rejected in the spec, with reasons.
- Syntax colouring inside code blocks.
- Share a conversation, and export to Google Docs. Separate projects.
- Blocking the download while a reply is still streaming — printing what is on screen is the correct behaviour.
- Bulk export of several conversations.
- Adding a test framework. Separate work, already queued.
