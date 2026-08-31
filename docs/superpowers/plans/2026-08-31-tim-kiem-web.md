# Kế hoạch triển khai: Tìm kiếm web cho câu trả lời

> **Cho người/agent thực thi:** dùng skill `superpowers:subagent-driven-development`
> (khuyến nghị) hoặc `superpowers:executing-plans` để làm từng việc một. Các bước
> dùng ô đánh dấu `- [ ]` để theo dõi.

**Mục tiêu:** Model tự tra cứu web khi cần, câu trả lời kèm nguồn, nguồn sống sót
sau khi tải lại trang và đi được vào bản xuất lẫn link chia sẻ.

**Kiến trúc:** Bật `google.tools.googleSearch` trong `streamText`. Nguồn đi về
client dưới dạng part `source-url` chuẩn của AI SDK — không có kênh dữ liệu
riêng. `onFinish` lọc part đó ra và ghi vào cột `sources` mới trên `messages`.
Mọi chỗ đọc lại (mở trang, cuộn lên, chia sẻ, xuất tài liệu) đều dựng từ cột đó.

**Công nghệ:** `@ai-sdk/google@3.0.79`, `ai@6`, Drizzle, Vitest (node + jsdom).

Spec: `docs/superpowers/specs/2026-08-31-tim-kiem-web-design.md`.

## Ràng buộc chung

- **CHỈ `gemini-2.5-flash` có hạn mức tìm kiếm.** Toàn bộ Gemini 3.x là 0/0 —
  đo trên AI Studio ngày 31/08. Bật tool cho model không có hạn mức thì 429, và
  `recordCooldown` sẽ cấm lần lượt cả chuỗi cho tới `ALL_MODELS_EXHAUSTED`. Tool
  phải bật **có điều kiện theo model**, không bao giờ vô điều kiện.
- Tên tool **bắt buộc** là `google_search`. Provider quy định, không đổi được.
- `sendSources: true` **bắt buộc** trong `toUIMessageStream` — mặc định là
  `false`, thiếu nó thì nguồn không bao giờ tới client và không có lỗi nào báo.
- Không có nguồn thì ghi **NULL**, không ghi mảng rỗng.
- Kiểu dùng chung export từ `src/db/schema.ts`. Dự án không có `src/types/`.
- Mọi bài test phải được kiểm bằng cách **phá code sản phẩm cho nó đỏ** trước
  khi tin. Không phá được thì bài test đó vô giá trị, xoá hoặc viết lại.
- Chạy test bằng **exit code**, không nhìn đuôi output. Cần Docker bật:
  `docker compose up -d`.
- Không đụng `searchEntryPoint` ở đợt này (spec mục 7).

---

### Task 1: Cột `sources` và kiểu `MessageSource`

**Tệp:**
- Sửa: `src/db/schema.ts` (thêm type cạnh `MessageAttachment` ~dòng 38, thêm cột
  vào bảng `messages`)
- Tạo: `supabase/migrations/00NN_*.sql` (do `drizzle-kit generate` sinh)
- Test: `tests/message-sources.test.ts`

**Giao diện:**
- Sản xuất: `export type MessageSource = { url: string; title: string }` và cột
  `messages.sources` kiểu `MessageSource[] | null`.

- [ ] **Bước 1: Viết bài test đỏ**

```ts
// tests/message-sources.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

const USER_ID = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => { await ensureTestSchema(); });
beforeEach(async () => { await resetTables(); });
afterAll(async () => { await closeTestDb(); });

async function taoChat() {
  const [chat] = await testDb.insert(chats).values({ userId: USER_ID, title: "T" }).returning();
  return chat.id;
}

describe("cột messages.sources", () => {
  it("ghi và đọc lại được danh sách nguồn", async () => {
    const chatId = await taoChat();
    await testDb.insert(messages).values({
      id: "m1", chatId, role: "assistant", content: "Giá vàng hôm nay là...",
      sources: [
        { url: "https://vertexaisearch.cloud.google.com/x", title: "giavang.org" },
        { url: "https://vertexaisearch.cloud.google.com/y", title: "pnj.com.vn" },
      ],
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m1"));
    expect(row.sources).toHaveLength(2);
    expect(row.sources?.[0].title).toBe("giavang.org");
  });

  it("để NULL khi câu trả lời không có nguồn", async () => {
    // NULL chứ không phải mảng rỗng: xem ràng buộc chung.
    const chatId = await taoChat();
    await testDb.insert(messages).values({ id: "m2", chatId, role: "assistant", content: "chào" });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m2"));
    expect(row.sources).toBeNull();
  });
});
```

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/message-sources.test.ts`
Kỳ vọng: ĐỎ, lỗi kiểu `sources` không tồn tại trên `messages`.

- [ ] **Bước 3: Thêm kiểu và cột**

```ts
// src/db/schema.ts — ngay dưới MessageAttachment
/**
 * Một nguồn mà Google Search trả về khi model tra cứu web.
 *
 * `url` KHÔNG phải địa chỉ gốc của trang: Google trả về link chuyển tiếp
 * (vertexaisearch.cloud.google.com/grounding-api-redirect/...). Không đổi được,
 * nên giao diện lấy `title` — vốn là tên miền — làm nhãn.
 */
export type MessageSource = { url: string; title: string };
```

```ts
// trong pgTable("messages", { ... }) — cạnh cột attachments
/** Nguồn tra cứu web. NULL nghĩa là lượt trả lời này không có nguồn nào. */
sources: jsonb("sources").$type<MessageSource[]>(),
```

- [ ] **Bước 4: Sinh migration**

```bash
npx drizzle-kit generate
```

Mở tệp `.sql` vừa sinh, xác nhận nó chỉ có đúng một câu
`ALTER TABLE "messages" ADD COLUMN "sources" jsonb;`. Cột mới trên bảng sẵn có
nên **không** cần RLS viết tay — RLS đã bật ở cấp bảng từ migration `0006`.

- [ ] **Bước 5: Dựng lại database test và chạy test**

```bash
docker compose down -v && docker compose up -d
npx vitest run tests/message-sources.test.ts
```

Kỳ vọng: XANH. Việc dựng lại từ số 0 là để chứng minh migration mới chạy được
từ đầu, không chỉ chạy được trên database đã có sẵn.

- [ ] **Bước 6: Commit**

```bash
git add src/db/schema.ts supabase/migrations tests/message-sources.test.ts
git commit -m "Thêm cột sources cho tin nhắn"
```

---

### Task 2: Cờ model, đổi chuỗi, bật tìm kiếm và ghi nguồn

**Tệp:**
- Tạo: `src/lib/message-sources.ts`
- Sửa: `src/lib/models.ts` (`ModelChainLink` + chuỗi bậc Thông minh)
- Sửa: `src/app/api/chat/route.ts` (`streamText` ~dòng 354, `toUIMessageStream`
  ~dòng 385, khối insert trong `onFinish` ~dòng 444)
- Test: `tests/message-sources.test.ts` (thêm), `tests/chat-route-sources.test.ts`,
  `tests/models.test.ts` (thêm)

**Giao diện:**
- Tiêu thụ: `MessageSource` từ Task 1.
- Sản xuất: `export function messageSources(message: UIMessage): MessageSource[] | null`

- [ ] **Bước 1: Viết bài test đỏ cho hàm thuần**

```ts
// thêm vào tests/message-sources.test.ts
import type { UIMessage } from "ai";
import { messageSources } from "@/lib/message-sources";

describe("messageSources", () => {
  const dungTin = (parts: UIMessage["parts"]): UIMessage =>
    ({ id: "m", role: "assistant", parts }) as UIMessage;

  it("lấy ra nguồn từ các part source-url", () => {
    const out = messageSources(
      dungTin([
        { type: "text", text: "Giá vàng..." },
        { type: "source-url", sourceId: "s1", url: "https://g/x", title: "giavang.org" },
        { type: "source-url", sourceId: "s2", url: "https://g/y", title: "pnj.com.vn" },
      ])
    );

    expect(out).toEqual([
      { url: "https://g/x", title: "giavang.org" },
      { url: "https://g/y", title: "pnj.com.vn" },
    ]);
  });

  it("trả NULL khi không có nguồn nào", () => {
    expect(messageSources(dungTin([{ type: "text", text: "chào" }]))).toBeNull();
  });

  it("bỏ nguồn trùng URL, giữ thứ tự lần xuất hiện đầu", () => {
    // Google có thể trả cùng một trang cho nhiều truy vấn khác nhau.
    const out = messageSources(
      dungTin([
        { type: "source-url", sourceId: "s1", url: "https://g/x", title: "giavang.org" },
        { type: "source-url", sourceId: "s2", url: "https://g/x", title: "giavang.org" },
      ])
    );

    expect(out).toHaveLength(1);
  });

  it("dùng tên miền làm nhãn khi Google không trả title", () => {
    const out = messageSources(
      dungTin([{ type: "source-url", sourceId: "s1", url: "https://vnexpress.net/bai-viet" }])
    );

    expect(out?.[0].title).toBe("vnexpress.net");
  });
});
```

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/message-sources.test.ts`
Kỳ vọng: ĐỎ, `Cannot find package '@/lib/message-sources'`.

- [ ] **Bước 3: Viết hàm thuần**

```ts
// src/lib/message-sources.ts
import type { UIMessage } from "ai";
import type { MessageSource } from "@/db/schema";

/**
 * Rút danh sách nguồn ra khỏi một tin nhắn của model.
 *
 * Tách thành hàm thuần thay vì viết thẳng trong route: đây là chỗ quyết định
 * người dùng có thấy nguồn hay không, và route thì không test được bằng một
 * bài test nhỏ. Cùng lý do với `chat-retry.ts`.
 *
 * Trả NULL chứ không phải mảng rỗng khi không có nguồn — xem cột `sources`.
 */
export function messageSources(message: UIMessage): MessageSource[] | null {
  const out: MessageSource[] = [];
  const daThay = new Set<string>();

  for (const part of message.parts) {
    if (part.type !== "source-url") continue;
    if (daThay.has(part.url)) continue;
    daThay.add(part.url);

    // Google gần như luôn trả title là TÊN MIỀN. Thiếu thì tự suy ra từ URL —
    // nhãn "vertexaisearch.cloud.google.com" thì vô nghĩa với người đọc.
    let nhan = part.title?.trim();
    if (!nhan) {
      try {
        nhan = new URL(part.url).hostname.replace(/^www\./, "");
      } catch {
        nhan = part.url;
      }
    }
    out.push({ url: part.url, title: nhan });
  }

  return out.length > 0 ? out : null;
}
```

- [ ] **Bước 4: Chạy lại, phải xanh**

Chạy: `npx vitest run tests/message-sources.test.ts`
Kỳ vọng: XANH cả 6 bài.

- [ ] **Bước 5: Viết bài test đỏ cho route**

```ts
// tests/chat-route-sources.test.ts
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));

// Model giả phát ra đúng những phần mà Gemini phát ra khi nó có tra cứu web.
vi.mock("@ai-sdk/google", () => ({
  google: Object.assign(
    () =>
      new MockLanguageModelV3({
        doStream: async () => ({
          stream: simulateReadableStream({
            chunks: [
              { type: "stream-start", warnings: [] },
              { type: "text-start", id: "0" },
              { type: "text-delta", id: "0", delta: "Giá vàng hôm nay là 145 triệu." },
              { type: "text-end", id: "0" },
              {
                type: "source",
                sourceType: "url",
                id: "s1",
                url: "https://vertexaisearch.cloud.google.com/x",
                title: "giavang.org",
              },
              { type: "finish", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
            ],
          }),
        }),
      }),
    { tools: { googleSearch: () => ({}) } }
  ),
}));

beforeAll(async () => { await ensureTestSchema(); });
beforeEach(async () => { await resetTables(); });
afterAll(async () => { await closeTestDb(); });

describe("route ghi nguồn xuống database", () => {
  it("lưu nguồn của lượt trả lời có tra cứu web", async () => {
    const [chat] = await testDb.insert(chats).values({ userId: USER, title: "T" }).returning();
    const { POST } = await import("@/app/api/chat/route");

    const res = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: chat.id,
          messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: "giá vàng?" }] }],
        }),
      })
    );
    // Đọc hết luồng: onFinish chỉ chạy khi luồng đóng lại.
    await res.text();

    const rows = await testDb.select().from(messages).where(eq(messages.chatId, chat.id));
    const traLoi = rows.find((r) => r.role === "assistant");
    expect(traLoi?.sources).toEqual([
      { url: "https://vertexaisearch.cloud.google.com/x", title: "giavang.org" },
    ]);
  });
});
```

- [ ] **Bước 6: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/chat-route-sources.test.ts`
Kỳ vọng: ĐỎ — `sources` là `null` vì route chưa bật tool, chưa bật `sendSources`,
và chưa ghi cột.

- [ ] **Bước 7: Sửa route**

Ba chỗ, trong `src/app/api/chat/route.ts`:

```ts
// (a) trong streamText({ ... }), thêm sau `system:`
      // Model TỰ QUYẾT khi nào cần tra cứu — không có nút bật/tắt, đúng như
      // Gemini. Tên tool bắt buộc là `google_search`, provider quy định.
      //
      // CÓ ĐIỀU KIỆN, không bao giờ vô điều kiện: chỉ gemini-2.5-flash có hạn
      // mức Search grounding (đo trên AI Studio 31/08 — toàn bộ Gemini 3.x là
      // 0/0). Gửi tool cho model không có hạn mức thì lượt nào cũng 429, và
      // recordCooldown sẽ đọc 429 thành "model này hỏng" rồi cấm lần lượt cả
      // chuỗi cho tới ALL_MODELS_EXHAUSTED — một dòng này làm sập cả app.
      ...(selectedModel.supportsSearch
        ? { tools: { google_search: google.tools.googleSearch({}) } }
        : {}),
```

Và trước đó, trong `src/lib/models.ts`:

```ts
// thêm vào ModelChainLink
  /**
   * Model này có hạn mức Search grounding hay không.
   *
   * Đo trên AI Studio ngày 31/08/2026: chỉ họ Gemini 2.5 có (1,5K/ngày), toàn
   * bộ Gemini 3.x là 0/0. Những dòng "0 / 500" trong cùng bảng là của Map
   * grounding — tool khác, rất dễ nhìn nhầm.
   *
   * Đừng bật cờ này theo phỏng đoán: gửi tool cho model không có hạn mức thì
   * mọi lượt chat 429 và chuỗi dự phòng tự cấm sạch chính nó.
   */
  supportsSearch?: boolean;
```

```ts
// chuỗi bậc Thông minh — 2.5-flash lên ĐẦU vì nó là model duy nhất tra cứu được
    chain: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", supportsSearch: true },
      { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" },
      { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview" },
    ],
```

Kèm một bài test trong `tests/models.test.ts`:

```ts
it("chỉ model có hạn mức tìm kiếm mới được gắn cờ supportsSearch", () => {
  // Gắn cờ nhầm cho một model Gemini 3.x nghĩa là mọi lượt chat 429 và chuỗi
  // dự phòng tự cấm sạch chính nó. Bài test này là hàng rào cuối.
  const coCo = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].filter(
    (link) => link.supportsSearch
  );

  expect(coCo.map((l) => l.id)).toEqual(["gemini-2.5-flash"]);
});

it("mắt xích đầu của bậc Thông minh phải tra cứu được", () => {
  expect(MODEL_TIERS.smart.chain[0].supportsSearch).toBe(true);
});
```

```ts
// (b) trong result.toUIMessageStream({ ... })
        // BẮT BUỘC. Mặc định là false: thiếu dòng này thì model vẫn tra cứu,
        // câu trả lời vẫn đúng và vẫn mới, nhưng nguồn KHÔNG BAO GIỜ tới client
        // — không lỗi, không cảnh báo, không test nào đỏ.
        sendSources: true,
```

```ts
// (c) trong onFinish, khối insert
                  content: responseText,
                  attachments: responseAttachments,
                  sources: messageSources(responseMessage),
                  model: selectedModel.id,
```

Kèm import: `import { messageSources } from "@/lib/message-sources";`

- [ ] **Bước 8: Chạy lại, phải xanh**

Chạy: `npx vitest run tests/chat-route-sources.test.ts`
Kỳ vọng: XANH.

- [ ] **Bước 9: PHÁ CODE — bài test quan trọng nhất của cả kế hoạch**

Xoá dòng `sendSources: true` rồi chạy lại. **Phải ĐỎ.** Nếu nó vẫn xanh thì bài
test đang đo nhầm thứ, và cái bẫy lớn nhất của tính năng này vẫn còn nguyên —
sửa bài test cho tới khi nó bắt được. Sau đó đặt lại dòng đã xoá.

Làm tiếp ba phép phá nữa, mỗi lần khôi phục xong mới sang phép sau:
- Bỏ nhánh `tools` → phải đỏ.
- Bỏ `sources: messageSources(responseMessage)` khỏi insert → phải đỏ.
- Gắn `supportsSearch: true` cho một model Gemini 3.x → bài test trong
  `tests/models.test.ts` phải đỏ.

- [ ] **Bước 10: Chạy toàn bộ và commit**

```bash
npm test; echo "EXIT=$?"
git add src/lib/message-sources.ts src/app/api/chat/route.ts tests/
git commit -m "Bật tìm kiếm web và ghi nguồn xuống database"
```

---

### Task 3: Dựng lại nguồn khi mở lại đoạn chat

**Tệp:**
- Sửa: `src/lib/chat-ui-message.ts` (`DBMessage`, `toUIMessage`)
- Test: `tests/chat-ui-message.test.ts`

**Giao diện:**
- Tiêu thụ: `MessageSource` (Task 1).
- Sản xuất: `toUIMessage` trả về `UIMessage` có part `source-url` cho mỗi nguồn.

- [ ] **Bước 1: Viết bài test đỏ**

```ts
// tests/chat-ui-message.test.ts
import { describe, expect, it } from "vitest";
import { toUIMessage } from "@/lib/chat-ui-message";

const tinCoBan = {
  id: "m1",
  chatId: "c1",
  role: "assistant" as const,
  content: "Giá vàng hôm nay...",
  createdAt: new Date("2026-08-31T10:00:00Z"),
};

describe("toUIMessage", () => {
  it("dựng lại part source-url từ cột sources", () => {
    // Không có bước này thì mở lại đoạn chat cũ là nguồn biến mất, và câu trả
    // lời trông như model tự bịa ra số liệu.
    const ui = toUIMessage({
      ...tinCoBan,
      sources: [{ url: "https://g/x", title: "giavang.org" }],
    });

    const nguon = ui.parts.filter((p) => p.type === "source-url");
    expect(nguon).toHaveLength(1);
    expect(nguon[0]).toMatchObject({ url: "https://g/x", title: "giavang.org" });
  });

  it("không dựng part nào khi sources là null", () => {
    const ui = toUIMessage({ ...tinCoBan, sources: null });

    expect(ui.parts.some((p) => p.type === "source-url")).toBe(false);
  });

  it("giữ nguyên phần chữ", () => {
    const ui = toUIMessage({ ...tinCoBan, sources: [{ url: "https://g/x", title: "g" }] });

    expect(ui.parts[0]).toMatchObject({ type: "text", text: "Giá vàng hôm nay..." });
  });
});
```

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/chat-ui-message.test.ts`
Kỳ vọng: ĐỎ — không có part `source-url` nào.

- [ ] **Bước 3: Sửa `chat-ui-message.ts`**

```ts
// trong interface DBMessage, cạnh attachments
  sources?: MessageSource[] | null;
```

```ts
// trong toUIMessage, thêm vào cuối mảng parts — SAU phần file
      // Dựng lại nguồn để câu trả lời cũ vẫn kiểm chứng được. `sourceId` chỉ
      // cần duy nhất trong một tin nhắn; URL đã đủ làm khoá.
      ...(m.sources ?? []).map((s) => ({
        type: "source-url" as const,
        sourceId: s.url,
        url: s.url,
        title: s.title,
      })),
```

Kèm import `MessageSource` từ `@/db/schema`.

- [ ] **Bước 4: Chạy lại, phải xanh, rồi phá**

Chạy: `npx vitest run tests/chat-ui-message.test.ts` → XANH.
Rồi xoá đoạn `...(m.sources ?? []).map(...)` → phải ĐỎ. Khôi phục.

- [ ] **Bước 5: Commit**

```bash
git add src/lib/chat-ui-message.ts tests/chat-ui-message.test.ts
git commit -m "Dựng lại nguồn khi mở lại đoạn chat"
```

---

### Task 4: Hàng chip nguồn trên giao diện

**Tệp:**
- Sửa: `src/components/chat/chat-messages.tsx` (~dòng 390, chỗ dựng props)
- Sửa: `src/components/chat/chat-message.tsx` (`interface Message` ~dòng 25,
  phần dựng dưới nội dung câu trả lời)
- Test: `tests/chat-message-sources.test.tsx` (**jsdom**)

**Giao diện:**
- Tiêu thụ: part `source-url` trên `UIMessage` (Task 2 và 3).
- Sản xuất: `Message.sources?: { url: string; title: string }[]`

- [ ] **Bước 1: Viết bài test đỏ**

```tsx
// tests/chat-message-sources.test.tsx
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ChatMessage from "@/components/chat/chat-message";
import { ToastProvider } from "@/components/ui/toast";

afterEach(() => { cleanup(); });

function dung(sources?: { url: string; title: string }[]) {
  return render(
    <ToastProvider>
      <ChatMessage
        message={{
          id: "m1",
          role: "assistant",
          content: "Giá vàng hôm nay là 145 triệu.",
          sources,
        }}
      />
    </ToastProvider>
  );
}

describe("hàng nguồn dưới câu trả lời", () => {
  it("hiện một chip cho mỗi nguồn, nhãn là tên miền", () => {
    dung([
      { url: "https://g/x", title: "giavang.org" },
      { url: "https://g/y", title: "pnj.com.vn" },
    ]);

    expect(screen.getByRole("link", { name: "giavang.org" })).toHaveProperty(
      "href",
      "https://g/x"
    );
    expect(screen.getByRole("link", { name: "pnj.com.vn" })).toBeTruthy();
  });

  it("KHÔNG dựng gì khi không có nguồn", () => {
    // Không chừa chỗ trống, không hiện dòng "không có nguồn".
    dung();

    expect(screen.queryByText("Nguồn")).toBeNull();
  });

  it("mở link ở tab mới", () => {
    dung([{ url: "https://g/x", title: "giavang.org" }]);

    const link = screen.getByRole("link", { name: "giavang.org" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
});
```

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/chat-message-sources.test.tsx`
Kỳ vọng: ĐỎ — không tìm thấy link nào.

- [ ] **Bước 3: Truyền nguồn xuống component**

```tsx
// src/components/chat/chat-messages.tsx, ngay dưới attachments: ...
                sources: msg.parts
                  .filter((p) => p.type === "source-url")
                  .map((p) => ({ url: p.url, title: p.title ?? p.url })),
```

- [ ] **Bước 4: Dựng hàng chip**

```tsx
// src/components/chat/chat-message.tsx — thêm vào interface Message
  sources?: { url: string; title: string }[];
```

```tsx
// dựng ngay dưới phần nội dung câu trả lời, TRƯỚC hàng nút phản hồi
{message.sources && message.sources.length > 0 && (
  <div className="mt-3 flex flex-wrap items-center gap-1.5">
    <span className="text-[12px]" style={{ color: "var(--nc-msg-muted)" }}>
      Nguồn
    </span>
    {message.sources.map((s) => (
      <a
        key={s.url}
        href={s.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[12px] rounded-full border px-2 py-0.5 transition-colors hover:bg-nc-popup-hover"
        style={{ borderColor: "var(--nc-popup-border)" }}
      >
        {s.title}
      </a>
    ))}
  </div>
)}
```

- [ ] **Bước 5: Chạy lại, phải xanh, rồi phá**

Chạy: `npx vitest run tests/chat-message-sources.test.tsx` → XANH.
Phá: xoá `target="_blank"` → bài thứ ba phải đỏ. Xoá cả khối dựng → hai bài đầu
phải đỏ. Khôi phục.

- [ ] **Bước 6: Commit**

```bash
git add src/components/chat tests/chat-message-sources.test.tsx
git commit -m "Hiện nguồn dưới câu trả lời"
```

---

### Task 5: Nguồn đi theo link chia sẻ công khai

**Tệp:**
- Sửa: `src/db/schema.ts` (`SharedMessage`)
- Sửa: `src/app/chat/share-actions.ts` (`createSharedChat`)
- Sửa: `src/app/share/[shareId]/page.tsx` (chỗ dựng tin nhắn)
- Test: `tests/shared-chats.test.ts` (thêm bài mới)

**Giao diện:**
- Tiêu thụ: cột `messages.sources` (Task 1).
- Sản xuất: `SharedMessage.sources: MessageSource[] | null`

- [ ] **Bước 1: Viết bài test đỏ**

```ts
// thêm vào tests/shared-chats.test.ts
it("chép nguồn vào bản sao đông cứng của link chia sẻ", async () => {
  // shared_chats.messages là bản CHÉP, không phải view — nguồn phải được chép
  // lúc tạo link, nếu không thì người xem link thấy số liệu mà không kiểm được.
  const chatId = await seedChat(USER_A);
  await testDb.insert(messages).values({
    id: "m1", chatId, role: "assistant", content: "Giá vàng...",
    sources: [{ url: "https://g/x", title: "giavang.org" }],
  });

  const { createSharedChat } = await import("@/app/chat/share-actions");
  const shareId = await createSharedChat(chatId);

  const [row] = await testDb.select().from(sharedChats).where(eq(sharedChats.id, shareId));
  expect(row.messages[0].sources).toEqual([{ url: "https://g/x", title: "giavang.org" }]);
});
```

(Tên hàm `seedChat`, biến `USER_A` và các import `messages`, `sharedChats`, `eq`
đã có sẵn trong tệp test đó — dùng lại, đừng khai lại.)

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/shared-chats.test.ts`
Kỳ vọng: ĐỎ — `sources` là `undefined` trong bản chép.

- [ ] **Bước 3: Sửa kiểu và phần chép**

```ts
// src/db/schema.ts, trong SharedMessage
  sources: MessageSource[] | null;
```

Trong `createSharedChat`, chỗ ánh xạ từ `messages` sang `SharedMessage`, thêm
`sources: row.sources ?? null`.

- [ ] **Bước 4: Hiện nguồn trên trang chia sẻ**

Trang chia sẻ **KHÔNG** dùng `ChatMessage` — nó tự dựng, gọi thẳng
`<MarkdownContent>` (xem `src/app/share/[shareId]/page.tsx` ~dòng 77). Nên phải
dựng lại khối chip ở đó, ngay dưới `<MarkdownContent>`:

```tsx
{message.sources && message.sources.length > 0 && (
  <div className="mt-3 flex flex-wrap items-center gap-1.5">
    <span className="text-[12px]" style={{ color: "var(--nc-msg-muted)" }}>
      Nguồn
    </span>
    {message.sources.map((s) => (
      <a
        key={s.url}
        href={s.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[12px] rounded-full border px-2 py-0.5 transition-colors hover:bg-nc-popup-hover"
        style={{ borderColor: "var(--nc-popup-border)" }}
      >
        {s.title}
      </a>
    ))}
  </div>
)}
```

Đây là bản chép thứ hai của cùng một khối JSX, và nó **có chủ ý**: trang chia sẻ
cố tình không dùng `ChatMessage` vì nó không có nút phản hồi, nút tạo lại, hay
ô sửa. Gộp lại chỉ để tránh chép mười dòng sẽ kéo cả bộ máy đó sang một trang
công khai không đăng nhập. Nếu sau này khối chip đổi, phải đổi cả hai chỗ — ghi
chú này nằm ở đây để lần đó không ai quên.

- [ ] **Bước 5: Chạy lại, phải xanh, rồi phá**

Chạy: `npx vitest run tests/shared-chats.test.ts` → XANH.
Phá: đổi `sources: row.sources ?? null` thành `sources: null` → phải ĐỎ. Khôi phục.

- [ ] **Bước 6: Commit**

```bash
git add src/db/schema.ts src/app/chat/share-actions.ts src/app/share tests/shared-chats.test.ts
git commit -m "Nguồn đi theo link chia sẻ công khai"
```

---

### Task 6: Nguồn trong bản xuất PDF và Word

**Tệp:**
- Sửa: `src/lib/pdf/chat-document.tsx` (kiểu `PdfMessage`, phần dựng tin nhắn)
- Sửa: `src/lib/docx/chat-document.ts` (kiểu `DocxMessage`, phần dựng tin nhắn)
- Sửa: `src/app/api/chat/[chatId]/pdf/route.tsx` và `.../docx/route.ts` (truyền
  thêm `sources` khi ánh xạ hàng database sang message của bộ dựng)
- Test: `tests/export-sources.test.ts`

**Giao diện:**
- Tiêu thụ: `MessageSource[]` từ cột `sources`.
- Sản xuất: không có gì cho task sau; đây là task cuối của chuỗi dữ liệu.

- [ ] **Bước 1: Viết bài test đỏ**

```ts
// tests/export-sources.test.ts
import { describe, expect, it } from "vitest";
import { buildChatDocx } from "@/lib/docx/chat-document";
import { extractDocxText } from "@/lib/docx-text";

describe("nguồn trong bản xuất Word", () => {
  it("in mục Nguồn sau câu trả lời có tra cứu", async () => {
    const buf = await buildChatDocx({
      title: "Thử",
      createdAt: new Date("2026-08-31T10:00:00Z"),
      truncated: false,
      messages: [
        {
          role: "assistant",
          content: "Giá vàng hôm nay là 145 triệu.",
          createdAt: new Date("2026-08-31T10:00:00Z"),
          attachments: null,
          sources: [{ url: "https://g/x", title: "giavang.org" }],
        },
      ],
    });

    const chu = await extractDocxText(buf);
    expect(chu).toContain("Nguồn");
    expect(chu).toContain("giavang.org");
  });

  it("KHÔNG in mục Nguồn khi câu trả lời không có nguồn", async () => {
    const buf = await buildChatDocx({
      title: "Thử",
      createdAt: new Date("2026-08-31T10:00:00Z"),
      truncated: false,
      messages: [
        {
          role: "assistant",
          content: "Chào bạn.",
          createdAt: new Date("2026-08-31T10:00:00Z"),
          attachments: null,
          sources: null,
        },
      ],
    });

    expect(await extractDocxText(buf)).not.toContain("Nguồn");
  });
});
```

- [ ] **Bước 2: Chạy để thấy nó đỏ**

Chạy: `npx vitest run tests/export-sources.test.ts`
Kỳ vọng: ĐỎ — kiểu `DocxMessage` chưa có `sources`, và bản xuất chưa in gì.

- [ ] **Bước 3: Sửa bộ dựng Word**

Thêm `sources?: MessageSource[] | null` vào `DocxMessage`. Sau phần dựng nội
dung của một tin nhắn assistant, nếu có nguồn thì thêm một đoạn văn:

```ts
// Nguồn đi CUỐI câu trả lời, cùng chỗ với trên màn hình. Chỉ tên miền, không
// in URL: link chuyển tiếp của Google dài và vô nghĩa khi đọc trên giấy.
if (message.sources?.length) {
  children.push(
    new Paragraph({
      children: [
        new TextRun({ text: "Nguồn: ", bold: true, font: DOCX_BODY_FONT }),
        new TextRun({ text: message.sources.map((s) => s.title).join(", "), font: DOCX_BODY_FONT }),
      ],
    })
  );
}
```

- [ ] **Bước 4: Chạy lại phần Word, phải xanh**

Chạy: `npx vitest run tests/export-sources.test.ts` → XANH.

- [ ] **Bước 5: Làm điều tương tự cho PDF**

Thêm `sources` vào `PdfMessage` và dựng một `<Text>` tương ứng ở cuối tin nhắn
assistant. **Không** chia sẻ hàm dựng với bản Word — hai bộ dựng cố ý tách rời
(AGENTS.md). Thêm một bài test dùng `tests/pdf-*.test.ts` làm mẫu để kiểm chuỗi
"giavang.org" có mặt trong PDF sinh ra.

- [ ] **Bước 6: Nối hai route xuất tài liệu**

Trong cả hai route, chỗ ánh xạ hàng database sang message của bộ dựng, thêm
`sources: row.sources`. Thiếu bước này thì bộ dựng đúng mà bản xuất vẫn trống —
đúng loại lỗi "mối nối" đã ghi trong AGENTS.md ở vụ `attachmentSizes`.

- [ ] **Bước 7: Phá và commit**

Phá: bỏ `sources: row.sources` ở route → bài test route (nếu có) phải đỏ; nếu
không có bài nào đỏ thì viết thêm một bài phủ mối nối đó.

```bash
npm test; echo "EXIT=$?"
git add src/lib/pdf src/lib/docx src/app/api/chat tests/
git commit -m "Đưa nguồn vào bản xuất PDF và Word"
```

---

### Task 7: Ghi luật lại và chốt phần chưa làm

**Tệp:**
- Sửa: `AGENTS.md`
- Sửa: `docs/superpowers/specs/2026-08-31-tim-kiem-web-design.md` (đánh dấu đã
  triển khai)

- [ ] **Bước 1: Thêm mục vào AGENTS.md**

Viết một mục mới, đặt sau phần "Attachments live in Storage":

```markdown
# Web search grounding

- `google.tools.googleSearch({})` is enabled unconditionally in `src/app/api/chat/route.ts`; the model decides when to search. The tool name MUST be `google_search` — the provider requires it.
- `sendSources: true` in `toUIMessageStream` is **not optional**. It defaults to false, and without it the model still searches, the answer is still current, but no source ever reaches the client — no error, no warning, nothing red. `tests/chat-route-sources.test.ts` exists to fail when that line is removed.
- Sources ride the normal message pipeline as `source-url` parts; there is no separate channel. `messageSources()` (`src/lib/message-sources.ts`) turns them into rows and is the only place that decides what gets stored.
- `messages.sources` is NULL when a turn had no sources — never an empty array.
- The `url` in a source is Google's redirect (`vertexaisearch.cloud.google.com/...`), never the origin site. The chip label is `title`, which Google fills with the domain.
- `searchEntryPoint` (Google's "Search suggestions" HTML) is **not displayed yet**. Google's Grounding terms require showing it. This is a BLOCKING item before any public deploy — see the deploy checklist.
- Quota: search does not add a model call, so `rate-limit.ts` is unchanged. Google meters grounding separately. If that quota runs out first, the symptom is a 429 only on questions that need lookup, and `model-cooldown.ts` will misread it as "this model is broken" and ban it. Watch for that.
```

- [ ] **Bước 2: Chạy toàn bộ lần cuối**

```bash
npm test; echo "EXIT=$?"
npx tsc --noEmit; echo "EXIT=$?"
npm run lint; echo "EXIT=$?"
npm run build; echo "EXIT=$?"
```

Cả bốn phải là 0. Đọc **exit code**, không nhìn dòng cuối của output.

- [ ] **Bước 3: Chạy migration lên Supabase**

```bash
npx drizzle-kit migrate
```

Rồi kiểm lại bằng một truy vấn đọc rằng cột `sources` đã có trên bảng
`messages`. Đây là bước đã từng bị quên và làm app 500 toàn bộ một lần.

- [ ] **Bước 4: Đo lại chuỗi model đầu ngày**

Hạn mức ngày reset rồi thì chạy lại phép đo ở spec: gọi
`google.tools.googleSearch({})` trên **cả sáu** model trong `MODEL_TIERS`, ghi
lại model nào hỗ trợ. Nếu có model không hỗ trợ, ghi vào `models.ts` và cân
nhắc bỏ nó khỏi chuỗi — để nguyên thì `model-cooldown` sẽ cấm nó vì một lý do
sai.

- [ ] **Bước 5: Commit**

```bash
git add AGENTS.md docs/
git commit -m "Ghi luật của phần tìm kiếm web"
```

---

## Tự soi lại kế hoạch

Đối chiếu với spec:

| Mục spec | Task |
|---|---|
| 1. Bật tìm kiếm | 2 |
| 2. Nguồn đi theo đường ống sẵn có | 2 |
| 3. Lưu (cột, ghi, đọc lại, chia sẻ) | 1, 2, 3, 5 |
| 4. Hiện bằng chip | 4 |
| 5. Bản xuất PDF/Word | 6 |
| 6. Hạn mức | 7 bước 4 (đo lại chuỗi model) |
| 7. `searchEntryPoint` chưa làm | 7 bước 1 (ghi thành mục chặn) |
| Bảng test trong spec | 1, 2, 3, 4, 5, 6 — đủ cả năm tầng |

Kiểu dùng xuyên suốt: `MessageSource = { url: string; title: string }` khai ở
Task 1, dùng nguyên tên đó ở Task 2, 3, 5, 6. Hàm `messageSources()` khai ở Task
2, không task nào khác gọi nó.
