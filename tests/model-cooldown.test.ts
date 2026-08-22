import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq, sql } from "drizzle-orm";
import { testDb, ensureTestSchema, resetTables, closeTestDb } from "./helpers/db";
import { chats, messages, modelCooldowns } from "@/db/schema";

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

  // Migration 0013 bật RLS cho bảng này bằng tay, và entry journal cho nó
  // cũng được thêm bằng tay — `drizzle-kit generate` không biết tới file đó.
  // Nếu entry journal bị thiếu hoặc sai, migrate() bỏ qua file 0013 trong im
  // lặng: không có lỗi nào, RLS không bật, ai cũng ghi/đọc được qua PostgREST.
  // 4 test phía trên vẫn xanh trong tình huống đó vì chúng đi thẳng qua
  // Drizzle (role postgres, BYPASSRLS) chứ không qua RLS. Test này tồn tại để
  // biến entry journal viết tay đó thành thứ có tác dụng thật: nếu ai đó lỡ
  // xoá entry idx 13, test này phải đỏ ngay thay vì để lọt một bảng không có
  // bảo vệ nào ra production.
  it("migration 0013 đã bật RLS và không cấp policy nào", async () => {
    const [{ relrowsecurity }] = (await testDb.execute(sql`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'model_cooldowns'
    `)) as unknown as { relrowsecurity: boolean }[];
    expect(relrowsecurity).toBe(true);

    const policies = await testDb.execute(sql`
      SELECT 1 FROM pg_policies WHERE tablename = 'model_cooldowns'
    `);
    expect(policies).toHaveLength(0);
  });
});
