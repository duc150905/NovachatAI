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
