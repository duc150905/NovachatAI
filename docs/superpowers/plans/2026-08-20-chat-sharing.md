# Kế hoạch triển khai: chia sẻ cuộc trò chuyện bằng link công khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng tạo được link công khai cho một cuộc trò chuyện, ai có link đều xem được mà không cần đăng nhập, và tự xoá link đó khi muốn.

**Architecture:** Lúc bấm chia sẻ, toàn bộ tiêu đề và tin nhắn được **chép** sang một dòng trong bảng `shared_chats` — từ đó bản chia sẻ độc lập hoàn toàn với đoạn chat gốc. Trang `/share/<id>` là server component đọc thẳng dòng đó, không qua xác thực. Phần render markdown được tách khỏi `chat-message.tsx` để hai nơi dùng chung đúng một bộ.

**Tech Stack:** Next.js 16.2.6 App Router, React 19, Drizzle ORM + `postgres`, Tailwind v4, `react-markdown` + `remark-gfm`, Vitest trên Postgres thật trong Docker.

**Spec:** `docs/superpowers/specs/2026-08-20-chat-sharing-design.md`

**Nhánh:** `chat-sharing` (đã tồn tại, spec đã commit ở `11f718f`).

## Global Constraints

- **Quyền sở hữu kiểm trong code ở MỌI chỗ chạm bảng `shared_chats`** — `eq(sharedChats.userId, user.id)`. RLS là lớp thứ hai, không phải lớp duy nhất (quy ước AGENTS.md, vì `chats.user_id` không có khoá ngoại tới `auth.users`).
- **Mọi thay đổi schema phải kèm migration** trong `supabase/migrations/`. Không sửa tay database.
- **Bản chép KHÔNG mang theo `feedback` và `feedbackReason`** — đó là ý kiến riêng của chủ đoạn chat, không phải nội dung cuộc trò chuyện.
- **Xoá đoạn chat gốc thì link chết theo** (khoá ngoại `ON DELETE CASCADE`). Bản chép độc lập với *sửa* và *nhắn tiếp*, không độc lập với *xoá*.
- **Bấm chia sẻ lần nữa tạo link MỚI**, không dùng lại link cũ.
- **Trang công khai không được lộ danh tính chủ tài khoản** — không email, không tên, không ảnh đại diện.
- **Trang công khai phải có `noindex`.**
- Server action đặt cạnh route (`src/app/chat/actions.ts`), guard bằng `getRequiredUser()` — theo đúng các action sẵn có.
- Comment trong code viết tiếng Việt, giải thích **vì sao**. Commit message viết tiếng Anh, kết thúc bằng `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- Test cần Docker: `docker compose up -d` trước khi chạy `npm test`.

## File Structure

| Tệp | Trách nhiệm |
|---|---|
| `src/db/schema.ts` (**sửa**) | Thêm bảng `sharedChats` và kiểu `SharedMessage`. |
| `supabase/migrations/0009_*.sql` (**tạo, do drizzle-kit sinh**) | Tạo bảng. |
| `supabase/migrations/0010_shared_chats_rls.sql` (**tạo tay**) | Bật RLS + policy cho bảng mới. |
| `tests/helpers/db.ts` (**sửa**) | `resetTables` phải dọn cả bảng mới. |
| `src/app/chat/actions.ts` (**sửa**) | Bốn action: tạo, liệt kê, xoá một, xoá tất cả. |
| `tests/shared-chats.test.ts` (**tạo**) | Test cho bốn action + lời hứa đông cứng + CASCADE. |
| `src/components/chat/markdown-content.tsx` (**tạo**) | Bộ render markdown dùng chung, tách từ `chat-message.tsx`. |
| `src/components/chat/chat-message.tsx` (**sửa**) | Bỏ phần render markdown, dùng module mới. |
| `src/app/share/[shareId]/page.tsx` (**tạo**) | Trang xem công khai. |
| `src/middleware.ts` (**sửa**) | Loại `/share` khỏi matcher. |
| `src/components/chat/share-chat-dialog.tsx` (**tạo**) | Hộp thoại hiện link sau khi tạo. |
| `src/components/chat/chat-menu.tsx` (**sửa**) | Nối mục "Chia sẻ" vào việc thật. |
| `src/components/chat/public-links-dialog.tsx` (**tạo**) | Hộp thoại quản lý link đã tạo. |
| `src/components/chat/chat-sidebar.tsx` (**sửa**) | Thêm mục "Link công khai của bạn" vào popup cài đặt. |

## Bẫy đã biết trước

Ba thứ sẽ làm mất thời gian nếu không nói trước:

1. **`drizzle-kit generate` KHÔNG sinh RLS.** Migration RLS phải viết tay, và **phải tự thêm một entry vào `supabase/migrations/meta/_journal.json`** — drizzle-kit không biết tệp viết tay tồn tại, còn helper test thì chạy migration theo journal, nên thiếu entry là migration đó âm thầm không chạy. Hai migration `0005_enable_rls` và `0006_rls_policies` đã làm đúng như vậy, xem chúng làm mẫu.
2. **`resetTables` trong `tests/helpers/db.ts` liệt kê tên bảng bằng tay.** Quên thêm bảng mới thì dữ liệu rò rỉ giữa các test, và triệu chứng là test đỏ ở chỗ chẳng liên quan gì.
3. **`MARKDOWN_COMPONENTS` phải ở phạm vi module.** Comment sẵn có trong `chat-message.tsx` giải thích: react-markdown dùng các hàm này làm *kiểu element*, khai trong JSX thì mỗi lần render lại tạo identity mới, React unmount/remount cả cây con và người dùng **mất phần văn bản đang bôi đen**. Tách sang tệp mới vẫn phải giữ ở phạm vi module.

---

### Task 1: Bảng `shared_chats` và migration

**Files:**
- Modify: `src/db/schema.ts`
- Create: `supabase/migrations/0009_<tên do drizzle sinh>.sql`
- Create: `supabase/migrations/0010_shared_chats_rls.sql`
- Modify: `supabase/migrations/meta/_journal.json`
- Modify: `tests/helpers/db.ts:73`
- Test: `tests/shared-chats.test.ts`

**Interfaces:**
- Produces:
  - `sharedChats` — bảng Drizzle, export từ `src/db/schema.ts`.
  - `type SharedMessage = { id: string; role: "system" | "user" | "assistant" | "tool"; content: string; attachments: MessageAttachment[] | null; createdAt: string }` — export từ `src/db/schema.ts`.

- [ ] **Bước 1: Thêm bảng vào `src/db/schema.ts`**

Thêm vào cuối tệp, sau bảng `messages`:

```ts
/**
 * Một tin nhắn trong BẢN CHÉP của cuộc trò chuyện đã chia sẻ.
 *
 * `createdAt` là chuỗi ISO chứ không phải Date: jsonb không có kiểu ngày, nên
 * giá trị đọc ra khỏi cột luôn là chuỗi. Khai đúng như thứ thật sự nằm trong
 * cột, thay vì khai Date rồi để chỗ dùng tự vỡ.
 *
 * KHÔNG có `feedback`: like/dislike là ý kiến riêng của chủ đoạn chat về câu
 * trả lời, không phải nội dung cuộc trò chuyện, nên không đi ra ngoài.
 */
export type SharedMessage = {
  id: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments: MessageAttachment[] | null;
  createdAt: string;
};

/**
 * Bản chép đông cứng của một cuộc trò chuyện tại thời điểm bấm chia sẻ.
 *
 * Vì sao CHÉP chứ không trỏ về `messages` kèm mốc thời gian: sửa một tin nhắn
 * cũ sẽ xoá sạch mọi tin nhắn sau nó (`truncateAfterMessageId` trong
 * api/chat/route.ts), nên cách lọc theo mốc sẽ khiến nửa cuối cuộc trò chuyện
 * biến mất khỏi link đã gửi đi, không báo trước ai.
 */
export const sharedChats = pgTable(
  "shared_chats",
  {
    // Chính là mã trong link công khai. uuid v4 = 122 bit ngẫu nhiên, không dò
    // ra được — và đây là lớp bảo vệ DUY NHẤT của trang công khai.
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    // CASCADE: xoá đoạn chat là xoá luôn link. "Xoá" mà thứ đó vẫn nằm công
    // khai trên mạng là một cái bẫy quyền riêng tư.
    chatId: uuid("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    messages: jsonb("messages").$type<SharedMessage[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Hộp thoại quản lý liệt kê link của một người, mới nhất trước.
    index("shared_chats_user_id_created_at_idx").on(table.userId, table.createdAt),
  ]
);
```

- [ ] **Bước 2: Sinh migration tạo bảng**

```bash
npx drizzle-kit generate
```

Sinh ra `supabase/migrations/0009_<tên ngẫu nhiên>.sql` và tự thêm entry vào journal. Mở tệp `.sql` đọc lại: phải có `CREATE TABLE "shared_chats"`, khoá ngoại `ON DELETE cascade`, và `CREATE INDEX`.

- [ ] **Bước 3: Viết tay migration RLS**

Tạo `supabase/migrations/0010_shared_chats_rls.sql`:

```sql
-- RLS cho bảng shared_chats, theo đúng khuôn của 0005 + 0006.
--
-- Bảng này KHÔNG được để hở dù nó chứa nội dung "đã công khai": link công khai
-- được bảo vệ bằng việc mã link không đoán ra được. Một bảng không RLS thì
-- PostgREST phơi nguyên bảng qua NEXT_PUBLIC_SUPABASE_ANON_KEY — thứ nằm sẵn
-- trong bundle client — và ai cũng đọc được TOÀN BỘ link của mọi người, biến
-- lớp bảo vệ duy nhất kia thành vô nghĩa.
--
-- Trang /share đọc bằng Drizzle qua DATABASE_URL (role `postgres`, BYPASSRLS)
-- nên không đi qua policy nào ở đây.
ALTER TABLE "shared_chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "shared_chats_select_own" ON "shared_chats"
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "shared_chats_insert_own" ON "shared_chats"
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "shared_chats_delete_own" ON "shared_chats"
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
```

Không có policy UPDATE: bản chép là ảnh chụp, không ai được sửa nó — kể cả chủ sở hữu. Muốn nội dung khác thì tạo link mới.

- [ ] **Bước 4: Thêm entry vào journal bằng tay**

`drizzle-kit` không biết tệp viết tay tồn tại, mà helper test chạy migration **theo journal** — thiếu entry là migration này âm thầm không chạy.

Mở `supabase/migrations/meta/_journal.json`, thêm vào cuối mảng `entries` (giữ nguyên các entry cũ):

```json
    {
      "idx": 10,
      "version": "7",
      "when": 1787220000000,
      "tag": "0010_shared_chats_rls",
      "breakpoints": true
    }
```

`idx` phải là số tiếp theo sau entry cuối cùng đang có, và `tag` phải trùng **chính xác** tên tệp `.sql` (không có đuôi). Nếu bước 2 sinh ra idx khác 9 thì điều chỉnh cho khớp.

- [ ] **Bước 5: Cho `resetTables` dọn bảng mới**

`tests/helpers/db.ts`, sửa dòng 74:

```ts
export async function resetTables() {
  await testDb.execute(
    sql`TRUNCATE TABLE "shared_chats", "messages", "chats" RESTART IDENTITY CASCADE`
  );
}
```

- [ ] **Bước 6: Viết test cho migration và ràng buộc CASCADE**

Tạo `tests/shared-chats.test.ts`:

```ts
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, sharedChats } from "@/db/schema";

const USER_A = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
});
afterAll(async () => {
  await closeTestDb();
});

describe("bảng shared_chats", () => {
  it("xoá đoạn chat gốc thì link chia sẻ biến mất theo", async () => {
    const [chat] = await testDb
      .insert(chats)
      .values({ userId: USER_A, title: "Đoạn chat thử" })
      .returning();

    const [share] = await testDb
      .insert(sharedChats)
      .values({
        userId: USER_A,
        chatId: chat.id,
        title: "Đoạn chat thử",
        messages: [
          {
            id: "m1",
            role: "user",
            content: "Xin chào",
            attachments: null,
            createdAt: new Date().toISOString(),
          },
        ],
      })
      .returning();

    expect(share.id).toBeTruthy();

    await testDb.delete(chats).where(eq(chats.id, chat.id));

    const rows = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, share.id));
    expect(rows).toHaveLength(0);
  });
});
```

Test này kiểm **ràng buộc thật trong database**, không phải khai báo trong TypeScript — đúng thứ mà việc chạy migration thật trong test sinh ra để bắt.

- [ ] **Bước 7: Chạy test**

```bash
docker compose up -d
```

```bash
npm test
```

Kỳ vọng: test mới PASS, 13 test cũ vẫn PASS. Nếu báo không kết nối được database thì Docker Desktop chưa chạy.

- [ ] **Bước 8: Commit**

```bash
git add src/db/schema.ts supabase/migrations tests/helpers/db.ts tests/shared-chats.test.ts && git commit -F - << 'EOF'
Add the table a shared conversation gets copied into

The snapshot is a copy rather than a pointer plus a timestamp, because
editing an old message deletes every message after it — a time filter would
quietly drop the second half of a link someone had already sent out.

Deleting the chat still deletes its links. A chat you deleted that stays
readable on the internet is a trap, not a feature.

RLS is enabled with its own migration, hand-written and hand-journaled the
way 0005 and 0006 were, because drizzle-kit does not generate policies. The
table holds every share link of every user; without RLS, PostgREST would
serve it to the anon key that ships inside the client bundle.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 2: Bốn server action

**Files:**
- Modify: `src/app/chat/actions.ts`
- Test: `tests/shared-chats.test.ts`

**Interfaces:**
- Consumes: `sharedChats`, `SharedMessage` từ Task 1; `getRequiredUser()` đã có sẵn trong `actions.ts`.
- Produces (export từ `src/app/chat/actions.ts`):
  - `createSharedChat(chatId: string): Promise<string>` — trả về id của link.
  - `getSharedChats(): Promise<SharedChatSummary[]>`
  - `deleteSharedChat(shareId: string): Promise<void>`
  - `deleteAllSharedChats(): Promise<void>`
  - `type SharedChatSummary = { id: string; chatId: string; title: string; createdAt: Date }`

- [ ] **Bước 1: Viết test TRƯỚC, cho cả bốn action**

Thêm vào `tests/shared-chats.test.ts`. Lưu ý phần `vi.mock` phải đặt ở đầu tệp, cạnh các import — đây là cách các test sẵn có giả lập danh tính người gọi:

```ts
// Thêm `vi` vào dòng import vitest đã có ở đầu tệp:
//   import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// và thêm `messages` vào import schema:
//   import { chats, messages, sharedChats } from "@/db/schema";

let currentUserId = "";

// Supabase Auth là dịch vụ ngoài, cần mạng và một phiên đăng nhập thật. Đây là
// ranh giới DUY NHẤT bị giả lập: database thật, SQL thật, chỉ danh tính là dựng.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const USER_B = "22222222-2222-2222-2222-222222222222";

async function seedConversation(userId: string) {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId, title: "Bàn về Next.js" })
    .returning();
  await testDb.insert(messages).values([
    { id: "m1", chatId: chat.id, role: "user", content: "Câu hỏi một" },
    {
      id: "m2",
      chatId: chat.id,
      role: "assistant",
      content: "Trả lời một",
      feedback: "up",
    },
  ]);
  return chat.id;
}

describe("createSharedChat", () => {
  it("chép đúng tiêu đề và tin nhắn, theo đúng thứ tự", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/actions");

    const shareId = await createSharedChat(chatId);

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(row.title).toBe("Bàn về Next.js");
    expect(row.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(row.messages[1].content).toBe("Trả lời một");
  });

  it("KHÔNG chép like/dislike ra bản công khai", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/actions");

    const shareId = await createSharedChat(chatId);

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    for (const message of row.messages) {
      expect(message).not.toHaveProperty("feedback");
      expect(message).not.toHaveProperty("feedbackReason");
    }
  });

  it("không chia sẻ được đoạn chat của người khác", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/actions");

    currentUserId = USER_B;
    await expect(createSharedChat(chatId)).rejects.toThrow();

    const rows = await testDb.select().from(sharedChats);
    expect(rows).toHaveLength(0);
  });

  it("sửa tin nhắn trong đoạn chat gốc KHÔNG làm đổi bản đã chia sẻ", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/actions");
    const shareId = await createSharedChat(chatId);

    // Đúng thứ api/chat/route.ts làm khi người dùng sửa một tin nhắn cũ:
    // xoá tin nhắn phía sau rồi ghi lại nội dung mới.
    await testDb.delete(messages).where(eq(messages.id, "m2"));
    await testDb
      .update(messages)
      .set({ content: "Câu hỏi đã sửa" })
      .where(eq(messages.id, "m1"));

    const [row] = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(row.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(row.messages[0].content).toBe("Câu hỏi một");
  });

  it("bấm chia sẻ hai lần tạo ra hai link khác nhau", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat } = await import("@/app/chat/actions");

    const first = await createSharedChat(chatId);
    const second = await createSharedChat(chatId);

    expect(first).not.toBe(second);
    expect(await testDb.select().from(sharedChats)).toHaveLength(2);
  });
});

describe("getSharedChats", () => {
  it("chỉ trả link của chính mình", async () => {
    currentUserId = USER_A;
    const chatA = await seedConversation(USER_A);
    const { createSharedChat, getSharedChats } = await import("@/app/chat/actions");
    await createSharedChat(chatA);

    currentUserId = USER_B;
    const chatB = await seedConversation(USER_B);
    await createSharedChat(chatB);

    const mine = await getSharedChats();
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toBe("Bàn về Next.js");

    currentUserId = USER_A;
    expect(await getSharedChats()).toHaveLength(1);
  });
});

describe("deleteSharedChat", () => {
  it("người khác KHÔNG xoá được link của mình", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat, deleteSharedChat } = await import("@/app/chat/actions");
    const shareId = await createSharedChat(chatId);

    currentUserId = USER_B;
    await deleteSharedChat(shareId);

    const rows = await testDb
      .select()
      .from(sharedChats)
      .where(eq(sharedChats.id, shareId));
    expect(rows).toHaveLength(1);
  });

  it("chủ sở hữu xoá được link của mình", async () => {
    currentUserId = USER_A;
    const chatId = await seedConversation(USER_A);
    const { createSharedChat, deleteSharedChat } = await import("@/app/chat/actions");
    const shareId = await createSharedChat(chatId);

    await deleteSharedChat(shareId);

    expect(await testDb.select().from(sharedChats)).toHaveLength(0);
  });
});

describe("deleteAllSharedChats", () => {
  it("chỉ xoá link của người gọi, không đụng của người khác", async () => {
    currentUserId = USER_A;
    const chatA = await seedConversation(USER_A);
    const { createSharedChat, deleteAllSharedChats } = await import("@/app/chat/actions");
    await createSharedChat(chatA);
    await createSharedChat(chatA);

    currentUserId = USER_B;
    const chatB = await seedConversation(USER_B);
    await createSharedChat(chatB);

    currentUserId = USER_A;
    await deleteAllSharedChats();

    const left = await testDb.select().from(sharedChats);
    expect(left).toHaveLength(1);
    expect(left[0].userId).toBe(USER_B);
  });
});
```

- [ ] **Bước 2: Chạy test cho chắc là ĐỎ**

```bash
npm test
```

Kỳ vọng: các test mới FAIL vì `createSharedChat` chưa tồn tại. Nếu có test nào PASS ngay thì test đó viết sai — sửa test trước khi viết code.

- [ ] **Bước 3: Viết bốn action**

Thêm vào cuối `src/app/chat/actions.ts`. Nhớ bổ sung `sharedChats` và `type SharedMessage` vào khối import từ `@/db/schema` ở đầu tệp:

```ts
export type SharedChatSummary = {
  id: string;
  chatId: string;
  title: string;
  createdAt: Date;
};

/**
 * Chép cuộc trò chuyện thành một bản công khai đông cứng, trả về mã link.
 *
 * Mỗi lần gọi tạo một link MỚI. Hai lần bấm ở hai thời điểm là hai nội dung
 * khác nhau; gộp chung vào một link thì một trong hai phải bị bóp méo.
 */
export async function createSharedChat(chatId: string): Promise<string> {
  const user = await getRequiredUser();

  // Kiểm quyền sở hữu TRƯỚC khi đọc tin nhắn: không có bước này thì ai biết
  // chatId của người khác cũng chép được cuộc trò chuyện của họ ra link công khai.
  const [chat] = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, user.id)))
    .limit(1);

  if (!chat) throw new Error("Không tìm thấy cuộc trò chuyện");

  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(asc(messages.createdAt));

  // Liệt kê từng trường thay vì trải cả hàng: `feedback` và `feedbackReason`
  // không được đi ra ngoài, và cách viết này khiến việc thêm cột mới vào bảng
  // messages KHÔNG tự động rò rỉ cột đó ra trang công khai.
  const snapshot: SharedMessage[] = rows.map((row) => ({
    id: row.id,
    role: row.role,
    content: row.content,
    attachments: row.attachments ?? null,
    createdAt: row.createdAt.toISOString(),
  }));

  const [share] = await db
    .insert(sharedChats)
    .values({
      userId: user.id,
      chatId,
      title: chat.title,
      messages: snapshot,
    })
    .returning({ id: sharedChats.id });

  return share.id;
}

/** Danh sách link công khai của người đang đăng nhập, mới nhất trước. */
export async function getSharedChats(): Promise<SharedChatSummary[]> {
  const user = await getRequiredUser();

  return db
    .select({
      id: sharedChats.id,
      chatId: sharedChats.chatId,
      title: sharedChats.title,
      createdAt: sharedChats.createdAt,
    })
    .from(sharedChats)
    .where(eq(sharedChats.userId, user.id))
    .orderBy(desc(sharedChats.createdAt));
}

/**
 * Xoá một link. Điều kiện `userId` nằm ngay trong câu WHERE chứ không phải một
 * lệnh kiểm riêng phía trên: gộp vào một câu thì không có khe hở nào giữa lúc
 * kiểm và lúc xoá, và xoá nhầm là mất vĩnh viễn.
 */
export async function deleteSharedChat(shareId: string): Promise<void> {
  const user = await getRequiredUser();
  await db
    .delete(sharedChats)
    .where(and(eq(sharedChats.id, shareId), eq(sharedChats.userId, user.id)));
  revalidatePath("/chat");
}

/** Xoá mọi link của người đang đăng nhập. */
export async function deleteAllSharedChats(): Promise<void> {
  const user = await getRequiredUser();
  await db.delete(sharedChats).where(eq(sharedChats.userId, user.id));
  revalidatePath("/chat");
}
```

- [ ] **Bước 4: Chạy test cho tới khi XANH**

```bash
npm test
```

Kỳ vọng: tất cả PASS, kể cả 13 test cũ.

- [ ] **Bước 5: Lint và kiểm kiểu**

```bash
npm run lint
```

```bash
npx tsc --noEmit
```

Kỳ vọng: cả hai sạch.

- [ ] **Bước 6: Commit**

```bash
git add src/app/chat/actions.ts tests/shared-chats.test.ts && git commit -F - << 'EOF'
Copy a conversation into a share link, and let its owner delete it

createSharedChat lists the fields it copies one by one instead of spreading
the row, so a column added to messages later cannot leak itself onto a public
page by accident. Feedback is the column that must not travel: it is the
owner's private opinion of an answer, not part of the conversation.

Ownership is checked before the messages are read, and the delete carries its
owner check inside the WHERE clause rather than in a separate lookup, so there
is no window between checking and deleting.

The test that matters most is the one where an old message is edited: it
proves the shared copy does not move when the original does.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 3: Tách bộ render markdown ra dùng chung

**Files:**
- Create: `src/components/chat/markdown-content.tsx`
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Produces: `MarkdownContent` (default export) nhận `{ children: string }`.

Task này **không đổi hành vi gì cả** — chỉ chuyển code sang tệp khác. Reviewer nên đọc nó như vậy: nếu giao diện đổi một chút nào, tức là đã làm sai.

- [ ] **Bước 1: Tạo `src/components/chat/markdown-content.tsx`**

Chuyển **nguyên vẹn** từ `chat-message.tsx` sang tệp mới, không sửa nội dung:

- `REMARK_PLUGINS` (dòng ~52)
- `MARKDOWN_COMPONENTS` (dòng ~53, kèm nguyên khối comment giải thích phía trên)
- `KEYWORDS`, `BUILTINS` (dòng ~553, ~562)
- `getTokenStyle` (dòng ~571)
- `highlightCode` (dòng ~608)
- `CodeBlock` (dòng ~646)

Đầu tệp mới:

```tsx
"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
```

(thêm các import lucide-react và hook mà những khối vừa chuyển thật sự dùng — TypeScript sẽ chỉ ra chính xác thiếu gì)

Cuối tệp mới:

```tsx
/**
 * Render markdown của một tin nhắn.
 *
 * Tách khỏi chat-message.tsx để trang chia sẻ công khai dùng lại ĐÚNG bộ render
 * này. Không viết bộ thứ hai: repo đã có bài học từ tính năng PDF, nơi hai
 * đường render cùng một markdown trôi khỏi nhau và lỗi chỉ lộ khi có người dùng
 * thật. Một nội dung, một bộ render.
 *
 * MARKDOWN_COMPONENTS phải ở phạm vi module, không phải object literal trong
 * JSX — xem comment tại chỗ khai báo nó.
 */
export default function MarkdownContent({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
      {children}
    </ReactMarkdown>
  );
}
```

- [ ] **Bước 2: Dùng nó trong `chat-message.tsx`**

Xoá các khối vừa chuyển đi khỏi `chat-message.tsx`, thêm import:

```tsx
import MarkdownContent from "./markdown-content";
```

Và thay chỗ dùng (dòng ~433):

```tsx
            <MarkdownContent>{markdownSource}</MarkdownContent>
```

- [ ] **Bước 3: Kiểm không sót và không thừa**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Kỳ vọng: cả hai sạch. ESLint sẽ báo nếu `chat-message.tsx` còn import gì không dùng nữa (`remarkGfm`, `ReactMarkdown`, các icon chỉ dùng trong `CodeBlock`) — **xoá hết**, đừng để lại import chết.

- [ ] **Bước 4: Nhìn bằng mắt rằng KHÔNG có gì đổi**

Chạy `npm run dev`, mở một đoạn chat đã có nội dung phong phú. Kiểm bốn thứ:

1. Khối code vẫn có màu (từ khoá, chuỗi, chú thích khác màu nhau).
2. Nút chép trong khối code vẫn bấm được.
3. Bảng markdown vẫn kẻ khung.
4. Gửi một tin nhắn mới và **bôi đen chữ trong lúc trợ lý đang trả lời** — phần bôi đen không được biến mất giữa chừng. Đây là thứ mà việc giữ `MARKDOWN_COMPONENTS` ở phạm vi module bảo vệ; làm sai bước 1 thì lỗi lộ ra đúng ở đây chứ không ở đâu khác.

- [ ] **Bước 5: Commit**

```bash
git add src/components/chat/markdown-content.tsx src/components/chat/chat-message.tsx && git commit -F - << 'EOF'
Lift the markdown renderer out of the message component

The public share page needs to render exactly what the chat renders, and
chat-message.tsx had the renderer tangled together with the feedback buttons,
the edit affordance and the regenerate confirmation — none of which belong on
a page a stranger opens.

Moved, not rewritten. A second renderer for the same markdown is how the PDF
export went wrong: two paths drifted and nothing caught it until a real person
looked at the output.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 4: Trang xem công khai `/share/[shareId]`

**Files:**
- Create: `src/app/share/[shareId]/page.tsx`
- Modify: `src/middleware.ts:20`

**Interfaces:**
- Consumes: `sharedChats`, `SharedMessage` (Task 1); `MarkdownContent` (Task 3).

- [ ] **Bước 1: Loại `/share` khỏi matcher của middleware**

`src/middleware.ts`, sửa chuỗi matcher — thêm `share/` vào nhóm loại trừ:

```ts
    "/((?!api/|share/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
```

Và nối thêm vào khối comment sẵn có phía trên:

```ts
     * - share/* — trang công khai, người xem KHÔNG có phiên đăng nhập. Để
     *   middleware chạy ở đây nghĩa là mỗi lượt xem phải chờ thêm một vòng gọi
     *   Supabase để kiểm một phiên vốn không tồn tại.
```

- [ ] **Bước 2: Viết trang**

Tạo `src/app/share/[shareId]/page.tsx`:

```tsx
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sharedChats } from "@/db/schema";
import MarkdownContent from "@/components/chat/markdown-content";
import type { Metadata } from "next";

// Trang công khai KHÔNG được lập chỉ mục. Gửi link cho một người không có nghĩa
// là muốn cả thế giới tra ra — ChatGPT từng để hàng nghìn đoạn chat riêng tư bị
// tìm thấy trên Google đúng vì thiếu dòng này.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function SharedChatPage({
  params,
}: {
  params: Promise<{ shareId: string }>;
}) {
  const { shareId } = await params;

  // Chặn trước khi chạm database: cột id là kiểu uuid, nên so nó với một chuỗi
  // bậy sẽ khiến Postgres ném lỗi kiểu và trang trả 500 thay vì 404. Ai gõ bừa
  // vào thanh địa chỉ cũng dựng được một trang lỗi 500 — vừa xấu, vừa nói cho
  // họ biết chuỗi nào là "sai định dạng" còn chuỗi nào là "đúng dạng nhưng
  // không tồn tại", tức lộ ra một chút thông tin để dò.
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shareId);
  if (!isUuid) notFound();

  // Không có bộ lọc theo user: đây chính là chỗ trang trở thành công khai. Thứ
  // bảo vệ nó là mã link 122 bit không đoán ra được.
  const [share] = await db
    .select()
    .from(sharedChats)
    .where(eq(sharedChats.id, shareId))
    .limit(1);

  // Link đã xoá và link chưa từng tồn tại phải nhìn GIỐNG HỆT nhau, để không ai
  // dò được sự tồn tại của một link bằng cách đọc thông báo lỗi.
  if (!share) notFound();

  return (
    <div className="min-h-screen bg-nc-main" style={{ color: "var(--nc-msg-text)" }}>
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <header className="mb-8 border-b pb-5" style={{ borderColor: "var(--nc-divider)" }}>
          <h1 className="text-2xl font-semibold tracking-tight">{share.title}</h1>
          {/* Chỉ tiêu đề và ngày. KHÔNG hiện email, tên hay ảnh đại diện của
              người chia sẻ — trang này ra thế giới, còn danh tính của họ không
              phải thứ họ chọn chia sẻ. */}
          <p className="mt-1.5 text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
            Chia sẻ ngày {share.createdAt.toLocaleDateString("vi-VN")}
          </p>
        </header>

        <div className="space-y-8">
          {share.messages.map((message) => (
            <article key={message.id}>
              <p
                className="mb-2 text-[13px] font-medium"
                style={{ color: "var(--nc-sb-muted)" }}
              >
                {message.role === "user" ? "Người dùng" : "NovaChat"}
              </p>

              {message.attachments && message.attachments.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {message.attachments.map((file, index) => (
                    <AttachmentPreview key={index} file={file} />
                  ))}
                </div>
              )}

              <div className="text-[15px] leading-relaxed break-words">
                <MarkdownContent>{message.content}</MarkdownContent>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Ảnh hiện thẳng, tệp khác hiện tên. Tệp đính kèm trong app này lưu dạng data
 * URL ngay trong database (xem src/lib/attachments.ts), nên trang công khai
 * hiện được chúng mà không cần quyền truy cập kho lưu trữ nào.
 */
function AttachmentPreview({
  file,
}: {
  file: { mediaType: string; filename?: string; url: string };
}) {
  if (file.mediaType.startsWith("image/")) {
    // Dùng <img> chứ không phải next/image: nguồn là data URL, không phải tệp
    // mà bộ tối ưu ảnh của Next có thể xử lý.
    // eslint-disable-next-line @next/next/no-img-element
    return (
      <img
        src={file.url}
        alt={file.filename ?? "Ảnh đính kèm"}
        className="max-h-64 rounded-xl border"
        style={{ borderColor: "var(--nc-divider)" }}
      />
    );
  }

  return (
    <span
      className="rounded-lg border px-2.5 py-1.5 text-[13px]"
      style={{ borderColor: "var(--nc-divider)" }}
    >
      {file.filename ?? "Tệp đính kèm"}
    </span>
  );
}
```

- [ ] **Bước 3: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

Kỳ vọng: cả hai sạch.

- [ ] **Bước 4: Kiểm nhánh "không tìm thấy"**

Chưa có nút nào tạo link (Task 5 mới làm), nên task này chỉ kiểm được nhánh rỗng — và đó chính là nhánh đáng kiểm ở đây, vì nó không cần dữ liệu.

Chạy `npm run dev`, rồi gọi trang bằng một mã bịa:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/share/00000000-0000-4000-8000-000000000000
```

Kỳ vọng: `404`. Nếu ra `500` thì `notFound()` chưa chạy tới — nhiều khả năng truy vấn ném lỗi trước đó, ví dụ mã link không phải uuid hợp lệ. Thử thêm một mã không phải uuid:

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/share/khong-phai-uuid
```

Cũng phải là `404`, không phải `500`. Postgres ném lỗi kiểu khi so một chuỗi bậy với cột uuid, nên nếu ra 500 thì phải bắt lỗi đó và trả `notFound()`.

Phần kiểm bằng mắt (ẩn danh, ảnh đính kèm, thẻ `noindex`) nằm ở Task 5 bước 4, khi đã có nút tạo link thật. Cố kiểm ở đây thì phải chèn tay một dòng vào database, tốn công hơn mà kiểm được ít hơn.

- [ ] **Bước 5: Commit**

```bash
git add src/app/share src/middleware.ts && git commit -F - << 'EOF'
Serve a shared conversation to anyone holding the link

The page carries noindex. A link sent to one person is not consent to be
findable by everyone, and ChatGPT already demonstrated what the alternative
costs when thousands of private conversations turned up in search results.

A deleted link and a link that never existed both return 404, so the error
text cannot be used to probe which ids are real. The page renders the title
and the messages and nothing about who shared it.

/share is excluded from the middleware matcher for the same reason /api is:
a visitor with no session should not wait on a round trip to Supabase that
checks for one.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 5: Nối mục "Chia sẻ" vào việc thật

**Files:**
- Create: `src/components/chat/share-chat-dialog.tsx`
- Modify: `src/components/chat/chat-menu.tsx`

**Interfaces:**
- Consumes: `createSharedChat` (Task 2).
- Produces: `ShareChatDialog` nhận `{ chatId: string; onClose: () => void }`.

- [ ] **Bước 1: Viết hộp thoại**

Tạo `src/components/chat/share-chat-dialog.tsx`. Theo đúng lối `chat-files-dialog.tsx`: `"use client"`, `createPortal`, và `useIsMounted` để portal không chạy trên server.

```tsx
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Loader2, X } from "lucide-react";
import { createSharedChat } from "@/app/chat/actions";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Tạo link công khai rồi hiện ra để chép.
 *
 * Link được tạo NGAY khi hộp thoại mở, không đợi bấm thêm nút nào: người dùng
 * mở mục "Chia sẻ" là đã quyết định chia sẻ rồi. Thêm một bước xác nhận nữa chỉ
 * làm chậm, không cho họ thông tin gì mới.
 */
export default function ShareChatDialog({
  chatId,
  onClose,
}: {
  chatId: string;
  onClose: () => void;
}) {
  const isMounted = useIsMounted();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    createSharedChat(chatId)
      .then((shareId) => {
        if (!cancelled) setUrl(`${window.location.origin}/share/${shareId}`);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
  };

  if (!isMounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      <div
        className="relative w-full max-w-md rounded-2xl border p-5 shadow-2xl animate-scale-in"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-[16px] font-semibold">Chia sẻ cuộc trò chuyện</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <p className="text-[14px] text-red-500">
            Không tạo được link. Thử lại giúp nhé.
          </p>
        ) : !url ? (
          <div className="flex items-center gap-2 text-[14px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tạo link…</span>
          </div>
        ) : (
          <>
            <div
              className="flex items-center gap-2 rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              <span className="flex-1 min-w-0 truncate text-[13px]">{url}</span>
              <button
                onClick={handleCopy}
                className="flex-shrink-0 rounded-lg p-1.5 cursor-pointer"
                aria-label="Chép link"
              >
                {copied ? (
                  <Check className="h-4 w-4 text-green-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Nói thẳng ra chứ không để người dùng tự suy: mã link là lớp bảo
                vệ DUY NHẤT, ai cầm được link là xem được. */}
            <p className="mt-3 text-[13px]" style={{ color: "var(--nc-sb-muted)" }}>
              Bất kỳ ai có link đều xem được, không cần đăng nhập. Trang này hiện
              cuộc trò chuyện tại thời điểm bạn bấm chia sẻ — bạn nhắn tiếp thì
              nội dung trên đó không đổi. Xoá link ở mục “Link công khai của bạn”
              trong phần cài đặt.
            </p>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
```

`z-[150]` là đúng tầng hộp thoại của dự án (lightbox `z-[100]`, hộp thoại `z-[150]`, toast `z-[200]`).

- [ ] **Bước 2: Nối vào menu**

`src/components/chat/chat-menu.tsx`:

```tsx
import ShareChatDialog from "./share-chat-dialog";
```

Thêm state cạnh `showFilesDialog` sẵn có:

```tsx
  const [showShareDialog, setShowShareDialog] = useState(false);
```

Đổi `onClick` của mục "Chia sẻ cuộc trò chuyện" (dòng ~213):

```tsx
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowShareDialog(true);
                }}
```

Và render hộp thoại cạnh chỗ `ChatFilesDialog` đang được render:

```tsx
      {showShareDialog && session && (
        <ShareChatDialog chatId={session.id} onClose={() => setShowShareDialog(false)} />
      )}
```

Sửa luôn khối comment về `notYetBuilt` (dòng ~73): giờ chỉ còn **một** mục chưa xây (Xuất sang Tài liệu), không phải hai. Để nguyên comment cũ là để lại một lời nói dối trong code.

- [ ] **Bước 3: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

- [ ] **Bước 4: Kiểm bằng mắt**

1. Mở một đoạn chat, menu "⋮" → "Chia sẻ cuộc trò chuyện". Hộp thoại hiện, link xuất hiện sau khoảnh khắc chờ.
2. Bấm nút chép, icon đổi thành dấu tích.
3. Dán link vào **cửa sổ ẩn danh** — tức khi KHÔNG có phiên đăng nhập. Đây là điều dễ tưởng là đúng nhất, vì trên máy người phát triển thì lúc nào cũng đang đăng nhập sẵn.
4. Quay lại đoạn chat, **gửi thêm một tin nhắn**, rồi tải lại trang chia sẻ ở cửa sổ ẩn danh. Tin nhắn mới **không** được xuất hiện. Đây là lời hứa trung tâm của tính năng — kiểm bằng tay đúng một lần cho yên tâm, dù đã có test.
5. Chia sẻ một đoạn chat **có ảnh đính kèm**, mở link ở cửa sổ ẩn danh: ảnh phải hiện ra được.
6. Trên trang chia sẻ, xem mã nguồn (Ctrl+U) và tìm `noindex` — phải có.
7. Kiểm trang chia sẻ **không** hiện email hay tên chủ tài khoản ở bất kỳ đâu.
8. Nhấn `Escape` khi hộp thoại mở → đóng.

- [ ] **Bước 5: Commit**

```bash
git add src/components/chat/share-chat-dialog.tsx src/components/chat/chat-menu.tsx && git commit -F - << 'EOF'
Wire the share menu item to something that happens

The dialog creates the link as soon as it opens. Someone who picked "share"
has already decided to share; another confirm button would only add a step
without telling them anything new.

It says in plain words that anyone holding the link can read it and that the
page will not follow the conversation onward. Those are the two things a
person can get wrong about a share link, and neither is guessable from a URL
in a box.

The comment about unbuilt menu items now names one item instead of two.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

### Task 6: Hộp thoại "Link công khai của bạn"

**Files:**
- Create: `src/components/chat/public-links-dialog.tsx`
- Modify: `src/components/chat/chat-sidebar.tsx`

**Interfaces:**
- Consumes: `getSharedChats`, `deleteSharedChat`, `deleteAllSharedChats`, `type SharedChatSummary` (Task 2).
- Produces: `PublicLinksDialog` nhận `{ onClose: () => void }`.

- [ ] **Bước 1: Viết hộp thoại**

Tạo `src/components/chat/public-links-dialog.tsx`:

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Loader2, Trash2, X } from "lucide-react";
import {
  deleteAllSharedChats,
  deleteSharedChat,
  getSharedChats,
  type SharedChatSummary,
} from "@/app/chat/actions";
import { useIsMounted } from "@/hooks/use-is-mounted";

/**
 * Nơi xem và xoá mọi link công khai đã tạo.
 *
 * Đặt trong popup cài đặt chứ không trong menu của từng đoạn chat, vì mô hình
 * ảnh chụp làm link thành một vật thể RIÊNG: một đoạn chat có thể có nhiều link
 * ở nhiều thời điểm, và link vẫn tồn tại sau khi người dùng đã nhắn tiếp rất
 * lâu. Gemini đặt ở đúng chỗ này ("Settings & help → Your public links").
 */
export default function PublicLinksDialog({ onClose }: { onClose: () => void }) {
  const isMounted = useIsMounted();
  const [links, setLinks] = useState<SharedChatSummary[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    getSharedChats()
      .then(setLinks)
      .catch(() => setLinks([]));
  }, []);

  useEffect(load, [load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDelete = async (shareId: string) => {
    setBusyId(shareId);
    await deleteSharedChat(shareId);
    setLinks((prev) => prev?.filter((l) => l.id !== shareId) ?? null);
    setBusyId(null);
  };

  const handleDeleteAll = async () => {
    if (!confirm("Xoá tất cả link công khai? Không khôi phục lại được.")) return;
    await deleteAllSharedChats();
    setLinks([]);
  };

  if (!isMounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />

      <div
        className="relative flex max-h-[70vh] w-full max-w-lg flex-col rounded-2xl border p-5 shadow-2xl animate-scale-in"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-[16px] font-semibold">Link công khai của bạn</h2>
          <button onClick={onClose} className="rounded-lg p-1 cursor-pointer" aria-label="Đóng">
            <X className="h-4 w-4" />
          </button>
        </div>

        {links === null ? (
          <div className="flex items-center gap-2 py-6 text-[14px]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Đang tải…</span>
          </div>
        ) : links.length === 0 ? (
          <p className="py-6 text-center text-[14px]" style={{ color: "var(--nc-sb-muted)" }}>
            Bạn chưa chia sẻ cuộc trò chuyện nào.
          </p>
        ) : (
          <>
            <div className="flex-1 space-y-1 overflow-y-auto">
              {links.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center gap-2 rounded-xl px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px]">{link.title}</p>
                    <p className="text-[12px]" style={{ color: "var(--nc-sb-muted)" }}>
                      {new Date(link.createdAt).toLocaleDateString("vi-VN")}
                    </p>
                  </div>

                  <a
                    href={`/share/${link.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-shrink-0 rounded-lg p-2 cursor-pointer"
                    aria-label="Mở link"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>

                  <button
                    onClick={() => handleDelete(link.id)}
                    disabled={busyId === link.id}
                    className="flex-shrink-0 rounded-lg p-2 cursor-pointer disabled:opacity-50"
                    style={{ color: "#ef4444" }}
                    aria-label="Xoá link"
                  >
                    {busyId === link.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </div>
              ))}
            </div>

            <button
              onClick={handleDeleteAll}
              className="mt-3 w-full rounded-xl border py-2.5 text-[14px] cursor-pointer"
              style={{ borderColor: "var(--nc-popup-border)", color: "#ef4444" }}
            >
              Xoá tất cả link
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
```

- [ ] **Bước 2: Thêm mục vào popup cài đặt**

`src/components/chat/chat-sidebar.tsx`:

```tsx
import { Link2 } from "lucide-react";
import PublicLinksDialog from "./public-links-dialog";
```

Thêm state cạnh `showSettings`:

```tsx
  const [showPublicLinks, setShowPublicLinks] = useState<boolean>(false);
```

Trong popup cài đặt, thêm một nút ngay **trên** mục "Giao diện", theo đúng dáng của các nút sẵn có trong popup đó:

```tsx
                  <button
                    onClick={() => {
                      setShowSettings(false);
                      setShowPublicLinks(true);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl transition cursor-pointer text-left"
                  >
                    <Link2 className="h-4 w-4" />
                    <span>Link công khai của bạn</span>
                  </button>
```

Và render hộp thoại ở cuối `<aside>`, ngay trước thẻ đóng:

```tsx
      {showPublicLinks && <PublicLinksDialog onClose={() => setShowPublicLinks(false)} />}
```

- [ ] **Bước 3: Kiểm kiểu và lint**

```bash
npx tsc --noEmit
```

```bash
npm run lint
```

- [ ] **Bước 4: Chạy toàn bộ test**

```bash
npm test
```

Kỳ vọng: tất cả PASS.

- [ ] **Bước 5: Kiểm bằng mắt, trọn vòng đời một link**

1. Chia sẻ một đoạn chat, chép link.
2. Mở popup cài đặt ở đáy thanh bên → "Link công khai của bạn". Link vừa tạo có trong danh sách.
3. Bấm icon mở link → tab mới hiện đúng cuộc trò chuyện.
4. Bấm icon thùng rác → link biến khỏi danh sách.
5. Tải lại tab chia sẻ kia → **404**.
6. Tạo lại hai link, bấm "Xoá tất cả link" → danh sách rỗng, cả hai link đều 404.
7. Chia sẻ một đoạn chat rồi **xoá đoạn chat đó** khỏi thanh bên. Mở lại "Link công khai của bạn" → link đó phải **biến mất** (ràng buộc CASCADE), và mở link cũ ra 404.

Bước 7 là bước dễ quên nhất và cũng là bước có hậu quả nặng nhất nếu sai: xoá đoạn chat mà link vẫn sống nghĩa là nội dung người dùng tưởng đã xoá vẫn nằm công khai trên mạng.

- [ ] **Bước 6: Build**

```bash
npm run build
```

Kỳ vọng: build xong. Cảnh báo `middleware` → `proxy` của Next 16 là đã có từ trước, không phải do việc này.

- [ ] **Bước 7: Commit**

```bash
git add src/components/chat/public-links-dialog.tsx src/components/chat/chat-sidebar.tsx && git commit -F - << 'EOF'
Give the share links a place to be found and killed

The snapshot model makes a link its own object: one conversation can have
several links from several moments, and they outlive the point where the
owner stopped thinking about them. So the list lives in settings rather than
in one chat's menu, which is also where Gemini keeps it.

Every row can be opened and deleted, and deleting is immediate — the reason
people want this screen is that they shared the wrong thing and want it gone
now, not on a timer.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
```

---

## Sau khi xong cả sáu task

Cập nhật `AGENTS.md`: mục "Database rules" liệt kê các bảng và hiện chỉ ghi `chats` với `messages`. Thêm `shared_chats` vào đó, kèm một câu rằng nó là bản chép đông cứng chứ không phải khung nhìn của `messages` — nếu không, người tiếp theo sẽ tưởng nó thừa và tìm cách "chuẩn hoá" nó đi.

## Việc cố ý KHÔNG làm

Ghi ra để không ai tưởng là dang dở: sửa tiêu đề link, đếm lượt xem, link có mật khẩu, link tự hết hạn, chia sẻ một phần cuộc trò chuyện, và cho người xem tiếp tục cuộc trò chuyện từ link. Lý do từng cái nằm trong mục "Ngoài phạm vi" của spec.
