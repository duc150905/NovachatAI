import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { asc, sql } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
  }),
}));
const streamText = vi.hoisted(() => vi.fn());
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  streamText,
  createUIMessageStreamResponse: () => new Response("ok"),
}));

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  streamText.mockReset().mockReturnValue({ consumeStream: () => {}, toUIMessageStream: () => new ReadableStream() });
});
afterAll(closeTestDb);

/**
 * Bốn tin "<prefix>1".."<prefix>4". Giờ có phần MICRO giây như `now()` của
 * Postgres: `Date` của JavaScript chỉ giữ mili giây, nên dữ liệu tròn giây sẽ
 * che mất lỗi tin mốc tự bị xoá.
 */
async function seedChat(prefix: string) {
  const [chat] = await testDb.insert(chats).values({ userId: USER, title: "Thử" }).returning();
  await testDb.insert(messages).values(
    [1, 2, 3, 4].map((n) => ({
      id: `${prefix}${n}`,
      chatId: chat.id,
      role: n % 2 ? ("user" as const) : ("assistant" as const),
      content: `cũ ${n}`,
      createdAt: sql`${`2026-12-01T00:0${n}:00.123456Z`}::timestamptz`,
    }))
  );
  return chat.id;
}

const user = (id: string, text: string) => ({ id, role: "user", parts: [{ type: "text", text }] });

async function post(chatId: string, list: unknown[], extra: object) {
  const { POST } = await import("@/app/api/chat/route");
  const res = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ chatId, tier: "fast", messages: list, ...extra }),
    })
  );
  expect(res.status).toBe(200);
}

async function stored(chatId: string) {
  const rows = await testDb.select().from(messages).orderBy(asc(messages.createdAt));
  return rows.filter((row) => row.chatId === chatId).map((row) => `${row.id}:${row.content}`);
}

describe("POST /api/chat — cắt lịch sử khi sửa tin", () => {
  it("sửa tin đầu tiên: bỏ mọi tin cũ và lưu nội dung mới", async () => {
    const chatId = await seedChat("m");
    await post(chatId, [user("m1", "mới")], { truncateFromMessageId: "m1" });
    expect(await stored(chatId)).toEqual(["m1:mới"]);
  });

  it("tin đầu trên màn hình không phải tin đầu đoạn chat: giữ các tin cũ hơn chưa tải", async () => {
    const chatId = await seedChat("m");
    await post(chatId, [user("m3", "mới")], { truncateFromMessageId: "m3" });
    expect(await stored(chatId)).toEqual(["m1:cũ 1", "m2:cũ 2", "m3:mới"]);
  });

  it("sửa tin ở giữa: giữ nguyên tin mốc", async () => {
    const chatId = await seedChat("m");
    await post(chatId, [user("m1", "cũ 1"), user("m3", "mới")], { truncateAfterMessageId: "m2" });
    expect(await stored(chatId)).toEqual(["m1:cũ 1", "m2:cũ 2", "m3:mới"]);
  });

  it.each(["truncateFromMessageId", "truncateAfterMessageId"])(
    "%s trỏ sang đoạn chat khác: không xoá gì ở cả hai bên",
    async (field) => {
      const chatId = await seedChat("m");
      const other = await seedChat("k");
      await post(chatId, [user("m5", "mới")], { [field]: "k1" });
      expect(await stored(chatId)).toHaveLength(5);
      expect(await stored(other)).toHaveLength(4);
    }
  );
});
