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
