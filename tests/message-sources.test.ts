import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages } from "@/db/schema";

const USER_ID = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
});
afterAll(async () => {
  await closeTestDb();
});

async function taoChat() {
  const [chat] = await testDb.insert(chats).values({ userId: USER_ID, title: "T" }).returning();
  return chat.id;
}

describe("cột messages.sources", () => {
  it("ghi và đọc lại được danh sách nguồn", async () => {
    const chatId = await taoChat();
    await testDb.insert(messages).values({
      id: "m1",
      chatId,
      role: "assistant",
      content: "Giá vàng hôm nay là...",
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
    // NULL chứ không phải mảng rỗng: một lượt không tra cứu và một lượt tra cứu
    // không ra kết quả nhìn từ danh sách part là giống hệt nhau, nên cột này chỉ
    // mang MỘT nghĩa — "không có nguồn nào để hiện".
    const chatId = await taoChat();
    await testDb
      .insert(messages)
      .values({ id: "m2", chatId, role: "assistant", content: "chào" });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m2"));
    expect(row.sources).toBeNull();
  });
});
