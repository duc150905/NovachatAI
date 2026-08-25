# Model Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cho người dùng chọn giữa hai bậc chất lượng model, mỗi bậc là một chuỗi model tự tụt xuống mắt xích kế khi mắt xích hiện tại hết hạn mức, và ghi lại model nào thật sự đã trả lời từng tin nhắn.

**Architecture:** Một file duy nhất (`src/lib/models.ts`) giữ toàn bộ tri thức về model. Một bảng nhỏ (`model_cooldowns`) ghi model nào đang bị cấm và tới bao giờ. Route chat chọn mắt xích đầu tiên không bị cấm **trước** khi gọi model; nếu model vẫn chết thì ghi cooldown rồi báo client gửi lại, lần này chuỗi đã bỏ qua nó.

**Tech Stack:** Next.js 16.2.6 App Router, React 19, Drizzle ORM + `postgres`, Vercel AI SDK v6 (`ai`) + `@ai-sdk/google`, Vitest + Postgres trong Docker.

**Spec:** `docs/superpowers/specs/2026-08-22-model-picker-design.md` — đọc trước, nhất là mục "Đã đo, đừng đo lại".

## Global Constraints

- **KHÔNG thêm model id nào chưa được gọi thật một lần.** `gemini-2.5-flash-lite` có trong dashboard, có trong `GET /v1beta/models`, và vẫn trả 404. Bảy id trong plan này đã gọi thật ngày 22/08/2026.
- **Mọi server action / route handler phải có auth guard** (`getRequiredUser()` hoặc `supabase.auth.getUser()`). Không thêm đường nào bỏ qua nó.
- **Quyền sở hữu chat phải kiểm trong code** (`eq(chats.userId, user.id)`) — `chats.user_id` không có FK tới `auth.users`.
- **Mọi thay đổi schema phải kèm migration** trong `supabase/migrations/`. Không sửa tay database.
- **Bảng mới cần migration RLS viết tay VÀ một dòng thêm bằng tay vào `supabase/migrations/meta/_journal.json`.** Thiếu dòng journal thì `ensureTestSchema()` lặng lẽ bỏ qua migration — không báo lỗi, chỉ âm thầm không chạy.
- **Không đụng `shared_chats`.** Bản chép đông cứng, không thêm cột, không thêm dữ liệu.
- **Không thêm `maxOutputTokens` nhỏ cho dòng Flash** — nó tiêu ngân sách vào thinking token và trả về chuỗi rỗng. Đo được: 74–76 token cho một câu trả lời 1 chữ.
- Chạy test: `docker compose up -d` rồi `npm test`. Lint: `npm run lint`. Build: `npm run build`.
- Ngôn ngữ giao diện và comment: tiếng Việt, theo đúng phần còn lại của dự án.

---

## File Structure

**Tạo mới:**

| File | Trách nhiệm |
|---|---|
| `src/lib/models.ts` | Nguồn sự thật duy nhất: hai bậc, chuỗi model, tên hiển thị, kiểm tra tier từ client |
| `src/lib/model-cooldown.ts` | Phân loại lỗi hạn mức, đọc/ghi bảng cooldown, chọn mắt xích còn sống |
| `src/components/chat/model-picker.tsx` | Nút chọn bậc + menu bày cả chuỗi |
| `tests/models.test.ts` | Test thuần, không chạm DB |
| `tests/model-cooldown.test.ts` | Test chạm DB |
| `supabase/migrations/0011_*.sql` | `messages.model` (drizzle-kit sinh) |
| `supabase/migrations/0012_*.sql` | `CREATE TABLE model_cooldowns` (drizzle-kit sinh) |
| `supabase/migrations/0013_model_cooldowns_rls.sql` | RLS viết tay |

**Sửa:**

| File | Sửa gì |
|---|---|
| `src/db/schema.ts` | Thêm cột `model` vào `messages`, thêm bảng `modelCooldowns` |
| `src/app/api/chat/route.ts` | Nhận `tier`, chọn model, ghi cooldown, ghi `messages.model`, gắn metadata |
| `src/components/chat/chat-client.tsx` | Gửi `tier`, gỡ `metadata` khi gửi lên, gắn metadata cho tin nhắn cũ, tự gửi lại |
| `src/components/chat/chat-input.tsx` | Nhúng `<ModelPicker>` |
| `src/components/chat/chat-messages.tsx` | Chuyển `metadata.model` xuống `ChatMessage` |
| `src/components/chat/chat-message.tsx` | Hiện nhãn model |
| `tests/helpers/db.ts` | Thêm `model_cooldowns` vào `resetTables()` |
| `.env.example` | Bỏ `GEMINI_MODEL` (không còn được đọc) |

**Ghi chú về đánh số migration:** spec nói "0012 — bảng mới, RLS viết tay". Plan này tách thành `0012` (drizzle-kit sinh `CREATE TABLE`, tự thêm journal) + `0013` (RLS viết tay, thêm journal bằng tay). Đây đúng khuôn `0009` + `0010` đã dùng cho `shared_chats`.

---

## Task 1: `src/lib/models.ts` — nguồn sự thật về model

**Files:**
- Create: `src/lib/models.ts`
- Test: `tests/models.test.ts`

**Interfaces:**
- Consumes: không có (task đầu tiên)
- Produces:
  - `type ModelTier = "fast" | "smart"`
  - `type ModelChainLink = { id: string; name: string }`
  - `MODEL_TIERS: Record<ModelTier, { label: string; chain: ModelChainLink[] }>`
  - `DEFAULT_TIER: ModelTier`
  - `TITLE_MODEL: string`
  - `isModelTier(value: unknown): value is ModelTier`
  - `toModelTier(value: unknown): ModelTier`
  - `getModelDisplayName(modelId: string): string`

- [ ] **Step 1: Viết test đang đỏ**

Tạo `tests/models.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  MODEL_TIERS,
  DEFAULT_TIER,
  TITLE_MODEL,
  isModelTier,
  toModelTier,
  getModelDisplayName,
} from "@/lib/models";

describe("isModelTier", () => {
  it("nhận đúng hai giá trị hợp lệ", () => {
    expect(isModelTier("fast")).toBe(true);
    expect(isModelTier("smart")).toBe(true);
  });

  // Đây là kiểm tra bảo mật, không phải tiện ích: `tier` đến từ body của
  // client nên bất cứ thứ gì cũng có thể xuất hiện ở đây.
  it("từ chối mọi thứ khác, kể cả thứ trông giống", () => {
    expect(isModelTier("FAST")).toBe(false);
    expect(isModelTier("pro")).toBe(false);
    expect(isModelTier("")).toBe(false);
    expect(isModelTier(null)).toBe(false);
    expect(isModelTier(undefined)).toBe(false);
    expect(isModelTier(0)).toBe(false);
    expect(isModelTier({ tier: "fast" })).toBe(false);
    expect(isModelTier(["fast"])).toBe(false);
  });
});

describe("toModelTier", () => {
  it("giữ nguyên tier hợp lệ", () => {
    expect(toModelTier("smart")).toBe("smart");
  });

  it("mọi giá trị rác đều rơi về mặc định, không ném lỗi", () => {
    expect(toModelTier("gemini-3.7-flash")).toBe(DEFAULT_TIER);
    expect(toModelTier(undefined)).toBe(DEFAULT_TIER);
    expect(toModelTier(null)).toBe(DEFAULT_TIER);
  });

  it("mặc định là bậc rẻ, không phải bậc đắt", () => {
    expect(DEFAULT_TIER).toBe("fast");
  });
});

describe("MODEL_TIERS", () => {
  it("mỗi bậc có ít nhất một mắt xích", () => {
    expect(MODEL_TIERS.fast.chain.length).toBeGreaterThan(0);
    expect(MODEL_TIERS.smart.chain.length).toBeGreaterThan(0);
  });

  it("không có id nào trùng nhau trong toàn bộ hai chuỗi", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  // gemini-2.5-flash-lite trả 404 "no longer available to new users" dù nó có
  // trong dashboard VÀ trong GET /v1beta/models. Không được để nó quay lại.
  it("không chứa model đã bị Google gỡ", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    expect(ids).not.toContain("gemini-2.5-flash-lite");
  });

  it("không dùng alias -latest", () => {
    const ids = [...MODEL_TIERS.fast.chain, ...MODEL_TIERS.smart.chain].map((l) => l.id);
    for (const id of ids) expect(id).not.toContain("-latest");
  });

  it("mắt xích nào cũng có tên hiển thị khác id", () => {
    for (const tier of Object.values(MODEL_TIERS)) {
      for (const link of tier.chain) {
        expect(link.name.length).toBeGreaterThan(0);
        expect(link.name).not.toBe(link.id);
      }
    }
  });
});

describe("TITLE_MODEL", () => {
  it("nằm trong bậc rẻ, không bao giờ tiêu quota bậc đắt", () => {
    const fastIds = MODEL_TIERS.fast.chain.map((l) => l.id);
    expect(fastIds).toContain(TITLE_MODEL);
  });
});

describe("getModelDisplayName", () => {
  it("dịch id sang tên người đọc được", () => {
    expect(getModelDisplayName("gemini-3.7-flash")).toBe("Gemini 3.7 Flash");
  });

  // Tin nhắn cũ có thể mang id của model đã bị gỡ khỏi chuỗi. Nhãn vẫn phải
  // hiện được gì đó, không được là chuỗi rỗng.
  it("id lạ thì trả về chính nó", () => {
    expect(getModelDisplayName("gemini-1.0-nonexistent")).toBe("gemini-1.0-nonexistent");
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận nó đỏ**

Run: `npx vitest run tests/models.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/models"`

- [ ] **Step 3: Viết `src/lib/models.ts`**

```ts
/**
 * Nguồn sự thật duy nhất về model.
 *
 * MỌI id trong file này đã được gọi thật một lần vào 22/08/2026 và trả lời
 * được. Đây không phải thủ tục thừa: `gemini-2.5-flash-lite` có trong dashboard
 * của Google AI Studio (ghi hạn mức 20 RPD) VÀ có trong danh sách trả về từ
 * `GET /v1beta/models`, nhưng gọi thật thì trả 404 "no longer available to new
 * users". Hai nguồn tra cứu đều sai; chỉ lượt gọi thật là đúng.
 *
 * Kiểu model của `@ai-sdk/google` kết thúc bằng `(string & {})` nên nó nhận mọi
 * chuỗi — một id sai vẫn build xanh, lint sạch, và nổ lúc chạy.
 *
 * CỐ Ý KHÔNG dùng alias `gemini-flash-latest` / `gemini-flash-lite-latest` dù
 * chúng tồn tại: hạn mức tính theo từng model, mà alias hôm nay trỏ vào model A
 * và tháng sau trỏ vào model B — bảng cooldown sẽ không biết nó vừa cấm ai.
 */

export type ModelTier = "fast" | "smart";

export type ModelChainLink = {
  /** Id thật gửi cho `google()`. */
  id: string;
  /** Tên hiện cho người đọc, dùng cả trong menu lẫn nhãn dưới câu trả lời. */
  name: string;
};

/**
 * Mỗi bậc là một CHUỖI có thứ tự, không phải một model.
 *
 * Đây là điểm mấu chốt của tính năng: các model mạnh chỉ có 20 lượt/ngày cho cả
 * app, bày một cái lên menu thì nó chết sau mười phút. Nối năm cái lại thành
 * một bậc thì bậc đó có 100 lượt — đủ để là một tính năng thật.
 *
 * Người dùng chọn MỘT MỨC CHẤT LƯỢNG, không chọn một model. Vì vậy nút bấm
 * không bao giờ được ghi tên một model cụ thể (xem model-picker.tsx).
 */
export const MODEL_TIERS: Record<ModelTier, { label: string; chain: ModelChainLink[] }> = {
  // 500 + 500 = 1000 lượt/ngày.
  fast: {
    label: "Nhanh",
    chain: [
      { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite" },
      { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite" },
    ],
  },
  // 5 x 20 = 100 lượt/ngày. Dòng này tiêu token gấp ~4,4 lần dòng Lite vì nó
  // suy nghĩ thầm trước khi trả lời, và phần đó vẫn tính vào TPM.
  //
  // `gemini-3-flash-preview` là bản preview, Google rút lúc nào cũng được. Nó
  // nằm CUỐI chuỗi nên mất đi chỉ là chuỗi ngắn lại 20 lượt — miễn là lỗi 404
  // được xử lý như "bỏ qua model này" (xem model-cooldown.ts).
  smart: {
    label: "Thông minh",
    chain: [
      { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash" },
      { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" },
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash" },
      { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview" },
    ],
  },
};

export const DEFAULT_TIER: ModelTier = "fast";

/**
 * Đặt tiêu đề LUÔN dùng model này, không theo bậc người dùng chọn.
 *
 * Sinh 6 chữ không cần model biết suy nghĩ, và generateChatTitle đã có sẵn
 * phương án dự phòng nếu lượt gọi hỏng. Với khách xem demo hay mở nhiều đoạn
 * chat ngắn, lượt đặt tiêu đề chiếm gần một phần ba tổng số lượt gọi — đẩy hết
 * sang model 500-lượt là khoản tiết kiệm lớn nhất của tính năng này.
 *
 * CỐ Ý trùng mắt xích THỨ HAI của bậc Nhanh, không phải mắt xích thứ nhất: đặt
 * ở mắt xích đầu thì tiêu đề tranh quota với chính câu trả lời đang hiển thị,
 * còn ở đây nó chỉ hao quỹ dự phòng. Nếu về sau tiêu đề ăn quá nhiều thì cho nó
 * một model riêng, ĐỪNG đổi thứ tự chuỗi.
 */
export const TITLE_MODEL = "gemini-3.1-flash-lite";

/**
 * `tier` đến từ body của client nên KHÔNG được tin. Đây là kiểm tra bảo mật,
 * cùng tinh thần với cách `truncateAfterMessageId` đang được xử lý trong
 * api/chat/route.ts.
 */
export function isModelTier(value: unknown): value is ModelTier {
  return value === "fast" || value === "smart";
}

/** Không ném lỗi: giá trị lạ hoặc thiếu đều về bậc rẻ. */
export function toModelTier(value: unknown): ModelTier {
  return isModelTier(value) ? value : DEFAULT_TIER;
}

/**
 * Id lạ trả về chính nó chứ không trả chuỗi rỗng: tin nhắn cũ có thể mang id
 * của model đã bị gỡ khỏi chuỗi, và nhãn vẫn phải hiện được gì đó.
 */
export function getModelDisplayName(modelId: string): string {
  for (const tier of Object.values(MODEL_TIERS)) {
    const link = tier.chain.find((candidate) => candidate.id === modelId);
    if (link) return link.name;
  }
  return modelId;
}
```

- [ ] **Step 4: Chạy test, xác nhận xanh**

Run: `npx vitest run tests/models.test.ts`
Expected: PASS, 13 test

- [ ] **Step 5: Commit**

```bash
git add src/lib/models.ts tests/models.test.ts
git commit -m "Put every model id in one file, after calling each one once"
```

---

## Task 2: Cột `messages.model`

**Files:**
- Modify: `src/db/schema.ts` (bảng `messages`)
- Create: `supabase/migrations/0011_*.sql` (drizzle-kit sinh tên)
- Test: `tests/model-cooldown.test.ts` (tạo mới ở task này, mở rộng ở task 4)

**Interfaces:**
- Consumes: không
- Produces: cột `messages.model` kiểu `text | null`, đọc được qua `getChatMessages()` (hàm đó dùng `select()` không tham số nên cột mới tự có mặt)

- [ ] **Step 1: Viết test đang đỏ**

Tạo `tests/model-cooldown.test.ts`:

```ts
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { testDb, ensureTestSchema, resetTables, closeTestDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

const USER_ID = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

async function makeChat() {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId: USER_ID, title: "Cuộc trò chuyện mới" })
    .returning();
  return chat.id;
}

describe("cột messages.model", () => {
  it("ghi và đọc lại được id của model đã trả lời", async () => {
    const chatId = await makeChat();
    await testDb.insert(messages).values({
      id: "m1",
      chatId,
      role: "assistant",
      content: "Xin chào",
      model: "gemini-3.7-flash",
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m1"));
    expect(row.model).toBe("gemini-3.7-flash");
  });

  // Tin nhắn có TRƯỚC tính năng này không được backfill — chúng thật sự không
  // biết model nào đã trả lời, và bịa ra một giá trị là nói dối trong giao diện.
  it("để trống được, nghĩa là tin nhắn có trước tính năng", async () => {
    const chatId = await makeChat();
    await testDb.insert(messages).values({
      id: "m2",
      chatId,
      role: "assistant",
      content: "Câu trả lời cũ",
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m2"));
    expect(row.model).toBeNull();
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận nó đỏ**

Run: `docker compose up -d && npx vitest run tests/model-cooldown.test.ts`
Expected: FAIL — TypeScript báo `model` không tồn tại trên kiểu insert của `messages`

- [ ] **Step 3: Thêm cột vào schema**

Trong `src/db/schema.ts`, bảng `messages`, thêm ngay dưới `feedbackReason`:

```ts
    // Model THẬT SỰ đã sinh ra câu trả lời này — không phải model được yêu cầu.
    // Hai thứ đó khác nhau khi chuỗi tụt xuống mắt xích dự phòng, và nhãn hiển
    // thị cho người dùng phải nói đúng cái đã chạy.
    //
    // NULL = tin nhắn có trước tính năng chọn model, hoặc tin nhắn của người
    // dùng. Cố ý KHÔNG backfill: những hàng đó thật sự không biết model nào đã
    // trả lời, và điền bừa một giá trị là nói dối ngay trong giao diện.
    //
    // Là `text` tự do chứ không phải enum: model bị gỡ khỏi MODEL_TIERS sau này
    // vẫn phải đọc lại được từ những tin nhắn cũ (xem getModelDisplayName).
    model: text("model"),
```

- [ ] **Step 4: Sinh migration**

Run: `npx drizzle-kit generate`
Expected: sinh ra `supabase/migrations/0011_<tên ngẫu nhiên>.sql` chứa `ALTER TABLE "messages" ADD COLUMN "model" text;`, và **tự thêm** một entry vào `meta/_journal.json`.

Kiểm lại bằng mắt:

```bash
cat supabase/migrations/0011_*.sql
git diff supabase/migrations/meta/_journal.json
```

Nếu journal KHÔNG có entry mới thì dừng lại và thêm bằng tay — không có nó thì migration sẽ không chạy trong test và cũng không chạy khi deploy.

- [ ] **Step 5: Chạy test, xác nhận xanh**

Run: `npx vitest run tests/model-cooldown.test.ts`
Expected: PASS, 2 test

- [ ] **Step 6: Commit**

```bash
git add src/db/schema.ts supabase/migrations tests/model-cooldown.test.ts
git commit -m "Record which model actually answered, not which one was asked for"
```

---

## Task 3: Bảng `model_cooldowns` + RLS

**Files:**
- Modify: `src/db/schema.ts` (thêm bảng)
- Create: `supabase/migrations/0012_*.sql` (drizzle-kit sinh)
- Create: `supabase/migrations/0013_model_cooldowns_rls.sql` (viết tay)
- Modify: `supabase/migrations/meta/_journal.json` (thêm tay entry cho 0013)
- Modify: `tests/helpers/db.ts` (`resetTables`)
- Test: `tests/model-cooldown.test.ts` (thêm)

**Interfaces:**
- Consumes: không
- Produces: `modelCooldowns` xuất từ `src/db/schema.ts`, cột `model: text` (khoá chính), `until: timestamp with time zone`, `reason: text`

- [ ] **Step 1: Viết test đang đỏ**

Thêm vào cuối `tests/model-cooldown.test.ts`:

```ts
import { modelCooldowns } from "@/db/schema";

describe("bảng model_cooldowns", () => {
  it("ghi và đọc lại được một cooldown", async () => {
    const until = new Date("2026-08-23T08:00:00.000Z");
    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until, reason: "daily: quota" });

    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.model).toBe("gemini-3.7-flash");
    expect(row.until.toISOString()).toBe(until.toISOString());
    expect(row.reason).toBe("daily: quota");
  });

  // Khoá chính là chính id model: mỗi model có nhiều nhất một cooldown đang
  // hiệu lực, nên ghi đè là đủ và không bao giờ phải dọn bản ghi cũ.
  it("mỗi model chỉ có một hàng, ghi lại thì đè lên", async () => {
    const first = new Date("2026-08-23T08:00:00.000Z");
    const second = new Date("2026-08-24T08:00:00.000Z");

    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until: first, reason: "rate: a" });
    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until: second, reason: "daily: b" })
      .onConflictDoUpdate({
        target: modelCooldowns.model,
        set: { until: second, reason: "daily: b" },
      });

    const rows = await testDb.select().from(modelCooldowns);
    expect(rows).toHaveLength(1);
    expect(rows[0].until.toISOString()).toBe(second.toISOString());
  });

  // resetTables() phải dọn cả bảng này, nếu không một cooldown sót lại từ test
  // trước sẽ làm test sau đỏ theo cách rất khó lần ra.
  it("được resetTables dọn sạch", async () => {
    await testDb.insert(modelCooldowns).values({
      model: "gemini-3.7-flash",
      until: new Date("2026-08-23T08:00:00.000Z"),
      reason: "daily: quota",
    });
    await resetTables();
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận nó đỏ**

Run: `npx vitest run tests/model-cooldown.test.ts`
Expected: FAIL — `modelCooldowns` không xuất từ `@/db/schema`

- [ ] **Step 3: Thêm bảng vào schema**

Thêm vào cuối `src/db/schema.ts`:

```ts
/**
 * Model nào đang bị cấm gọi, và tới bao giờ.
 *
 * Vì sao cần bảng này thay vì cứ gọi rồi bắt lỗi: `streamText` đã trả Response
 * và đã gửi header đi trước khi lỗi 429 xuất hiện, nên không thể "thử model A,
 * hỏng thì đổi sang B" trong cùng một request. Thay vào đó, ghi lại model nào
 * vừa chết để LẦN SAU không chọn nó nữa.
 *
 * Khoá chính là chính id model: mỗi model có nhiều nhất một cooldown đang hiệu
 * lực, nên `onConflictDoUpdate` là đủ và bảng không bao giờ vượt quá số model
 * trong MODEL_TIERS. Không cần cron dọn dẹp — hàng hết hạn bị bỏ qua khi đọc.
 *
 * Đây là bảng của hệ thống, không thuộc về người dùng nào (xem migration RLS).
 */
export const modelCooldowns = pgTable("model_cooldowns", {
  model: text("model").primaryKey(),
  until: timestamp("until", { withTimezone: true }).notNull(),
  /**
   * Nguyên nhân, dạng `"<loại>: <thông báo gốc của Google>"`.
   *
   * KHÔNG tham gia vào logic — chỉ để mở bảng ra là biết model chết vì hết
   * ngày, hết phút, hay bị gỡ. Không có nó thì mọi cooldown trông giống hệt
   * nhau đúng lúc cần chẩn đoán.
   */
  reason: text("reason").notNull(),
});
```

- [ ] **Step 4: Sinh migration cho bảng**

Run: `npx drizzle-kit generate`
Expected: `supabase/migrations/0012_<tên ngẫu nhiên>.sql` với `CREATE TABLE "model_cooldowns" (...)`, journal tự có entry mới.

- [ ] **Step 5: Viết migration RLS bằng tay**

Tạo `supabase/migrations/0013_model_cooldowns_rls.sql`:

```sql
-- RLS cho bảng model_cooldowns, theo đúng khuôn của 0005 + 0006 + 0010.
--
-- Bảng này KHÔNG thuộc về người dùng nào: nó ghi trạng thái hạn mức của cả app.
-- Bật RLS mà KHÔNG cấp policy nào cho `authenticated` — nghĩa là qua PostgREST
-- (NEXT_PUBLIC_SUPABASE_ANON_KEY nằm sẵn trong bundle client, mở DevTools là
-- lấy được) thì không ai đọc hay ghi được gì.
--
-- Vì sao vẫn phải bật dù bảng chẳng có dữ liệu riêng tư: một bảng không RLS thì
-- PostgREST phơi nguyên bảng ra, và ở đây quyền GHI mới là thứ đáng sợ — ai
-- cũng có thể cấm mọi model của app bằng một lệnh insert, tắt chatbot mà không
-- cần chạm vào API nào của mình.
--
-- Route chat đọc/ghi bằng Drizzle qua DATABASE_URL (role `postgres`, BYPASSRLS)
-- nên không đi qua policy nào ở đây.
ALTER TABLE "model_cooldowns" ENABLE ROW LEVEL SECURITY;
```

- [ ] **Step 6: Thêm entry journal bằng tay**

`drizzle-kit generate` KHÔNG biết tới file viết tay này. Thêm vào cuối mảng `entries` trong `supabase/migrations/meta/_journal.json`:

```json
    {
      "idx": 13,
      "version": "7",
      "when": 1787368900000,
      "tag": "0013_model_cooldowns_rls",
      "breakpoints": true
    }
```

Ba điều phải đúng, nếu không migration sẽ **âm thầm không chạy**:
- `idx` lớn hơn entry cuối cùng đúng 1 (0012 do drizzle-kit sinh sẽ là `idx: 12`)
- `tag` khớp CHÍNH XÁC tên file, không có đuôi `.sql`
- `when` lớn hơn `when` của entry trước

Lấy giá trị `when` mới: `node -e "console.log(Date.now())"`

- [ ] **Step 7: Thêm bảng vào `resetTables`**

Trong `tests/helpers/db.ts`, sửa câu TRUNCATE:

```ts
  await testDb.execute(
    sql`TRUNCATE TABLE "model_cooldowns", "shared_chats", "messages", "chats" RESTART IDENTITY CASCADE`
  );
```

- [ ] **Step 8: Chạy test, xác nhận xanh**

Migration mới chỉ chạy trên database sạch, nên phải dựng lại container:

```bash
docker compose down -v && docker compose up -d && npx vitest run tests/model-cooldown.test.ts
```

Expected: PASS, 5 test

Nếu bảng `model_cooldowns` không tồn tại thì lỗi nằm ở journal, không nằm ở SQL — quay lại Step 6.

- [ ] **Step 9: Commit**

```bash
git add src/db/schema.ts supabase/migrations tests/helpers/db.ts tests/model-cooldown.test.ts
git commit -m "Remember which models are out of quota, and until when"
```

---

## Task 4: `src/lib/model-cooldown.ts` — phân loại lỗi và chọn model

**Files:**
- Create: `src/lib/model-cooldown.ts`
- Test: `tests/model-cooldown.test.ts` (thêm)

**Interfaces:**
- Consumes: `MODEL_TIERS`, `ModelTier`, `ModelChainLink` từ `@/lib/models`; `modelCooldowns` từ `@/db/schema`
- Produces:
  - `type CooldownKind = "daily" | "rate" | "gone"`
  - `classifyModelError(error: unknown): { kind: CooldownKind; retryAfterMs: number } | null`
  - `nextQuotaResetAt(now: Date): Date`
  - `recordCooldown(model: string, error: unknown, now?: Date): Promise<boolean>`
  - `pickModel(tier: ModelTier, now?: Date): Promise<ModelChainLink | null>`

- [ ] **Step 1: Viết test đang đỏ**

Thêm vào `tests/model-cooldown.test.ts`:

```ts
import { APICallError } from "ai";
import {
  classifyModelError,
  nextQuotaResetAt,
  recordCooldown,
  pickModel,
} from "@/lib/model-cooldown";
import { MODEL_TIERS } from "@/lib/models";

/**
 * Dựng lại đúng hình dạng lỗi mà @ai-sdk/google ném ra. Thân lỗi dưới đây chép
 * nguyên văn từ một lượt gọi thật ngày 22/08/2026 — đừng "dọn gọn" nó, chính
 * cấu trúc lồng nhau này là thứ đang được test.
 */
function googleQuotaError(quotaIds: string[], retryDelay?: string) {
  return new APICallError({
    message: "You exceeded your current quota",
    url: "https://generativelanguage.googleapis.com/",
    requestBodyValues: {},
    statusCode: 429,
    responseBody: JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: quotaIds.map((quotaId) => ({
              quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
              quotaId,
            })),
          },
          ...(retryDelay
            ? [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay }]
            : []),
        ],
      },
    }),
  });
}

describe("classifyModelError", () => {
  it("hết hạn mức ngày → daily", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"])
    );
    expect(result?.kind).toBe("daily");
  });

  it("hết hạn mức phút → rate, lấy đúng retryDelay", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"], "39s")
    );
    expect(result?.kind).toBe("rate");
    expect(result?.retryAfterMs).toBe(39_000);
  });

  it("rate mà không có retryDelay thì dùng mốc dự phòng 60 giây", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateContentInputTokensPerModelPerMinute-FreeTier"])
    );
    expect(result?.kind).toBe("rate");
    expect(result?.retryAfterMs).toBe(60_000);
  });

  // Đây là test quan trọng nhất trong nhóm này. Một model bị cấm hoàn toàn
  // (hạn mức 0) vi phạm CẢ BA quota cùng lúc và kèm retryDelay 39 giây. Nếu
  // PerMinute được xét trước thì model đó sẽ được thử lại sau 39 giây, mãi mãi.
  it("vi phạm cả ngày lẫn phút thì tính là daily", () => {
    const result = classifyModelError(
      googleQuotaError(
        [
          "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
          "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
          "GenerateContentInputTokensPerModelPerMinute-FreeTier",
        ],
        "39s"
      )
    );
    expect(result?.kind).toBe("daily");
  });

  it("404 → gone, vì model đã bị gỡ chứ không phải hết lượt", () => {
    const error = new APICallError({
      message: "This model is no longer available to new users",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 404,
    });
    expect(classifyModelError(error)?.kind).toBe("gone");
  });

  it("lỗi không phải hạn mức thì trả null, không cấm oan model", () => {
    expect(classifyModelError(new Error("mạng hỏng"))).toBeNull();
    expect(
      classifyModelError(
        new APICallError({
          message: "Internal error",
          url: "https://generativelanguage.googleapis.com/",
          requestBodyValues: {},
          statusCode: 500,
        })
      )
    ).toBeNull();
  });

  it("thân lỗi hỏng không làm sập, chỉ coi là rate", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: "<html>502 Bad Gateway</html>",
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });
});

describe("nextQuotaResetAt", () => {
  it("nhảy tới mốc reset trong ngày nếu chưa qua", () => {
    const reset = nextQuotaResetAt(new Date("2026-08-22T03:00:00.000Z"));
    expect(reset.toISOString()).toBe("2026-08-22T08:00:00.000Z");
  });

  it("nhảy sang hôm sau nếu mốc reset đã qua", () => {
    const reset = nextQuotaResetAt(new Date("2026-08-22T09:00:00.000Z"));
    expect(reset.toISOString()).toBe("2026-08-23T08:00:00.000Z");
  });

  it("luôn trả về một mốc ở tương lai", () => {
    const now = new Date("2026-08-22T08:00:00.000Z");
    expect(nextQuotaResetAt(now).getTime()).toBeGreaterThan(now.getTime());
  });
});

describe("recordCooldown", () => {
  it("lỗi hạn mức ngày thì ghi cooldown tới mốc reset", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    const written = await recordCooldown(
      "gemini-3.7-flash",
      googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"]),
      now
    );

    expect(written).toBe(true);
    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.model).toBe("gemini-3.7-flash");
    expect(row.until.toISOString()).toBe("2026-08-22T08:00:00.000Z");
    expect(row.reason).toMatch(/^daily/);
  });

  it("lỗi không phải hạn mức thì không ghi gì", async () => {
    const written = await recordCooldown("gemini-3.7-flash", new Error("mạng hỏng"));
    expect(written).toBe(false);
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });

  it("ghi hai lần cho cùng model thì đè, không nhân bản hàng", async () => {
    const error = googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"]);
    await recordCooldown("gemini-3.7-flash", error, new Date("2026-08-22T03:00:00.000Z"));
    await recordCooldown("gemini-3.7-flash", error, new Date("2026-08-23T03:00:00.000Z"));

    const rows = await testDb.select().from(modelCooldowns);
    expect(rows).toHaveLength(1);
    expect(rows[0].until.toISOString()).toBe("2026-08-23T08:00:00.000Z");
  });
});

describe("pickModel", () => {
  const now = new Date("2026-08-22T03:00:00.000Z");

  it("bảng trống thì lấy mắt xích đầu tiên", async () => {
    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });

  it("bỏ qua mắt xích đang bị cấm", async () => {
    await testDb.insert(modelCooldowns).values({
      model: MODEL_TIERS.smart.chain[0].id,
      until: new Date("2026-08-22T08:00:00.000Z"),
      reason: "daily: quota",
    });

    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[1].id);
  });

  it("cooldown đã hết hạn thì dùng lại model đó", async () => {
    await testDb.insert(modelCooldowns).values({
      model: MODEL_TIERS.smart.chain[0].id,
      until: new Date("2026-08-22T02:00:00.000Z"),
      reason: "rate: quota",
    });

    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });

  it("cả chuỗi bị cấm thì trả null, không trả undefined", async () => {
    for (const link of MODEL_TIERS.fast.chain) {
      await testDb.insert(modelCooldowns).values({
        model: link.id,
        until: new Date("2026-08-22T08:00:00.000Z"),
        reason: "daily: quota",
      });
    }

    expect(await pickModel("fast", now)).toBeNull();
  });

  // Hai bậc dùng chung bảng cooldown nhưng không dùng chung model. Cấm sạch bậc
  // này không được làm chết bậc kia.
  it("cấm hết bậc Nhanh không ảnh hưởng bậc Thông minh", async () => {
    for (const link of MODEL_TIERS.fast.chain) {
      await testDb.insert(modelCooldowns).values({
        model: link.id,
        until: new Date("2026-08-22T08:00:00.000Z"),
        reason: "daily: quota",
      });
    }

    expect(await pickModel("fast", now)).toBeNull();

    const smart = await pickModel("smart", now);
    expect(smart?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận nó đỏ**

Run: `npx vitest run tests/model-cooldown.test.ts`
Expected: FAIL — không resolve được `@/lib/model-cooldown`

- [ ] **Step 3: Viết `src/lib/model-cooldown.ts`**

```ts
import { APICallError } from "ai";
import { and, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { modelCooldowns } from "@/db/schema";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "./models";

export type CooldownKind = "daily" | "rate" | "gone";

/** Dùng khi Google trả 429 mà không kèm RetryInfo. */
const RATE_FALLBACK_MS = 60_000;

/** Model bị gỡ hẳn thì không chờ nổi trong ngày — cấm dài cho khỏi hỏi lại. */
const GONE_MS = 24 * 60 * 60 * 1000;

/**
 * Giờ (UTC) mà hạn mức theo ngày của Google được cấp lại.
 *
 * CHƯA CHỐT, và đây là chỗ duy nhất phải sửa khi biết đáp án. Tài liệu của
 * Google ghi "midnight Pacific time" (08:00 UTC vào mùa đông, 07:00 UTC vào mùa
 * hè); Gemini nói với chủ dự án là 00:00 UTC. Chưa ai kiểm trên tài khoản thật.
 *
 * Chọn 08:00 UTC vì đó là mốc MUỘN NHẤT trong các khả năng. Đoán muộn hơn thực
 * tế chỉ làm phí một ít quota; đoán sớm hơn thực tế thì model được thả ra khi
 * chưa hồi, và mỗi tin nhắn lại vấp một lần nữa.
 *
 * Kiểm bằng biểu đồ RPD trong AI Studio, đừng kiểm bằng cách đoán.
 */
const QUOTA_RESET_UTC_HOUR = 8;

/** Mốc reset hạn mức ngày kế tiếp tính từ `now`. Luôn ở tương lai. */
export function nextQuotaResetAt(now: Date): Date {
  const reset = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      QUOTA_RESET_UTC_HOUR,
      0,
      0,
      0
    )
  );
  if (reset.getTime() <= now.getTime()) {
    reset.setUTCDate(reset.getUTCDate() + 1);
  }
  return reset;
}

type QuotaViolation = { quotaId?: unknown };
type ErrorDetail = { "@type"?: unknown; violations?: unknown; retryDelay?: unknown };

function parseDetails(responseBody: string | undefined): ErrorDetail[] {
  if (!responseBody) return [];
  try {
    const parsed = JSON.parse(responseBody) as { error?: { details?: unknown } };
    const details = parsed.error?.details;
    return Array.isArray(details) ? (details as ErrorDetail[]) : [];
  } catch {
    // Thân lỗi không phải JSON (ví dụ trang 502 của proxy). Không có gì để đọc,
    // nhưng status 429 vẫn là thật — người gọi sẽ coi đây là lỗi theo phút.
    return [];
  }
}

/** "39s" → 39000. Trả null nếu không đọc được. */
function parseRetryDelayMs(retryDelay: unknown): number | null {
  if (typeof retryDelay !== "string") return null;
  const match = /^([\d.]+)s$/.exec(retryDelay.trim());
  if (!match) return null;
  const seconds = Number.parseFloat(match[1]);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/**
 * Đọc lỗi từ @ai-sdk/google và nói xem có nên cấm model này không, cấm bao lâu.
 *
 * Trả `null` nghĩa là "không phải lỗi hạn mức" — mạng hỏng hay lỗi 500 của
 * Google thì KHÔNG được cấm model, vì lần sau nó vẫn chạy tốt.
 */
export function classifyModelError(
  error: unknown
): { kind: CooldownKind; retryAfterMs: number } | null {
  if (!APICallError.isInstance(error)) return null;

  // 404 = model đã bị gỡ. Đây là cái bẫy gemini-2.5-flash-lite: nó vẫn nằm
  // trong dashboard và trong GET /v1beta/models, nhưng gọi thì không có.
  if (error.statusCode === 404) {
    return { kind: "gone", retryAfterMs: GONE_MS };
  }

  if (error.statusCode !== 429) return null;

  const details = parseDetails(error.responseBody);

  // PerDay PHẢI xét trước PerMinute. Một model bị cấm hoàn toàn (hạn mức 0) vi
  // phạm cả ba quota cùng lúc VÀ kèm retryDelay ngắn — xét PerMinute trước thì
  // nó được thử lại sau 39 giây, mãi mãi.
  const violations = details.flatMap((detail) =>
    Array.isArray(detail.violations) ? (detail.violations as QuotaViolation[]) : []
  );
  const isDaily = violations.some(
    (violation) => typeof violation.quotaId === "string" && violation.quotaId.includes("PerDay")
  );
  if (isDaily) return { kind: "daily", retryAfterMs: 0 };

  const retryDelay = details
    .map((detail) => parseRetryDelayMs(detail.retryDelay))
    .find((value): value is number => value !== null);

  return { kind: "rate", retryAfterMs: retryDelay ?? RATE_FALLBACK_MS };
}

/**
 * Ghi lại rằng model này đang không dùng được.
 *
 * Trả `true` nếu đã ghi, `false` nếu lỗi không phải lỗi hạn mức. Người gọi dùng
 * giá trị đó để quyết định báo gì cho client.
 */
export async function recordCooldown(
  model: string,
  error: unknown,
  now: Date = new Date()
): Promise<boolean> {
  const classified = classifyModelError(error);
  if (!classified) return false;

  const until =
    classified.kind === "daily"
      ? nextQuotaResetAt(now)
      : new Date(now.getTime() + classified.retryAfterMs);

  const rawMessage = APICallError.isInstance(error) ? error.message : String(error);
  const reason = `${classified.kind}: ${rawMessage}`.slice(0, 300);

  await db
    .insert(modelCooldowns)
    .values({ model, until, reason })
    .onConflictDoUpdate({ target: modelCooldowns.model, set: { until, reason } });

  return true;
}

/**
 * Mắt xích đầu tiên của bậc `tier` mà không đang bị cấm.
 *
 * Trả `null` khi cả chuỗi đã cạn — người gọi PHẢI xử lý trường hợp này, đừng ép
 * kiểu cho qua.
 */
export async function pickModel(
  tier: ModelTier,
  now: Date = new Date()
): Promise<ModelChainLink | null> {
  const chain = MODEL_TIERS[tier].chain;

  // Chỉ hỏi về đúng những model của bậc này, và chỉ những cooldown còn hiệu
  // lực. Hàng hết hạn không cần xoá — chúng đơn giản là không khớp `gt`.
  const blocked = await db
    .select({ model: modelCooldowns.model })
    .from(modelCooldowns)
    .where(
      and(
        inArray(
          modelCooldowns.model,
          chain.map((link) => link.id)
        ),
        gt(modelCooldowns.until, now)
      )
    );

  const blockedIds = new Set(blocked.map((row) => row.model));
  return chain.find((link) => !blockedIds.has(link.id)) ?? null;
}
```

- [ ] **Step 4: Chạy test, xác nhận xanh**

Run: `npx vitest run tests/model-cooldown.test.ts`
Expected: PASS, 23 test

- [ ] **Step 5: Commit**

```bash
git add src/lib/model-cooldown.ts tests/model-cooldown.test.ts
git commit -m "Read the quota failure Google sends instead of guessing at it"
```

---

## Task 5: Nối vào route chat

**Files:**
- Modify: `src/app/api/chat/route.ts`
- Modify: `.env.example` (bỏ `GEMINI_MODEL`)

**Interfaces:**
- Consumes: `toModelTier`, `TITLE_MODEL` từ `@/lib/models`; `pickModel`, `recordCooldown`, `classifyModelError` từ `@/lib/model-cooldown`
- Produces:
  - Body request nhận thêm trường `tier?: string`
  - `Response("ALL_MODELS_EXHAUSTED", { status: 429 })` khi cả chuỗi cạn
  - Chuỗi lỗi `"MODEL_EXHAUSTED"` qua `onError` của `toUIMessageStream`
  - `messageMetadata` gắn `{ model: string }` vào sự kiện `finish`

- [ ] **Step 1: Bỏ hằng số cũ, thêm import**

Trong `src/app/api/chat/route.ts`, **xoá** dòng 23:

```ts
const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
```

Thêm vào khối import:

```ts
import { toModelTier, TITLE_MODEL } from "@/lib/models";
import { classifyModelError, pickModel, recordCooldown } from "@/lib/model-cooldown";
```

- [ ] **Step 2: Đổi model của hàm đặt tiêu đề**

Trong `generateChatTitle`, đổi `model: google(GEMINI_MODEL)` thành:

```ts
      model: google(TITLE_MODEL),
```

Không đổi gì khác trong hàm đó — `maxRetries: 1` và phương án dự phòng giữ nguyên.

- [ ] **Step 3: Nhận `tier` từ body**

Sửa phần destructure ở đầu `POST`:

```ts
    const {
      messages,
      chatId,
      truncateAfterMessageId,
      tier,
    }: {
      messages?: UIMessage[];
      chatId?: string;
      truncateAfterMessageId?: string;
      tier?: unknown;
    } = await req.json();
```

`tier` khai là `unknown` chứ không phải `string`: nó đến từ client, và khai đúng kiểu thật của nó buộc người đọc phải đi qua `toModelTier`.

- [ ] **Step 4: Chọn model sau khi đã kiểm quyền sở hữu**

Ngay SAU khối kiểm `chatSession.length === 0` và TRƯỚC dòng `const lastUserMessage = ...`, thêm:

```ts
    // Chọn model SAU khi đã kiểm quyền sở hữu: chỉ tới đây mới chắc chắn request
    // này hợp lệ và đáng tiêu một lượt gọi.
    //
    // Cả chuỗi cạn thì trả lỗi ngay tại đây — đây là đường báo lỗi DUY NHẤT còn
    // đặt được HTTP status, vì mọi lỗi sau khi streamText chạy đều xảy ra khi
    // header đã gửi đi rồi.
    const selectedModel = await pickModel(toModelTier(tier));
    if (!selectedModel) {
      return new Response("ALL_MODELS_EXHAUSTED", { status: 429 });
    }
```

- [ ] **Step 5: Dùng model đã chọn cho `streamText`**

Đổi `model: google(GEMINI_MODEL)` trong `streamText` thành:

```ts
      model: google(selectedModel.id),
```

- [ ] **Step 6: Gắn metadata, bắt lỗi, ghi model xuống DB**

Trong `result.toUIMessageStream({ ... })`, thêm hai option cạnh `onFinish`:

```ts
        // Model THẬT SỰ trả lời đi kèm sự kiện `finish` để client hiện nhãn
        // ngay, không phải đợi tải lại trang.
        messageMetadata: ({ part }) =>
          part.type === "finish" ? { model: selectedModel.id } : undefined,

        // Lỗi hạn mức xuất hiện Ở ĐÂY, sau khi Response đã trả và header đã gửi
        // — không đặt được status nữa. Chuỗi trả về từ callback này chính là
        // `error.message` mà client nhận được, cùng cơ chế mà
        // "ATTACHMENTS_TOO_LARGE" đang dùng.
        //
        // KHÔNG await được (callback phải trả string đồng bộ). Đua giữa lệnh ghi
        // và lượt gửi lại của client là chấp nhận được: trước khi tới được
        // pickModel, lượt gửi lại phải đi qua mạng, qua supabase.auth.getUser()
        // và qua truy vấn quyền sở hữu — thừa thời gian cho một lệnh upsert đã
        // khởi động từ trước. Và nếu có thua đi nữa thì client còn một lần thử
        // nữa (xem chat-client.tsx).
        onError: (error) => {
          if (!classifyModelError(error)) {
            console.error("Lỗi khi sinh câu trả lời:", error);
            return "Đã có lỗi khi tạo câu trả lời. Vui lòng thử lại.";
          }
          void recordCooldown(selectedModel.id, error).catch((cause) => {
            console.error("Không ghi được cooldown:", cause);
          });
          return "MODEL_EXHAUSTED";
        },
```

Trong `onFinish` của `toUIMessageStream`, thêm `model` vào lệnh insert tin nhắn trợ lý:

```ts
                .values({
                  id: responseMessage.id,
                  chatId,
                  role: "assistant",
                  content: responseText,
                  attachments: responseAttachments,
                  model: selectedModel.id,
                })
```

- [ ] **Step 7: Bỏ `GEMINI_MODEL` khỏi `.env.example`**

Xoá hai dòng:

```
# Model Gemini dùng cho chat (mặc định: gemini-3.5-flash-lite)
GEMINI_MODEL=gemini-3.5-flash-lite
```

AGENTS.md yêu cầu `.env.example` khớp với những biến thật sự được đọc qua `process.env` trong `src/`. Sau task này không còn chỗ nào đọc `GEMINI_MODEL`.

Kiểm lại:

```bash
grep -rn "GEMINI_MODEL" src/ .env.example
```

Expected: không có kết quả nào.

- [ ] **Step 8: Kiểm tra biên dịch và lint**

```bash
npm run lint && npx tsc --noEmit && npm test
```

Expected: lint 0 problems, không lỗi kiểu, toàn bộ test xanh.

- [ ] **Step 9: Commit**

```bash
git add src/app/api/chat/route.ts .env.example
git commit -m "Pick a model that still has quota before spending a call on it"
```

---

## Task 6: Nút chọn bậc

**Files:**
- Create: `src/components/chat/model-picker.tsx`
- Modify: `src/components/chat/chat-input.tsx`
- Modify: `src/components/chat/chat-client.tsx`

**Interfaces:**
- Consumes: `MODEL_TIERS`, `DEFAULT_TIER`, `isModelTier`, `type ModelTier` từ `@/lib/models`
- Produces:
  - `<ModelPicker value={tier} onChange={(tier: ModelTier) => void} />`
  - `MODEL_TIER_STORAGE_KEY = "model_tier"` xuất từ `model-picker.tsx`
  - `chat-input.tsx` nhận thêm prop `tier: ModelTier` và `onTierChange: (tier: ModelTier) => void`

- [ ] **Step 1: Viết `src/components/chat/model-picker.tsx`**

```tsx
"use client";

import { useState } from "react";
import { ChevronDown, Zap, Sparkles } from "lucide-react";
import { MODEL_TIERS, type ModelTier } from "@/lib/models";

export const MODEL_TIER_STORAGE_KEY = "model_tier";

const TIER_ICONS: Record<ModelTier, typeof Zap> = {
  fast: Zap,
  smart: Sparkles,
};

interface ModelPickerProps {
  value: ModelTier;
  onChange: (tier: ModelTier) => void;
  disabled?: boolean;
}

/**
 * Nút chọn bậc chất lượng.
 *
 * Nút thu gọn CHỈ ghi tên bậc, không bao giờ ghi tên một model cụ thể. Ghi
 * "Gemini 3.7 Flash" rồi để mắt xích dự phòng trả lời là nói sai với người
 * dùng — và người phỏng vấn là người dễ phát hiện nhất. Menu mở ra thì bày cả
 * chuỗi, nên không có gì bị giấu: người dùng thấy đúng những model có thể trả
 * lời, còn nhãn dưới mỗi câu trả lời cho biết model nào đã trả lời thật.
 */
export default function ModelPicker({ value, onChange, disabled }: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const ActiveIcon = TIER_ICONS[value];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        disabled={disabled}
        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition cursor-pointer hover:bg-nc-sidebar-hover disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ color: "var(--nc-sidebar-muted)" }}
        title="Chọn mức chất lượng"
      >
        <ActiveIcon className="h-3.5 w-3.5" />
        <span>{MODEL_TIERS[value].label}</span>
        <ChevronDown className="h-3 w-3" />
      </button>

      {open && (
        <>
          {/* Lớp phủ bắt cú bấm ra ngoài. Cùng khuôn với menu dấu cộng trong
              chat-input.tsx — z thấp hơn menu để menu vẫn bấm được. */}
          <div className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div
            className="absolute bottom-full left-0 z-50 mb-2 w-72 overflow-hidden rounded-xl border shadow-lg"
            style={{
              background: "var(--nc-sidebar-bg)",
              borderColor: "var(--nc-border)",
            }}
          >
            {(Object.keys(MODEL_TIERS) as ModelTier[]).map((tier) => {
              const Icon = TIER_ICONS[tier];
              const isActive = tier === value;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => {
                    onChange(tier);
                    setOpen(false);
                  }}
                  className={`flex w-full flex-col gap-1 px-3 py-2.5 text-left transition cursor-pointer hover:bg-nc-sidebar-hover ${
                    isActive ? "bg-nc-sidebar-hover" : ""
                  }`}
                >
                  <span
                    className="flex items-center gap-2 text-sm"
                    style={{ color: "var(--nc-msg-text)" }}
                  >
                    <Icon className="h-4 w-4" />
                    {MODEL_TIERS[tier].label}
                  </span>
                  {/* Bày cả chuỗi là CỐ Ý. Nó vừa trung thực về việc mắt xích nào
                      cũng có thể trả lời, vừa cho người xem thấy tính năng này có
                      suy nghĩ đằng sau chứ không phải chỉ đổi một chuỗi id. */}
                  <span className="text-xs" style={{ color: "var(--nc-sidebar-muted)" }}>
                    {MODEL_TIERS[tier].chain.map((link) => link.name).join(" → ")}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Nhúng vào `chat-input.tsx`**

Thêm import:

```tsx
import ModelPicker from "./model-picker";
import type { ModelTier } from "@/lib/models";
```

Thêm hai prop vào `interface ChatInputProps`:

```tsx
  tier: ModelTier;
  onTierChange: (tier: ModelTier) => void;
```

Thêm vào danh sách destructure của `ChatInput`:

```tsx
  tier,
  onTierChange,
```

Đặt `<ModelPicker>` ngay trên `<form>`, bên trong `<div>` bọc ngoài ở dòng 216:

```tsx
      <div className="mb-1.5 flex items-center px-1">
        <ModelPicker value={tier} onChange={onTierChange} disabled={isLoading} />
      </div>
```

- [ ] **Step 3: Giữ lựa chọn trong `chat-client.tsx`**

Thêm import:

```tsx
import { DEFAULT_TIER, isModelTier, type ModelTier } from "@/lib/models";
import { MODEL_TIER_STORAGE_KEY } from "./model-picker";
```

Thêm state cạnh các state khác trong `ChatClient`:

```tsx
  // Lựa chọn model sống trong localStorage, giống `theme` và `sidebar_collapsed`
  // (chat-sidebar.tsx). Toàn cục chứ không theo từng đoạn chat: với vài tài
  // khoản thì gần như không ai mở lại đoạn chat cũ rồi bực vì nó đổi model,
  // trong khi một cột `chats.model` sẽ lan ra mọi route đụng tới chat.
  //
  // Khởi tạo bằng DEFAULT_TIER rồi mới đọc localStorage trong useEffect: đọc
  // thẳng trong lúc khởi tạo state sẽ khiến HTML dựng ở server khác với lần
  // render đầu ở client, tức lỗi hydration.
  const [tier, setTier] = useState<ModelTier>(DEFAULT_TIER);

  useEffect(() => {
    const saved = localStorage.getItem(MODEL_TIER_STORAGE_KEY);
    if (isModelTier(saved)) setTier(saved);
  }, []);

  const handleTierChange = useCallback((next: ModelTier) => {
    setTier(next);
    localStorage.setItem(MODEL_TIER_STORAGE_KEY, next);
  }, []);
```

Bảo đảm `useCallback` và `useEffect` đã có trong import từ `react`.

- [ ] **Step 4: Gửi `tier` lên server**

Trong `prepareSendMessagesRequest` (dòng ~125), thêm `tier` vào body và gỡ `metadata` khỏi từng tin nhắn:

```tsx
        prepareSendMessagesRequest: ({ messages, trigger, messageId, body }) => {
          const truncateAfterMessageId = computeTruncateAfterMessageId(trigger, messageId, messages);
          return {
            body: {
              ...body,
              // GỠ `metadata` trước khi gửi lên: nó chỉ chứa id model để hiện
              // nhãn, mà metadata đi theo request ở MỌI lượt — giữ lại là trả
              // tiền token để gửi cho model một thứ nó buộc phải bỏ qua. Đây
              // đúng là lý do dự án đã từ chối metadata cho `feedback`; gỡ ở
              // đây thì lý do đó không còn.
              messages: messages.map(({ metadata: _metadata, ...rest }) => rest),
              ...(truncateAfterMessageId ? { truncateAfterMessageId } : {}),
            },
          };
        },
```

`tier` không đi qua `body` tĩnh của transport được vì transport được `useMemo` theo `chatId` — đổi bậc sẽ không dựng lại transport. Thay vào đó truyền theo từng lượt gửi.

**Hai hàm này có chữ ký KHÁC nhau — đã kiểm trong `node_modules/ai/dist/index.d.ts`, đừng suy từ cái nọ sang cái kia:**

`sendMessage(message, options)` nhận **hai** tham số:

```tsx
        sendMessage({ text: trimmedText }, { body: { tier } });
```

`regenerate({ messageId, ...options })` nhận **một** tham số duy nhất, `body` nằm chung object với `messageId`:

```tsx
      regenerate({ messageId, body: { tier } });
```

Áp dụng cho cả **năm** lời gọi `sendMessage` (dòng ~267, ~269, ~272, ~298, ~300) và lời gọi `regenerate`.

Thêm `tier` vào mảng phụ thuộc của mọi `useCallback` bọc quanh các lời gọi đó — bỏ sót thì người dùng đổi bậc xong vẫn gửi đi bậc cũ, và không có gì báo lỗi.

- [ ] **Step 5: Truyền prop xuống `<ChatInput>`**

Tìm chỗ dựng `<ChatInput ... />` trong `chat-client.tsx` và thêm:

```tsx
          tier={tier}
          onTierChange={handleTierChange}
```

- [ ] **Step 6: Kiểm tra bằng mắt trong trình duyệt**

```bash
npm run dev
```

Mở `http://localhost:3000/chat`, đăng nhập, rồi kiểm bốn thứ:

1. Nút hiện "⚡ Nhanh" khi vào lần đầu
2. Bấm vào mở menu, thấy đủ hai bậc kèm cả chuỗi model
3. Chọn "Thông minh", tải lại trang, nút vẫn hiện "Thông minh"
4. Mở DevTools → Network → gửi một tin nhắn → xem request `/api/chat`, body có `"tier":"smart"`

- [ ] **Step 7: Commit**

```bash
git add src/components/chat/model-picker.tsx src/components/chat/chat-input.tsx src/components/chat/chat-client.tsx
git commit -m "Let people pick a quality tier, and show what is behind each one"
```

---

## Task 7: Nhãn model và tự gửi lại

**Files:**
- Modify: `src/components/chat/chat-client.tsx` (metadata cho tin nhắn cũ, tự gửi lại, thông báo lỗi)
- Modify: `src/components/chat/chat-messages.tsx` (chuyển `model` xuống)
- Modify: `src/components/chat/chat-message.tsx` (hiện nhãn)

**Interfaces:**
- Consumes: `getModelDisplayName` từ `@/lib/models`; `messages.model` từ Task 2; `messageMetadata` từ Task 5
- Produces: `ChatMessage` nhận `message.model?: string | null`

- [ ] **Step 1: Gắn metadata cho tin nhắn tải từ DB**

Trong `chat-client.tsx`, ở `initialUIMessages` (dòng ~95), thêm `metadata`:

```tsx
        .map((m) => ({
          id: m.id,
          role: m.role,
          // Cùng hình dạng với metadata mà server gắn lúc stream, nên
          // chat-messages.tsx chỉ đọc `msg.metadata` và không cần biết tin nhắn
          // này đến từ luồng hay từ database.
          metadata: m.model ? { model: m.model } : undefined,
          parts: [
```

- [ ] **Step 2: Chuyển `model` xuống `ChatMessage`**

Trong `chat-messages.tsx`, trong object `message={{ ... }}` (dòng ~227), thêm sau `isStreaming`:

```tsx
                model: (msg.metadata as { model?: string } | undefined)?.model ?? null,
```

- [ ] **Step 3: Hiện nhãn trong `chat-message.tsx`**

Thêm import:

```tsx
import { getModelDisplayName } from "@/lib/models";
```

Thêm `model?: string | null` vào kiểu `message` trong `ChatMessageProps`.

Trong khối feedback bar (`{!isAnimating && (` ở dòng ~366), ngay SAU nút sao chép và TRƯỚC thẻ `</div>` đóng khối, thêm:

```tsx
              {!isUser && message.model && (
                <span
                  className="ml-1 text-[11px] select-none"
                  style={{ color: "var(--nc-sidebar-muted)" }}
                  title="Model đã tạo câu trả lời này"
                >
                  {getModelDisplayName(message.model)}
                </span>
              )}
```

Nhãn nằm trong khối `!isAnimating` là cố ý: hiện nó sớm hơn sẽ khiến hàng nút nhảy vị trí khi phần chữ còn lại hiện nốt.

- [ ] **Step 4: Tự gửi lại khi model chết**

Trong `chat-client.tsx`, thêm một ref đếm số lần đã thử lại, cạnh `didWaitForTitle`:

```tsx
  // Đếm số lần đã tự gửi lại vì model chết. Có TRẦN là bắt buộc: không có nó,
  // một chuỗi cạn sạch sẽ khiến client và server ping-pong vô hạn.
  //
  // Trần 2 chứ không phải bằng độ dài chuỗi: mỗi tin nhắn chỉ cần tìm ra MỘT
  // model còn sống, và cooldown thì ở lại trong database — nên lượt sau đã bỏ
  // qua sẵn những model vừa chết. Trường hợp xấu nhất là người dùng thấy một
  // lỗi và bấm gửi lại.
  const modelRetriesRef = useRef(0);
```

Sửa `onError` của `useChat`:

```tsx
    onError: (err) => {
      console.error("Chat error:", err);

      if (err.message.includes("MODEL_EXHAUSTED") && modelRetriesRef.current < 2) {
        modelRetriesRef.current += 1;
        // Chờ một nhịp trước khi gửi lại: lệnh ghi cooldown ở server không
        // await được (onError phải trả string đồng bộ), nên cho nó thời gian
        // đáp xuống trước khi lượt sau đọc bảng.
        // Không truyền messageId: theo tài liệu của SDK, thiếu nó thì tin nhắn
        // trợ lý CUỐI CÙNG được tạo lại — đúng cái vừa chết. Và `body` nằm
        // chung object với messageId, khác với sendMessage vốn nhận options
        // ở tham số thứ hai.
        setTimeout(() => regenerate({ body: { tier } }), 250);
      }
    },
```

Đặt lại bộ đếm khi một lượt thành công, trong `onFinish` của `useChat`:

```tsx
    onFinish: () => {
      modelRetriesRef.current = 0;
      router.refresh();
```

- [ ] **Step 5: Thông báo khi hết sạch model**

Trong khối `{error && (` (dòng ~357), thêm nhánh cho hai chuỗi mới. Sửa biểu thức chọn thông báo thành:

```tsx
            {/^Failed after \d+ attempts/.test(error.message)
              ? "Không kết nối được với máy chủ. Vui lòng thử lại."
              : error.message.includes("ALL_MODELS_EXHAUSTED")
                ? "Hôm nay đã hết lượt cho mức chất lượng này. Thử đổi sang mức khác, hoặc quay lại sau."
                : error.message.includes("MODEL_EXHAUSTED")
                  ? "Model đang bận. Đang thử model khác…"
                  : error.message.includes("ATTACHMENTS_TOO_LARGE")
                    ? "Tệp đính kèm quá lớn."
                    : error.message}
```

Giữ nguyên điều kiện hiện nút "Thử lại" đang có, chỉ thêm `ALL_MODELS_EXHAUSTED` vào danh sách những lỗi KHÔNG hiện nút đó — bấm thử lại khi cả chuỗi đã cạn chỉ dẫn tới đúng thông báo cũ.

- [ ] **Step 6: Chạy toàn bộ kiểm tra**

```bash
npm run lint && npx tsc --noEmit && npm test && npm run build
```

Expected: lint 0 problems, không lỗi kiểu, test xanh, build thành công.

- [ ] **Step 7: Kiểm tra bằng mắt**

```bash
npm run dev
```

1. Gửi một tin nhắn ở bậc "Nhanh" → dưới câu trả lời hiện "Gemini 3.5 Flash Lite"
2. Đổi sang "Thông minh", gửi tiếp → hiện "Gemini 3.7 Flash"
3. Tải lại trang → **cả hai nhãn vẫn còn** (đây là phần chứng minh cột DB hoạt động, không phải chỉ metadata trong bộ nhớ)
4. Cuộn lên một đoạn chat cũ có từ trước → **không có nhãn nào**, và không có ô trống lạ mắt

Kiểm đường dự phòng mà không cần đợi hết quota thật — cấm tay mắt xích đầu:

```bash
docker compose exec -T db psql -U novachat -d novachat -c "INSERT INTO model_cooldowns (model, until, reason) VALUES ('gemini-3.5-flash-lite', now() + interval '10 minutes', 'thử tay');"
```

Gửi một tin nhắn ở bậc "Nhanh" → phải nhận được câu trả lời, và nhãn ghi **"Gemini 3.1 Flash Lite"**. Dọn sau khi thử:

```bash
docker compose exec -T db psql -U novachat -d novachat -c "DELETE FROM model_cooldowns;"
```

*(Câu lệnh trên chạy vào database TEST trong Docker. Nếu dev server đang trỏ vào Supabase thì phải chèn hàng đó vào database Supabase mới thấy tác dụng — kiểm `DATABASE_URL` trong `.env.local` trước.)*

- [ ] **Step 8: Commit**

```bash
git add src/components/chat/chat-client.tsx src/components/chat/chat-messages.tsx src/components/chat/chat-message.tsx
git commit -m "Say which model answered, and quietly move on when one runs dry"
```

---

## Sau khi xong cả 7 task

- [ ] Chạy lại toàn bộ: `npm run lint && npx tsc --noEmit && npm test && npm run build`
- [ ] Mở PR về `main`
- [ ] **Ghi vào phần mô tả PR:** production database cần chạy migration `0011`, `0012`, `0013` trước khi deploy, cộng với `0009` và `0010` vốn đã nợ từ tính năng chia sẻ link.
- [ ] **Ghi vào phần mô tả PR:** hằng số `QUOTA_RESET_UTC_HOUR` trong `src/lib/model-cooldown.ts` đang là 8 và **chưa được kiểm chứng**. Xem biểu đồ RPD trong AI Studio để chốt, rồi sửa đúng một dòng đó.
