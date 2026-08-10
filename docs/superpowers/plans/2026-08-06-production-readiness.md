# Production Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Đưa NovaChat AI lên mức deploy được cho người thật dùng — bịt lỗ hổng RLS, chặn lạm dụng API, ngừng làm mất tin nhắn, và chuyển tệp đính kèm ra khỏi database.

**Architecture:** Bốn thay đổi độc lập theo thứ tự phụ thuộc. RLS và whitelist model là hai thay đổi nhỏ, khép kín. Tầng lưu tin nhắn chuyển từ "xoá sạch rồi ghi lại" sang ghi tăng dần, kéo theo một thay đổi kiểu khoá chính. Tệp đính kèm chuyển từ data URL trong Postgres sang Supabase Storage với signed URL. Rate limit dùng một bảng đếm trên Postgres, không thêm dịch vụ ngoài.

**Tech Stack:** Next.js 16.2.6 (App Router), React 19, Drizzle ORM 0.45 + `postgres`, Supabase (`@supabase/ssr`, Storage), Vercel AI SDK `ai` v6 + `@ai-sdk/google`.

**Spec:** [docs/superpowers/specs/2026-08-06-production-readiness-design.md](../specs/2026-08-06-production-readiness-design.md)

## Global Constraints

- **Không thêm dependency mới.** Mọi thứ trong plan này làm được bằng các gói đã cài. Nếu một task có vẻ cần gói mới, dừng lại và hỏi.
- **Không thêm dịch vụ ngoài Supabase.** Không Redis, không Upstash.
- **Database chỉ chứa dữ liệu test** — migration được phép xoá dữ liệu, không cần backfill.
- **Không thêm test framework trong đợt này.** Mỗi task có bước xác minh thủ công cụ thể, phải chạy thật và phải thấy đúng kết quả ghi trong bước đó trước khi commit.
- **Mọi route/action chạm vào chat phải kiểm quyền sở hữu** bằng `eq(chats.userId, user.id)` — quy tắc có sẵn trong `AGENTS.md`.
- **Comment trong code viết bằng tiếng Việt**, theo đúng phong cách đang có trong codebase: giải thích *tại sao*, không mô tả lại *cái gì*.
- **`SUPABASE_SERVICE_ROLE_KEY` phải ở lại phía server.** Không import vào bất kỳ file nào có `"use client"`.
- **Mỗi task kết thúc bằng một commit.** Thông điệp commit viết bằng tiếng Anh, thể mệnh lệnh, mô tả hành vi thay đổi chứ không mô tả file nào bị sửa.

## Lệnh dùng chung

```bash
npm run dev
```

```bash
npx drizzle-kit generate
```

```bash
npx drizzle-kit migrate
```

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

---

## Task 1: Whitelist model Gemini

Hiện `api/chat/route.ts:23` đọc thẳng `process.env.GEMINI_MODEL` không kiểm tra gì. Gõ sai tên model trong `.env` thì app chết ở runtime, và lỗi hiện ra ở client dưới dạng một câu báo lỗi chung chung.

Model mặc định hiện tại là `gemini-3.5-flash-lite`, và nó **chạy tốt** — đã xác nhận trong Google AI Studio. Giữ nguyên nó làm mặc định.

> **Cảnh báo cho người thực thi:** union type `GoogleGenerativeAIModelId` trong `node_modules/@ai-sdk/google/dist/index.d.ts:14` **không phải** danh sách model được phép. Nó kết thúc bằng `(string & {})` nên nhận mọi chuỗi, và nó thiếu những model có thật đang chạy được — `gemini-3.5-flash-lite` là một ví dụ. Provider chỉ truyền chuỗi id thẳng vào URL gọi API. **Đừng lọc whitelist theo union type đó**, sẽ loại nhầm model đang dùng. Nguồn đúng là danh sách model trong Google AI Studio của chủ dự án.

**Files:**
- Create: `src/lib/models.ts`
- Modify: `src/app/api/chat/route.ts:23`
- Modify: `.env.example:14-15`

**Interfaces:**
- Consumes: không có (task đầu tiên, độc lập)
- Produces: `AVAILABLE_MODELS: readonly { id: string; label: string }[]`, `DEFAULT_MODEL_ID: ModelId`, `isValidModelId(id: string): id is ModelId`, `resolveModelId(id: string | null | undefined): ModelId` — sub-project "chọn model ở UI" sau này sẽ dùng lại `AVAILABLE_MODELS` ở phía client.

- [ ] **Step 1: Xác minh từng id thật sự gọi được**

Với mỗi id định đưa vào whitelist, đặt `GEMINI_MODEL=<id>` trong `.env.local`, khởi động lại `npm run dev`, gửi một tin nhắn, và xác nhận có trả lời. Lỗi `404 model not found` trong log terminal là dấu hiệu id sai.

Danh sách khởi điểm — đây là các model text-out thấy trong Google AI Studio của chủ dự án, cần xác nhận lại từng cái:

- `gemini-3.5-flash-lite` (mặc định hiện tại, đã biết là chạy được)
- `gemini-3.5-flash`
- `gemini-2.5-flash`
- `gemini-2.5-pro`

**Chỉ đưa vào `AVAILABLE_MODELS` những id đã tự tay gọi thành công.** Nếu một id nào đó hỏng, bỏ nó ra khỏi danh sách — đừng cố sửa cho nó chạy, đó không phải việc của task này.

Nếu có id trong AI Studio muốn thêm mà không nằm trong danh sách trên, cứ thêm — miễn là qua được bước gọi thử ở đây.

- [ ] **Step 2: Viết `src/lib/models.ts`**

Thay danh sách dưới đây bằng đúng những id đã xác minh ở Step 1, giữ nguyên cấu trúc:

```ts
/**
 * Danh sách model Gemini được phép dùng.
 *
 * Để riêng một file thay vì nhét hằng số vào route: phần chọn model ở giao diện
 * (sub-project sau) cần đúng danh sách này ở phía client, và hai bản sao lệch
 * nhau sẽ biểu hiện thành "chọn được model mà server lặng lẽ đổi sang cái khác".
 *
 * CHỈ thêm id đã tự tay gọi thử thành công. Kiểu `GoogleGenerativeAIModelId`
 * của @ai-sdk/google KHÔNG dùng để đối chiếu được: nó kết thúc bằng
 * `(string & {})` nên nhận mọi chuỗi, và nó thiếu cả những model đang chạy tốt
 * (`gemini-3.5-flash-lite` chẳng hạn). Nguồn đúng là Google AI Studio.
 */
export const AVAILABLE_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
] as const;

export type ModelId = (typeof AVAILABLE_MODELS)[number]["id"];

// Giữ đúng model đang chạy trước khi có whitelist — task này thêm lưới an toàn,
// không đổi model đang dùng.
export const DEFAULT_MODEL_ID: ModelId = "gemini-3.5-flash-lite";

export function isValidModelId(id: string): id is ModelId {
  return AVAILABLE_MODELS.some((model) => model.id === id);
}

/** Trả về id hợp lệ, hoặc model mặc định nếu id trống/sai. */
export function resolveModelId(id: string | null | undefined): ModelId {
  if (!id) return DEFAULT_MODEL_ID;
  return isValidModelId(id) ? id : DEFAULT_MODEL_ID;
}
```

- [ ] **Step 3: Dùng nó trong route**

Trong `src/app/api/chat/route.ts`, thay dòng 23:

```ts
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
```

bằng:

```ts
import { DEFAULT_MODEL_ID, isValidModelId, resolveModelId } from "@/lib/models";

// Cảnh báo một lần lúc nạp module, không phải mỗi request: env sai là lỗi cấu
// hình, cần thấy ngay khi khởi động chứ không phải lẫn trong log từng lượt chat.
if (process.env.GEMINI_MODEL && !isValidModelId(process.env.GEMINI_MODEL)) {
  console.warn(
    `GEMINI_MODEL="${process.env.GEMINI_MODEL}" không nằm trong danh sách model hợp lệ. ` +
      `Đang dùng "${DEFAULT_MODEL_ID}" thay thế.`
  );
}

const GEMINI_MODEL = resolveModelId(process.env.GEMINI_MODEL);
```

`GEMINI_MODEL` được dùng ở hai chỗ trong file (`generateChatTitle` và `streamText`) — cả hai giữ nguyên, không cần sửa.

- [ ] **Step 4: Cập nhật `.env.example`**

Thay hai dòng cuối bằng danh sách id thật (đúng những id trong `AVAILABLE_MODELS`):

```
# Model Gemini dùng cho chat. Bỏ trống hoặc điền sai -> tự dùng model mặc định
# và ghi cảnh báo ở log khởi động.
# Giá trị hợp lệ: gemini-3.5-flash-lite, gemini-3.5-flash, gemini-2.5-flash, gemini-2.5-pro
GEMINI_MODEL=gemini-3.5-flash-lite
```

- [ ] **Step 5: Xác minh**

Đặt `GEMINI_MODEL=khong-ton-tai` trong `.env.local`, chạy `npm run dev`.
Kỳ vọng: terminal in cảnh báo `GEMINI_MODEL="khong-ton-tai" không nằm trong danh sách...`, và gửi tin nhắn vẫn nhận được trả lời bình thường (chạy bằng model mặc định).

Xoá dòng đó khỏi `.env.local`, khởi động lại. Kỳ vọng: không có cảnh báo, chat chạy bình thường.

Chạy `npx tsc --noEmit` và `npm run lint`. Kỳ vọng: không lỗi mới.

- [ ] **Step 6: Commit**

```bash
git add src/lib/models.ts src/app/api/chat/route.ts .env.example && git commit -m "Fall back to a known-good model when GEMINI_MODEL is unset or wrong"
```

---

## Task 2: Bật RLS trên `chats` và `messages`

Hai bảng này được tạo bằng migration Drizzle nên RLS đang tắt. Supabase phơi mọi bảng schema `public` qua PostgREST, và anon key nằm trong bundle client — nghĩa là hiện tại ai cũng đọc và ghi được toàn bộ chat của mọi người mà không cần đi qua app.

**Files:**
- Modify: `drizzle.config.ts:11-18`
- Modify: `src/db/schema.ts`
- Create: `supabase/migrations/0003_*.sql` (do `drizzle-kit generate` sinh ra)

**Interfaces:**
- Consumes: không có
- Produces: RLS bật trên `chats` và `messages`. Task 9 tạo thêm bảng `rate_limits` và **cũng phải bật RLS** cho bảng đó theo đúng khuôn mẫu ở đây.

- [ ] **Step 1: Ghi lại bằng chứng lỗ hổng (chạy TRƯỚC khi sửa)**

Lấy `NEXT_PUBLIC_SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_ANON_KEY` từ `.env.local`, rồi chạy:

```bash
curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/chats?select=*" -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY"
```

Kỳ vọng **trước khi sửa**: trả về mảng JSON chứa các chat có thật. Đây là lỗ hổng. Lưu lại output để đối chiếu ở Step 5.

Nếu output đã là `[]` hoặc lỗi quyền, nghĩa là RLS đã được bật bằng tay ở đâu đó — dừng lại và báo, đừng đoán.

- [ ] **Step 2: Cấu hình drizzle-kit đừng đụng vào role của Supabase**

`authenticatedRole` và `anonRole` là role có sẵn do Supabase quản lý. Không khai báo điều này thì drizzle-kit sẽ sinh ra `CREATE ROLE authenticated` và migration sẽ hỏng.

Trong `drizzle.config.ts`, thêm khối `entities` vào `defineConfig`:

```ts
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./supabase/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
  // `authenticated`/`anon` là role có sẵn của Supabase. Không khai báo ở đây thì
  // drizzle-kit tưởng chúng là role của ta và sinh ra CREATE ROLE, làm hỏng migration.
  entities: {
    roles: { provider: "supabase" },
  },
});
```

- [ ] **Step 3: Thêm policy vào schema**

Trong `src/db/schema.ts`, thêm import:

```ts
import { pgPolicy } from "drizzle-orm/pg-core";
import { authenticatedRole } from "drizzle-orm/supabase";
import { sql } from "drizzle-orm";
```

Bảng `chats` hiện chưa có tham số thứ ba. Thêm vào:

```ts
export const chats = pgTable(
  "chats",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    title: text("title").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Drizzle kết nối bằng role `postgres` (có BYPASSRLS) nên app không đổi hành vi.
    // Policy ở đây bịt đường PostgREST — nơi anon key trong bundle client đang mở toang.
    pgPolicy("chats_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.userId} = auth.uid()`,
    }),
    pgPolicy("chats_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`${table.userId} = auth.uid()`,
    }),
    pgPolicy("chats_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.userId} = auth.uid()`,
      withCheck: sql`${table.userId} = auth.uid()`,
    }),
    pgPolicy("chats_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.userId} = auth.uid()`,
    }),
  ]
);
```

Bảng `messages` đã có tham số thứ ba chứa index — **thêm vào mảng đó, đừng thay thế nó**:

```ts
  (table) => [
    index("messages_chat_id_idx").on(table.chatId),
    // Quyền trên tin nhắn suy ra từ chat cha: không có cột user_id để so trực tiếp.
    pgPolicy("messages_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`EXISTS (SELECT 1 FROM chats WHERE chats.id = ${table.chatId} AND chats.user_id = auth.uid())`,
    }),
    pgPolicy("messages_insert_own", {
      for: "insert",
      to: authenticatedRole,
      withCheck: sql`EXISTS (SELECT 1 FROM chats WHERE chats.id = ${table.chatId} AND chats.user_id = auth.uid())`,
    }),
    pgPolicy("messages_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`EXISTS (SELECT 1 FROM chats WHERE chats.id = ${table.chatId} AND chats.user_id = auth.uid())`,
    }),
    pgPolicy("messages_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`EXISTS (SELECT 1 FROM chats WHERE chats.id = ${table.chatId} AND chats.user_id = auth.uid())`,
    }),
  ]
```

Cố ý **không viết policy nào cho role `anon`** — không policy nghĩa là không truy cập được gì.

- [ ] **Step 4: Sinh migration và ĐỌC nó trước khi chạy**

```bash
npx drizzle-kit generate
```

Mở file `supabase/migrations/0003_*.sql` vừa sinh ra và đọc kỹ. Phải thấy:
- `ALTER TABLE "chats" ENABLE ROW LEVEL SECURITY;` và câu tương tự cho `messages`
- tám câu `CREATE POLICY`

**Không được thấy** `CREATE ROLE`, `DROP ROLE`, hay bất kỳ câu nào đụng vào bảng `auth.users`. Nếu thấy, Step 2 chưa ăn — sửa `drizzle.config.ts`, xoá file migration vừa sinh, làm lại Step 4.

Khi SQL đã đúng:

```bash
npx drizzle-kit migrate
```

- [ ] **Step 5: Xác minh lỗ hổng đã bịt**

Chạy lại đúng lệnh `curl` ở Step 1.
Kỳ vọng: `[]` (mảng rỗng), thay vì danh sách chat như trước.

Thử cả đường ghi:

```bash
curl -s -X POST "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/chats" -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY" -H "Content-Type: application/json" -d '{"user_id":"00000000-0000-0000-0000-000000000000","title":"xam nhap"}'
```

Kỳ vọng: lỗi vi phạm RLS, không tạo được bản ghi.

Rồi mở app: đăng nhập, xem danh sách chat, mở một chat cũ, gửi tin nhắn mới, đổi tên, ghim, xoá. **Tất cả phải chạy y như trước** — Drizzle dùng role `postgres` nên không bị policy chặn. Nếu có thao tác nào hỏng, `DATABASE_URL` đang không dùng role `postgres`; dừng lại và báo.

- [ ] **Step 6: Commit**

```bash
git add drizzle.config.ts src/db/schema.ts supabase/migrations && git commit -m "Close the anon-key hole by enabling row level security on chats and messages"
```

---

## Task 3: Đổi `messages.id` sang `text`

Ghi tăng dần (Task 4) cần id phía client và id trong DB là một. Hiện client dùng id do AI SDK sinh (dạng chuỗi tự do), DB dùng `uuid` tự sinh — hai thế giới không đối chiếu được, nên mới phải xoá sạch rồi ghi lại.

**Files:**
- Modify: `src/db/schema.ts` (cột `id` của bảng `messages`)
- Create: `supabase/migrations/0004_*.sql`

**Interfaces:**
- Consumes: schema đã có policy từ Task 2
- Produces: `messages.id` kiểu `text`, khoá chính, **không có default** — mọi lệnh insert từ Task 4 trở đi bắt buộc phải truyền id.

- [ ] **Step 1: Sửa cột trong schema**

Trong `src/db/schema.ts`, trong `pgTable("messages", ...)`, thay:

```ts
    id: uuid("id").primaryKey().defaultRandom(),
```

bằng:

```ts
    // Id do CLIENT cung cấp — chính là id AI SDK gắn cho tin nhắn ở trình duyệt.
    // Dùng chung một id giữa hai bên là điều kiện để ghi tăng dần: nếu không,
    // việc "xoá mọi tin nhắn sau tin X" không có cách nào chỉ ra được tin X.
    // Không đặt defaultRandom(): thiếu id là lỗi lập trình, phải vỡ ra chứ đừng
    // lặng lẽ sinh một id mà client không hề biết.
    id: text("id").primaryKey(),
```

Nếu `uuid` không còn được dùng ở chỗ nào khác trong file thì bỏ khỏi import; kiểm bằng cách tìm `uuid(` trong file. (Bảng `chats` vẫn dùng `uuid` nên nhiều khả năng vẫn phải giữ.)

- [ ] **Step 2: Sinh migration**

```bash
npx drizzle-kit generate
```

drizzle-kit sẽ hỏi cách xử lý việc đổi kiểu cột. **Dữ liệu hiện tại là dữ liệu test, được phép xoá.** Nếu công cụ không tự sinh được câu lệnh đổi kiểu, sửa tay file SQL vừa sinh thành:

```sql
DELETE FROM "messages";
--> statement-breakpoint
ALTER TABLE "messages" ALTER COLUMN "id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "messages" ALTER COLUMN "id" SET DATA TYPE text;
```

- [ ] **Step 3: Chạy migration**

```bash
npx drizzle-kit migrate
```

- [ ] **Step 4: Xác minh**

```bash
npx tsc --noEmit
```

Kỳ vọng: **có lỗi kiểu** ở `src/app/api/chat/route.ts` tại chỗ `db.insert(dbMessages)` — vì các lệnh insert hiện tại không truyền `id`, mà cột giờ bắt buộc phải có. Đây là dấu hiệu đúng: Task 4 sẽ sửa. Ghi lại thông báo lỗi.

Mở app: danh sách chat vẫn còn (bảng `chats` không đụng tới), nhưng mở một chat thì trống tin nhắn. Đúng như dự kiến — dữ liệu test đã xoá.

**Chưa gửi tin nhắn mới ở bước này** — luồng ghi sẽ hỏng cho tới hết Task 4.

- [ ] **Step 5: Commit**

```bash
git add src/db/schema.ts supabase/migrations && git commit -m "Key messages on the client-supplied id so both sides name the same row"
```

---

## Task 4: Ghi tin nhắn tăng dần thay vì xoá rồi ghi lại

Đây là task lớn nhất. Cách hiện tại (`route.ts` `onFinish`, khoảng dòng 186-215) xoá toàn bộ tin nhắn của chat rồi ghi lại cả mảng client gửi lên.

**Files:**
- Modify: `src/app/api/chat/route.ts` (hàm `POST` và callback `onFinish`)

**Interfaces:**
- Consumes: `messages.id` kiểu `text` (Task 3); `GEMINI_MODEL` từ `resolveModelId` (Task 1)
- Produces: `persistAssistantMessage(...)` là hàm nội bộ trong route, không export. Task 5 thêm phần cắt nhánh vào cùng hàm `POST`. Task 7 đổi thân hàm `getMessageAttachments`.

- [ ] **Step 1: Ghi tin nhắn người dùng ngay khi nhận request**

Trong hàm `POST`, sau khối kiểm quyền sở hữu chat (`if (chatSession.length === 0) ...`) và **trước** `const lastUserMessage = ...` hiện có, thêm:

```ts
    const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
    const lastUserMessageText = getMessageText(lastUserMessage);

    // Ghi câu hỏi vào DB NGAY, trước khi gọi model. Trước đây mọi thứ chỉ chạm
    // DB khi stream kết thúc, nên đóng tab giữa chừng là mất cả câu hỏi.
    //
    // Dùng upsert chứ không phải insert: khi người dùng sửa một tin nhắn cũ,
    // client gửi lại đúng id đó kèm nội dung mới.
    if (lastUserMessage) {
      const attachments = getMessageAttachments(lastUserMessage);
      await db
        .insert(dbMessages)
        .values({
          id: lastUserMessage.id,
          chatId,
          role: "user",
          content: lastUserMessageText,
          attachments,
        })
        .onConflictDoUpdate({
          target: dbMessages.id,
          set: { content: lastUserMessageText, attachments },
          // BẮT BUỘC. Không có mệnh đề này, một client cố tình có thể gửi id của
          // tin nhắn thuộc chat NGƯỜI KHÁC và ghi đè nội dung tin nhắn đó — quyền
          // sở hữu đã kiểm ở trên chỉ chứng minh họ sở hữu `chatId`, không chứng
          // minh gì về cái id họ tự khai.
          setWhere: eq(dbMessages.chatId, chatId),
        });
    }
```

Kiểm tên tham số: Drizzle 0.45 dùng `setWhere` cho điều kiện trên `DO UPDATE`. Nếu `npx tsc --noEmit` báo không có thuộc tính đó, tra kiểu của `onConflictDoUpdate` trong `node_modules/drizzle-orm/pg-core/query-builders/insert.d.ts` và dùng đúng tên có thật — **không được bỏ mệnh đề này đi.**

Xoá hai dòng khai báo `lastUserMessage` / `lastUserMessageText` cũ nằm phía dưới để không khai báo trùng.

- [ ] **Step 2: Ấn định id cho câu trả lời trước khi stream**

Ngay sau khối vừa thêm:

```ts
    // Id của câu trả lời phải biết trước khi stream bắt đầu, vì cả DB lẫn client
    // đều phải gọi nó bằng cùng một tên. `generateMessageId` ở dưới ép AI SDK
    // dùng đúng id này thay vì tự sinh một cái khác.
    const assistantMessageId = crypto.randomUUID();

    // Gom chữ theo từng chunk. KHÔNG dùng `steps` của onAbort cho việc này:
    // theo định nghĩa của SDK nó chỉ chứa các bước ĐÃ HOÀN TẤT, nên khi người
    // dùng bấm Dừng giữa bước đầu tiên — trường hợp phổ biến nhất — mảng đó rỗng
    // và ta mất sạch phần chữ đã hiện trên màn hình.
    let streamedText = "";
```

- [ ] **Step 3: Tách hàm ghi câu trả lời**

Vẫn trong `POST`, ngay sau các khai báo trên:

```ts
    // Dùng chung cho onFinish và onAbort để hai đường không bao giờ ghi khác kiểu.
    const persistAssistantMessage = async (text: string) => {
      if (!text) return;
      await db
        .insert(dbMessages)
        .values({
          id: assistantMessageId,
          chatId,
          role: "assistant",
          content: text,
          attachments: null,
        })
        .onConflictDoUpdate({
          target: dbMessages.id,
          set: { content: text },
        });
    };
```

- [ ] **Step 4: Thay callback trong `streamText`**

Trong lời gọi `streamText`, giữ nguyên `model`, `maxRetries`, `messages`, `system`. Thay toàn bộ `onFinish` hiện tại bằng ba callback sau:

```ts
      onChunk: ({ chunk }) => {
        if (chunk.type === "text-delta") streamedText += chunk.text;
      },
      onAbort: async () => {
        // Bấm Dừng hoặc đóng tab: giữ lại phần đã sinh được thay vì vứt đi.
        try {
          await persistAssistantMessage(streamedText);
        } catch (dbError) {
          console.error("Không lưu được câu trả lời dở:", dbError);
        }
      },
      onFinish: async ({ text }) => {
        try {
          await persistAssistantMessage(text);

          // Đặt tên cho đoạn chat, CHỈ khi tên vẫn còn là mặc định — nghĩa là chạy
          // đúng một lần cho lượt trao đổi đầu tiên, và không bao giờ ghi đè tên
          // người dùng đã tự đổi.
          const currentChat = chatSession[0];
          if (currentChat && currentChat.title === "Cuộc trò chuyện mới" && lastUserMessageText) {
            const newTitle = await generateChatTitle(lastUserMessageText, text);
            await db.update(chats).set({ title: newTitle }).where(eq(chats.id, chatId));
          }
        } catch (dbError) {
          console.error("Error saving chat messages:", dbError);
        }
      },
```

Toàn bộ khối `db.transaction` xoá-rồi-ghi-lại biến mất, kèm theo cả comment `NOTE: this delete-then-reinsert is last-writer-wins...` phía trên nó — vấn đề đó không còn nữa.

- [ ] **Step 5: Ép AI SDK dùng đúng id đã ấn định**

Ở cuối hàm, sửa lời gọi `toUIMessageStream`:

```ts
    return createUIMessageStreamResponse({
      stream: result.toUIMessageStream({
        originalMessages: messages,
        generateMessageId: () => assistantMessageId,
      }),
      headers: {
```

Giữ nguyên toàn bộ khối `headers` và các comment trong đó.

- [ ] **Step 6: Dọn phần đã chết**

Hàm `isValidRole` và hằng `VALID_ROLES` (khoảng dòng 25-30) chỉ phục vụ vòng lặp ghi lại vừa bị xoá. Tìm `isValidRole` trong file; nếu không còn chỗ dùng, xoá cả hai.

Tương tự, kiểm `truncateAtWord` và `generateChatTitle` vẫn còn được dùng (chúng còn) — giữ nguyên.

- [ ] **Step 7: Xác minh**

```bash
npx tsc --noEmit
```

Kỳ vọng: sạch lỗi (lỗi từ Task 3 Step 4 đã được sửa xong).

Chạy `npm run dev` rồi kiểm bằng tay từng mục:

1. **Chat bình thường** — tạo chat mới, gửi tin nhắn, nhận trả lời. Refresh trang: cả câu hỏi lẫn câu trả lời còn nguyên, không nhân đôi.
2. **Không mất dữ liệu khi đóng giữa chừng** — gửi một câu hỏi dài ("viết cho tôi một bài luận 1000 từ về lịch sử Việt Nam"), đợi vài chữ hiện ra rồi bấm nút Dừng. Refresh trang. Kỳ vọng: câu hỏi còn, và câu trả lời dở còn đúng phần đã hiện. Đây là bug chính mà task này đi sửa — trước khi sửa thì refresh sẽ mất cả hai.
3. **Nhiều lượt** — gửi tiếp 3-4 tin nhắn trong cùng chat. Refresh. Thứ tự phải đúng, không thiếu, không trùng.
4. **Đặt tên chat** — chat mới phải được đặt tên sau lượt đầu (sidebar đổi từ "Cuộc trò chuyện mới").
5. **Hai tab** — mở cùng một chat ở hai tab. Gửi tin ở tab B, rồi gửi tin ở tab A (đang cũ). Refresh cả hai. Kỳ vọng: **không tin nhắn nào bị mất** — trước khi sửa, tab A sẽ xoá sạch những gì tab B vừa ghi.

Sửa tin nhắn và tạo lại phản hồi **vẫn còn hỏng ở bước này** (sẽ để lại tin nhắn cũ trong DB) — Task 5 lo phần đó. Đừng kiểm hai thứ này ở đây.

- [ ] **Step 8: Commit**

```bash
git add src/app/api/chat/route.ts && git commit -m "Save each message as it arrives instead of rewriting the whole chat"
```

---

## Task 5: Cắt nhánh khi sửa tin nhắn hoặc tạo lại phản hồi

Sau Task 4, sửa một tin nhắn cũ hoặc tạo lại một câu trả lời sẽ ghi bản mới nhưng **để nguyên bản cũ** trong DB — refresh sẽ thấy cả hai.

**Files:**
- Modify: `src/app/api/chat/route.ts` (đọc thêm một trường từ body, xoá phần đuôi)
- Modify: `src/components/chat/chat-client.tsx:130-155` (`handleEditMessage`, `handleRegenerate`)

**Interfaces:**
- Consumes: `persistAssistantMessage` và luồng ghi tăng dần từ Task 4
- Produces: body của request `/api/chat` nhận thêm trường tuỳ chọn `truncateAfterMessageId?: string`

- [ ] **Step 1: Nhận và xử lý tín hiệu cắt nhánh ở server**

Trong `src/app/api/chat/route.ts`, sửa dòng đọc body:

```ts
    const {
      messages,
      chatId,
      truncateAfterMessageId,
    }: { messages?: UIMessage[]; chatId?: string; truncateAfterMessageId?: string } =
      await req.json();
```

Rồi ngay **trước** khối ghi tin nhắn người dùng (Task 4 Step 1), thêm:

```ts
    // Sửa tin nhắn / tạo lại phản hồi: bỏ phần đuôi đã bị thay thế.
    //
    // Client phải nói rõ điểm cắt. Cách suy ngầm — "xoá mọi dòng trong DB không
    // có trong mảng client gửi lên" — nhìn thì gọn hơn nhưng dựng lại đúng cái
    // bug vừa sửa ở Task 4: một tab đang mở bản cũ sẽ quét sạch tin nhắn của tab
    // kia. Lượt gửi bình thường không mang trường này và không xoá gì cả.
    if (truncateAfterMessageId) {
      const [anchor] = await db
        .select({ createdAt: dbMessages.createdAt })
        .from(dbMessages)
        .where(and(eq(dbMessages.id, truncateAfterMessageId), eq(dbMessages.chatId, chatId)))
        .limit(1);

      // Không tìm thấy mốc thì KHÔNG xoá gì. Id do client gửi lên là dữ liệu
      // không đáng tin; xoá theo một mốc không xác định được là cách nhanh nhất
      // để mất dữ liệu thật.
      if (anchor) {
        await db
          .delete(dbMessages)
          .where(and(eq(dbMessages.chatId, chatId), gt(dbMessages.createdAt, anchor.createdAt)));
      }
    }
```

Thêm `gt` vào import từ `drizzle-orm` (dòng import hiện là `import { and, eq } from "drizzle-orm";`).

- [ ] **Step 2: Gửi tín hiệu khi sửa tin nhắn**

Trong `src/components/chat/chat-client.tsx`, thay `handleEditMessage`:

```ts
  const handleEditMessage = useCallback(
    (messageId: string, text: string) => {
      if (isLoadingRef.current) return;
      const target = messagesRef.current.find((m) => m.id === messageId);
      const existingFileParts = target?.parts.filter(isFileUIPart) ?? [];
      // Giữ lại chính tin nhắn vừa sửa, bỏ mọi thứ sau nó.
      const options = { body: { truncateAfterMessageId: messageId } };
      if (existingFileParts.length > 0) {
        sendMessage({ text, files: existingFileParts, messageId }, options);
      } else {
        sendMessage({ text, messageId }, options);
      }
    },
    [sendMessage]
  );
```

- [ ] **Step 3: Gửi tín hiệu khi tạo lại phản hồi**

Thay `handleRegenerate` trong cùng file:

```ts
  const handleRegenerate = useCallback(
    (messageId: string) => {
      // `messageId` ở đây là câu TRẢ LỜI sắp bị thay. Mốc giữ lại phải là tin
      // nhắn ngay trước nó, nếu không câu hỏi cũng bị xoá theo.
      const index = messagesRef.current.findIndex((m) => m.id === messageId);
      const previous = index > 0 ? messagesRef.current[index - 1] : undefined;
      regenerate(
        previous?.id
          ? { messageId, body: { truncateAfterMessageId: previous.id } }
          : { messageId }
      );
    },
    [regenerate]
  );
```

Kiểm tra `regenerate` nhận `body` ở đâu: xem kiểu `ChatRequestOptions` trong `node_modules/ai/dist/index.d.ts`. Nếu `body` phải nằm ở tham số **thứ hai** chứ không nằm chung object, sửa thành `regenerate({ messageId }, { body: { truncateAfterMessageId: previous.id } })`. Dùng đúng dạng mà kiểu cho phép — `npx tsc --noEmit` sẽ chỉ ra.

- [ ] **Step 4: Xác minh**

Chạy `npx tsc --noEmit`, kỳ vọng sạch.

Chạy `npm run dev` và kiểm bằng tay:

1. **Sửa tin nhắn** — chat có 3 lượt trao đổi. Sửa tin nhắn người dùng thứ nhất, gửi lại. Kỳ vọng: hai lượt sau biến mất, câu trả lời mới hiện ra. **Refresh trang** — trạng thái phải đúng y như vậy, không có tin nhắn cũ sống lại.
2. **Tạo lại phản hồi** — bấm nút tạo lại ở câu trả lời cuối. Kỳ vọng: câu trả lời được thay. **Refresh** — chỉ còn một câu trả lời, và câu hỏi ngay trước nó **vẫn còn**.
3. **Sửa tin nhắn có tệp đính kèm** — gửi một tin kèm ảnh, sửa lại phần chữ. Ảnh phải còn nguyên sau khi refresh.
4. **Lượt gửi bình thường không xoá gì** — gửi thêm một tin mới vào chat cũ, refresh, mọi tin nhắn cũ còn nguyên.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/chat/route.ts src/components/chat/chat-client.tsx && git commit -m "Drop the replaced tail when a message is edited or a reply regenerated"
```

---

## Task 6: Bucket Storage và policy

Chuẩn bị hạ tầng cho Task 7. Chưa đụng vào luồng đính kèm.

**Files:**
- Create: `supabase/migrations/0005_attachment_storage.sql` (viết tay, không do drizzle-kit sinh)

**Interfaces:**
- Consumes: không có
- Produces: bucket riêng tư tên `chat-attachments`, policy trên `storage.objects` cho phép mỗi người dùng đọc/ghi/xoá đúng thư mục `{user_id}/…` của mình. Task 7 và Task 8 dùng đúng tên bucket này.

- [ ] **Step 1: Viết migration**

Tạo `supabase/migrations/0005_attachment_storage.sql`:

```sql
-- Bucket riêng tư cho tệp đính kèm. `public = false` nên mọi lượt đọc đều phải
-- qua signed URL do server phát hành.
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-attachments', 'chat-attachments', false)
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
-- Quyền dựa trên thư mục cấp một của đường dẫn, tức `{user_id}/...`.
CREATE POLICY "chat_attachments_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);
--> statement-breakpoint
CREATE POLICY "chat_attachments_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'chat-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);
--> statement-breakpoint
CREATE POLICY "chat_attachments_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'chat-attachments' AND auth.uid()::text = (storage.foldername(name))[1]);
```

- [ ] **Step 2: Ghi migration vào journal của drizzle**

drizzle-kit chỉ chạy những migration có trong `supabase/migrations/meta/_journal.json`. Mở file đó, xem mục cuối cùng để nắm định dạng, rồi thêm một mục mới nối tiếp: `idx` tăng thêm 1, `tag` đúng bằng tên file không có đuôi `.sql` (`0005_attachment_storage`), `when` là timestamp hiện tại theo mili-giây, các trường còn lại sao y mục trước.

- [ ] **Step 3: Chạy và xác minh**

```bash
npx drizzle-kit migrate
```

Mở Supabase Dashboard → Storage. Kỳ vọng: thấy bucket `chat-attachments`, đánh dấu private.

Vào Dashboard → Storage → Policies. Kỳ vọng: thấy ba policy vừa tạo.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations && git commit -m "Add a private bucket for chat attachments, scoped per user"
```

---

## Task 7: Chuyển tệp đính kèm từ data URL sang Storage

Hiện tệp được nhúng vào tin nhắn dưới dạng data URL. Ngoài chuyện phình DB, **cách này hỏng sẵn trên Vercel**: route handler giới hạn body 4.5MB còn một tệp 5MB mã hoá base64 thành ~6.7MB.

**Files:**
- Modify: `src/lib/attachments.ts` (kiểu dữ liệu và hàm kiểm URL)
- Create: `src/lib/attachment-upload.ts` (upload phía client)
- Modify: `src/db/schema.ts` (kiểu `MessageAttachment`)
- Modify: `src/components/chat/chat-client.tsx` (`fileToFileUIPart` → upload)
- Modify: `src/app/api/chat/route.ts` (`getMessageAttachments`)
- Modify: `src/app/chat/actions.ts` (`getChatMessages` phát signed URL)
- Create: `supabase/migrations/0006_*.sql`

**Interfaces:**
- Consumes: bucket `chat-attachments` và policy từ Task 6; luồng ghi tăng dần từ Task 4
- Produces: `MessageAttachment` đổi từ `{ mediaType, filename?, url }` sang `{ mediaType, filename?, path, size }`; `uploadAttachment(file: File, chatId: string): Promise<FileUIPart>`; `storagePathFromSignedUrl(url: string): string | null`

- [ ] **Step 1: Đổi kiểu `MessageAttachment`**

Trong `src/db/schema.ts`:

```ts
export type MessageAttachment = {
  mediaType: string;
  filename?: string;
  /** Đường dẫn trong bucket `chat-attachments`, KHÔNG phải URL. */
  path: string;
};
```

Không có trường `size`: `FileUIPart` của AI SDK không mang dung lượng, nên server chẳng có nguồn nào để điền — một cột luôn bằng 0 chỉ gây hiểu nhầm. Cần dung lượng thì hỏi Storage.

Cố ý không lưu URL: signed URL có hạn dùng, lưu vào DB là lưu một thứ sẽ hết hạn.

- [ ] **Step 2: Sinh migration xoá dữ liệu đính kèm cũ**

```bash
npx drizzle-kit generate
```

Kiểu của cột `jsonb` không đổi ở tầng SQL nên drizzle-kit nhiều khả năng báo "no changes". Trong trường hợp đó, tạo tay `supabase/migrations/0006_reset_attachments.sql`:

```sql
-- Dạng dữ liệu trong cột đổi từ data URL sang đường dẫn Storage. Không backfill:
-- đây là dữ liệu test, và data URL cũ không có tệp tương ứng trên Storage.
UPDATE "messages" SET "attachments" = NULL WHERE "attachments" IS NOT NULL;
```

rồi thêm vào `_journal.json` theo đúng cách đã làm ở Task 6 Step 2, và chạy `npx drizzle-kit migrate`.

- [ ] **Step 3: Sửa `src/lib/attachments.ts`**

Giữ nguyên `ACCEPTED_FILE_TYPES`, `MAX_FILE_BYTES`, `MAX_FILES`, `isAcceptedFileType`, `isImageType`, `FILE_ACCEPT_ATTR`.

Thay `SAFE_URL_PATTERN` và `isSafeAttachmentUrl` bằng:

```ts
/**
 * Nơi duy nhất tệp đính kèm được phép nằm.
 *
 * Trước đây chỉ nhận `data:` URL vì tệp nằm thẳng trong tin nhắn. Giờ tệp ở
 * Supabase Storage nên phải nhận URL http(s) — nhưng CHỈ của đúng một host, lấy
 * từ biến môi trường. Vẫn là allowlist một phần tử, vẫn chặn SSRF: không có host
 * nào khác lọt qua được, kể cả địa chỉ nội bộ.
 */
const STORAGE_BUCKET = "chat-attachments";

function getSupabaseHost(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).host;
  } catch {
    return null;
  }
}

export function isSafeAttachmentUrl(url: string): boolean {
  const host = getSupabaseHost();
  if (!host) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (parsed.host !== host) return false;
    return parsed.pathname.includes(`/${STORAGE_BUCKET}/`);
  } catch {
    return false;
  }
}

/**
 * Lấy lại đường dẫn trong bucket từ một signed URL, để lưu vào DB.
 * Dạng URL của Supabase: `/storage/v1/object/sign/<bucket>/<path...>?token=...`
 */
export function storagePathFromSignedUrl(url: string): string | null {
  if (!isSafeAttachmentUrl(url)) return null;
  const marker = `/${STORAGE_BUCKET}/`;
  const index = new URL(url).pathname.indexOf(marker);
  if (index === -1) return null;
  return decodeURIComponent(new URL(url).pathname.slice(index + marker.length));
}

export { STORAGE_BUCKET };
```

Xoá hẳn khối ghi chú "LƯU Ý VỀ DUNG LƯỢNG" ở cuối file — nó mô tả cách làm cũ và giờ đã sai. Thay bằng:

```ts
/**
 * Tệp nằm ở Supabase Storage, bucket riêng tư `chat-attachments`, đường dẫn
 * `{user_id}/{chat_id}/{uuid}-{filename}`. Trong DB chỉ lưu đường dẫn; signed URL
 * được phát hành lúc đọc và có hạn dùng.
 *
 * Upload đi THẲNG từ trình duyệt lên Storage, không qua Next.js — route handler
 * trên Vercel giới hạn body 4.5MB, mà cách cũ (nhúng data URL vào request) làm
 * một tệp 5MB phình thành ~6.7MB base64 và bị chặn.
 */
```

- [ ] **Step 4: Viết `src/lib/attachment-upload.ts`**

```ts
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET } from "@/lib/attachments";
import type { FileUIPart } from "ai";

/** Bỏ ký tự có thể phá đường dẫn Storage, giữ lại phần đuôi tệp. */
function safeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
}

/**
 * Đưa một tệp lên Storage rồi trả về phần đính kèm để gắn vào tin nhắn.
 *
 * Đường dẫn KHÔNG chứa id tin nhắn: id đó do AI SDK sinh lúc `sendMessage`, tức
 * là sau khi upload đã xong. Một uuid cho mỗi tệp là đủ tránh trùng tên, và việc
 * dọn rác vẫn xoá theo thư mục `{user_id}/{chat_id}/`.
 */
export async function uploadAttachment(file: File, chatId: string): Promise<FileUIPart> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Chưa đăng nhập");

  const path = `${user.id}/${chatId}/${crypto.randomUUID()}-${safeFilename(file.name)}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw new Error(`Không tải được tệp lên: ${uploadError.message}`);

  // Model cần một URL tải được. Hạn 1 giờ là quá đủ cho một lượt chat.
  const { data, error: signError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (signError || !data) throw new Error("Không tạo được đường dẫn tệp");

  return {
    type: "file",
    mediaType: file.type,
    filename: file.name,
    url: data.signedUrl,
  };
}
```

- [ ] **Step 5: Dùng nó trong `chat-client.tsx`**

Xoá hẳn hàm `fileToFileUIPart` (dùng `FileReader` để tạo data URL). Thay import:

```ts
import { uploadAttachment } from "@/lib/attachment-upload";
```

Trong `submitText`, thay dòng tạo parts:

```ts
        const parts = await Promise.all(filesToSend.map(fileToFileUIPart));
```

bằng:

```ts
        let parts;
        try {
          parts = await Promise.all(filesToSend.map((file) => uploadAttachment(file, chatId)));
        } catch (uploadError) {
          // Upload đi qua mạng nên hỏng được, khác hẳn `FileReader` trước đây vốn
          // chỉ đọc trong bộ nhớ. Trả lại chữ và tệp đã chọn: bắt người dùng gõ
          // lại cả câu hỏi chỉ vì rớt mạng là cách chắc chắn làm họ bực.
          setInput(trimmedText);
          setPendingFiles(filesToSend);
          alert(uploadError instanceof Error ? uploadError.message : "Không tải được tệp lên.");
          return;
        }
```

Dùng `alert` cho đồng bộ với cách `chat-input.tsx` đang báo lỗi tệp — đổi sang toast là việc của sub-project nợ kỹ thuật, không phải ở đây.

- [ ] **Step 6: Sửa `getMessageAttachments` ở server**

Trong `src/app/api/chat/route.ts`, sửa import và thân hàm:

```ts
import { isSafeAttachmentUrl, storagePathFromSignedUrl } from "@/lib/attachments";
```

```ts
function getMessageAttachments(message: UIMessage): MessageAttachment[] | null {
  const fileParts = message.parts.filter(isFileUIPart).filter((part) => isSafeAttachmentUrl(part.url));
  if (fileParts.length === 0) return null;

  // Lưu ĐƯỜNG DẪN, không lưu signed URL — signed URL hết hạn sau một giờ.
  const attachments = fileParts
    .map((part) => {
      const path = storagePathFromSignedUrl(part.url);
      if (!path) return null;
      return { mediaType: part.mediaType, filename: part.filename, path };
    })
    .filter((att): att is MessageAttachment => att !== null);

  return attachments.length > 0 ? attachments : null;
}
```

- [ ] **Step 7: Phát signed URL khi đọc tin nhắn**

Trong `src/app/chat/actions.ts`, hàm `getChatMessages` hiện trả thẳng kết quả truy vấn. Sau khi lấy `rows`, thêm bước ký URL cho những tin nhắn có đính kèm:

```ts
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.createdAt));

  // Trong DB chỉ có đường dẫn. Client cần URL tải được, nên ký ở đây — một lượt
  // gọi cho tất cả tệp của cả đoạn chat, không phải mỗi tệp một lượt.
  const allPaths = rows.flatMap((row) => (row.attachments ?? []).map((att) => att.path));
  if (allPaths.length === 0) return rows;

  const supabase = await createClient();
  const { data: signed } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrls(allPaths, 60 * 60);

  const urlByPath = new Map((signed ?? []).map((item) => [item.path, item.signedUrl]));

  return rows.map((row) =>
    row.attachments
      ? {
          ...row,
          attachments: row.attachments.map((att) => ({ ...att, url: urlByPath.get(att.path) ?? "" })),
        }
      : row
  );
```

Thêm `import { STORAGE_BUCKET } from "@/lib/attachments";` vào đầu file. Nếu `createSignedUrls` trả `path` khác dạng đã truyền vào (ví dụ thiếu/thừa tiền tố), sửa cách dựng `Map` cho khớp — kiểm bằng `console.log(signed)` một lần rồi bỏ.

Kiểu trả về giờ có thêm `url` trên mỗi attachment; `chat-client.tsx` đã đọc `att.url` khi dựng `initialUIMessages` nên không cần sửa thêm. Nếu TypeScript báo lỗi kiểu ở đó, khai báo kiểu trả về của `getChatMessages` cho tường minh thay vì ép kiểu.

- [ ] **Step 8: Xác minh**

```bash
npx tsc --noEmit
```

Kỳ vọng: sạch.

Chạy `npm run dev` và kiểm bằng tay:

1. **Gửi ảnh** — đính kèm một ảnh, gửi kèm câu hỏi "trong ảnh có gì". Model phải trả lời đúng nội dung ảnh — chứng tỏ nó tải được signed URL.
2. **Refresh** — ảnh vẫn hiện trong lịch sử chat.
3. **Dashboard** — mở Supabase → Storage → `chat-attachments`. Phải thấy tệp nằm dưới `{user_id}/{chat_id}/`.
4. **DB** — xem cột `attachments` của tin nhắn đó (Dashboard → Table editor). Phải là `path`, **không được** thấy chuỗi `data:` dài.
5. **Tệp lớn** — thử một tệp ~4MB. Trước đây sẽ hỏng trên Vercel; giờ phải lên được vì không đi qua Next.js.
6. **PDF** — đính kèm một PDF, hỏi về nội dung. Phải trả lời được.
7. **Nhiều tệp** — gửi 3 ảnh một lượt.
8. **Dán ảnh** — Ctrl+V một ảnh chụp màn hình vào ô nhập, gửi. Vẫn phải chạy.

- [ ] **Step 9: Commit**

```bash
git add src/lib/attachments.ts src/lib/attachment-upload.ts src/db/schema.ts src/components/chat/chat-client.tsx src/app/api/chat/route.ts src/app/chat/actions.ts supabase/migrations && git commit -m "Keep attachments in Storage and hand out signed URLs instead of inlining them"
```

---

## Task 8: Dọn tệp trên Storage khi xoá chat

Khoá ngoại cascade chỉ dọn bảng `messages`. Storage không biết gì về nó, nên tệp sẽ nằm lại vĩnh viễn.

**Files:**
- Modify: `src/app/chat/actions.ts` (`deleteChatSession`)

**Interfaces:**
- Consumes: `STORAGE_BUCKET` và quy ước đường dẫn từ Task 7
- Produces: không có

- [ ] **Step 1: Xoá thư mục của chat trước khi xoá bản ghi**

Trong `deleteChatSession`, trước lệnh `db.delete(chats)`:

```ts
  // Storage không cascade theo khoá ngoại — không tự tay dọn thì tệp nằm lại mãi.
  // Làm TRƯỚC khi xoá bản ghi chat: xoá sau mà lỗi giữa chừng thì không còn cách
  // nào biết thư mục nào là rác.
  const supabase = await createClient();
  const folder = `${user.id}/${chatId}`;
  const { data: files } = await supabase.storage.from(STORAGE_BUCKET).list(folder);
  if (files && files.length > 0) {
    const { error: removeError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .remove(files.map((file) => `${folder}/${file.name}`));
    // Dọn tệp hỏng KHÔNG được chặn việc xoá chat: người dùng đã bảo xoá, và
    // tệp mồ côi chỉ tốn dung lượng chứ không sai về mặt dữ liệu.
    if (removeError) console.error("Không xoá được tệp đính kèm của chat:", removeError);
  }
```

Thêm `import { STORAGE_BUCKET } from "@/lib/attachments";` nếu chưa có.

- [ ] **Step 2: Xác minh**

Chạy `npm run dev`:

1. Tạo một chat mới, gửi một tin nhắn kèm hai ảnh.
2. Mở Supabase → Storage → `chat-attachments`, xác nhận thấy thư mục `{user_id}/{chat_id}/` với hai tệp. Ghi lại chat id.
3. Xoá chat đó trong app.
4. Refresh Dashboard. Kỳ vọng: thư mục đó **không còn tệp nào**.
5. Xoá một chat **không có** tệp đính kèm nào. Kỳ vọng: xoá bình thường, không lỗi trong log terminal.

- [ ] **Step 3: Commit**

```bash
git add src/app/chat/actions.ts && git commit -m "Remove a chat's uploaded files when the chat itself is deleted"
```

---

## Task 9: Rate limit trên Postgres

`/api/chat` hiện không giới hạn gì — một tài khoản gọi Gemini API bao nhiêu lượt cũng được.

**Files:**
- Modify: `src/db/schema.ts` (bảng `rate_limits`)
- Create: `src/lib/rate-limit.ts`
- Modify: `src/app/api/chat/route.ts` (kiểm tra trước khi gọi model)
- Modify: `src/components/chat/chat-client.tsx` (banner lỗi)
- Modify: `.env.example`
- Create: `supabase/migrations/0007_*.sql`

**Interfaces:**
- Consumes: khuôn mẫu policy RLS từ Task 2
- Produces: `checkRateLimit(userId: string): Promise<{ allowed: boolean; minutesUntilReset: number }>`

- [ ] **Step 1: Thêm bảng vào schema**

Trong `src/db/schema.ts`, thêm import `integer` vào danh sách import từ `drizzle-orm/pg-core`, rồi thêm bảng:

```ts
/**
 * Đếm số lượt gọi model theo cửa sổ một giờ.
 *
 * Dùng bảng Postgres thay vì Redis vì ràng buộc dự án là không thêm dịch vụ
 * ngoài Supabase. Cửa sổ cố định (chứ không phải trượt) để việc đếm gói gọn
 * trong MỘT câu upsert nguyên tử — nhiều serverless instance chạy song song sẽ
 * không đếm hụt.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    userId: uuid("user_id").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.windowStart] }),
    // Bảng này CHỈ được đụng tới bằng role `postgres` phía server. Bật RLS mà
    // không có policy nào nghĩa là anon key và authenticated đều không thấy gì —
    // đúng ý đồ: không ai được tự sửa bộ đếm của chính mình.
    pgPolicy("rate_limits_no_client_access", {
      for: "all",
      to: authenticatedRole,
      using: sql`false`,
    }),
  ]
);
```

Thêm `primaryKey` vào import từ `drizzle-orm/pg-core`.

- [ ] **Step 2: Sinh và chạy migration**

```bash
npx drizzle-kit generate
```

Đọc file SQL sinh ra: phải có `CREATE TABLE "rate_limits"`, khoá chính gồm hai cột, `ENABLE ROW LEVEL SECURITY`, và một `CREATE POLICY`. Rồi:

```bash
npx drizzle-kit migrate
```

- [ ] **Step 3: Viết `src/lib/rate-limit.ts`**

```ts
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { sql } from "drizzle-orm";

/** Số lượt chat tối đa mỗi giờ cho một tài khoản. */
const HOURLY_LIMIT = Number(process.env.CHAT_HOURLY_LIMIT ?? 60);

export type RateLimitResult = {
  allowed: boolean;
  /** Số phút còn lại tới khi cửa sổ hiện tại kết thúc. */
  minutesUntilReset: number;
};

/**
 * Tăng bộ đếm của người dùng và cho biết có được đi tiếp không.
 *
 * Cả việc tính mốc cửa sổ lẫn việc tăng đếm đều nằm TRONG một câu SQL. Tính
 * `date_trunc` ở JavaScript sẽ phụ thuộc đồng hồ của từng serverless instance,
 * còn tách đọc-rồi-ghi thành hai lượt sẽ để lọt request khi có nhiều lượt cùng lúc.
 */
export async function checkRateLimit(userId: string): Promise<RateLimitResult> {
  const [row] = await db.execute<{ count: number; minutes_until_reset: number }>(sql`
    INSERT INTO rate_limits (user_id, window_start, count)
    VALUES (${userId}, date_trunc('hour', now()), 1)
    ON CONFLICT (user_id, window_start)
    DO UPDATE SET count = rate_limits.count + 1
    RETURNING
      count,
      CEIL(EXTRACT(EPOCH FROM (date_trunc('hour', now()) + interval '1 hour' - now())) / 60)::int
        AS minutes_until_reset
  `);

  // Dọn bản ghi cũ mà không cần cron: chạy thưa, và chỉ sau khi đã trả lời xong
  // phần việc chính nên không làm chậm request.
  if (Math.random() < 0.01) {
    void db
      .execute(sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`)
      .catch((error) => console.error("Không dọn được bảng rate_limits:", error));
  }

  return {
    allowed: Number(row.count) <= HOURLY_LIMIT,
    minutesUntilReset: Number(row.minutes_until_reset),
  };
}
```

Kiểm cách `db.execute` trả kết quả với driver `postgres` + Drizzle 0.45: có thể là mảng thẳng, có thể là `{ rows: [...] }`. Xem `src/db/index.ts` và kiểu của `db.execute`, rồi lấy dòng đầu cho đúng. `npx tsc --noEmit` sẽ chỉ ra nếu sai.

- [ ] **Step 4: Chặn ở route**

Trong `src/app/api/chat/route.ts`, ngay sau khối kiểm đăng nhập (`if (authError || !user) ...`) và **trước** truy vấn `chatSession`:

```ts
    // Chặn trước khi tra DB và trước khi gọi model — hai thứ đắt nhất trong request này.
    const rateLimit = await checkRateLimit(user.id);
    if (!rateLimit.allowed) {
      return new Response(
        JSON.stringify({
          error: `Bạn đã gửi quá nhiều tin nhắn. Thử lại sau ${rateLimit.minutesUntilReset} phút.`,
          minutesUntilReset: rateLimit.minutesUntilReset,
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      );
    }
```

Thêm `import { checkRateLimit } from "@/lib/rate-limit";`.

- [ ] **Step 5: Báo cho người dùng ở client**

Trong `src/components/chat/chat-client.tsx`, khối banner lỗi hiện phân biệt lỗi bằng regex trên `error.message`. Thêm một nhánh cho 429 **đặt trước** nhánh quá tải:

```tsx
      {error && (() => {
        // Thông điệp 429 do server soạn sẵn kèm số phút, hiện thẳng cho người dùng.
        const rateLimited = error.message.includes("quá nhiều tin nhắn");
        const message = rateLimited
          ? error.message
          : /^Failed after \d+ attempts/.test(error.message)
            ? "Model AI đang quá tải tạm thời, vui lòng thử lại sau ít phút."
            : "Có lỗi xảy ra khi kết nối với AI.";

        return (
          <div className="mx-4 mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs text-center z-50 flex items-center justify-center gap-3">
            <span>{message}</span>
            {/* Không hiện "Thử lại" khi đã chạm hạn mức: bấm chỉ tốn thêm một
                request nữa bị chặn, và làm người dùng tưởng là lỗi tạm thời. */}
            {!rateLimited && (
              <button
                onClick={() => regenerate()}
                className="underline font-medium hover:text-red-300 cursor-pointer"
              >
                Thử lại
              </button>
            )}
          </div>
        );
      })()}
```

Kiểm xem `error.message` phía client có thật sự chứa nội dung JSON của response 429 không: AI SDK có thể chỉ đưa ra `"Internal Server Error"` hoặc mã trạng thái. Chạy thử ở Step 7; nếu không khớp, đổi điều kiện sang thứ thật sự xuất hiện (ví dụ `error.message.includes("429")`) và sửa comment cho đúng.

- [ ] **Step 6: Ghi biến môi trường**

Thêm vào `.env.example`:

```
# Số lượt chat tối đa mỗi giờ cho một tài khoản (mặc định 60)
CHAT_HOURLY_LIMIT=60
```

- [ ] **Step 7: Xác minh**

```bash
npx tsc --noEmit
```

Đặt `CHAT_HOURLY_LIMIT=3` trong `.env.local`, khởi động lại dev server.

1. Gửi 3 tin nhắn. Cả ba phải chạy bình thường.
2. Gửi tin thứ 4. Kỳ vọng: banner đỏ hiện "Bạn đã gửi quá nhiều tin nhắn. Thử lại sau N phút.", **không có** nút "Thử lại", và không có lượt gọi Gemini nào (kiểm log terminal).
3. Mở Supabase → Table editor → `rate_limits`. Phải thấy một dòng với `count = 4`.
4. Đổi `CHAT_HOURLY_LIMIT` về 60, khởi động lại, gửi tin nhắn — phải chạy lại bình thường.
5. Thử bằng anon key: `curl -s "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/rate_limits?select=*" -H "apikey: $NEXT_PUBLIC_SUPABASE_ANON_KEY"`. Kỳ vọng: mảng rỗng — không ai tự xem hay sửa được bộ đếm của mình.

- [ ] **Step 8: Commit**

```bash
git add src/db/schema.ts src/lib/rate-limit.ts src/app/api/chat/route.ts src/components/chat/chat-client.tsx .env.example supabase/migrations && git commit -m "Cap how many messages one account can send per hour"
```

---

## Kiểm tra cuối, sau khi xong cả 9 task

- [ ] **Toàn bộ luồng chạy một lượt**

```bash
npx tsc --noEmit && npm run lint
```

Rồi chạy `npm run dev` và đi hết một vòng: đăng ký tài khoản mới → tạo chat → gửi tin nhắn kèm ảnh → sửa tin nhắn → tạo lại phản hồi → bấm Dừng giữa chừng rồi refresh → đổi tên chat → ghim → xoá chat → đăng xuất → đăng nhập lại.

- [ ] **Xác nhận lại lỗ hổng đã bịt**

Chạy lại lệnh `curl` ở Task 2 Step 1 cho cả ba bảng `chats`, `messages`, `rate_limits`. Cả ba phải trả về mảng rỗng.

- [ ] **`.env.example` khớp với thực tế**

So `.env.example` với kết quả `grep -rn "process.env" src/`. Mọi biến được đọc trong `src/` đều phải có mặt trong `.env.example` — đây là quy tắc trong `AGENTS.md`.
