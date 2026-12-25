import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages as dbMessages } from "@/db/schema";
import { ChatNotFoundError } from "@/lib/action-errors";

/**
 * Phân trang tin nhắn trong một đoạn chat.
 *
 * Khác sidebar ở một điểm quyết định: ở đây trang ĐẦU phải là phần ĐUÔI. Người
 * mở lại một cuộc trò chuyện muốn đọc tiếp chỗ đang dở, không muốn đọc lại từ
 * đầu — nên trang đầu lấy những tin MỚI NHẤT, rồi cuộn ngược lên mới tải cũ dần.
 */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function seedChat(userId: string, count: number) {
  const [chat] = await testDb.insert(chats).values({ userId, title: "T" }).returning();
  const base = Date.UTC(2026, 0, 1);
  for (let i = 0; i < count; i++) {
    await testDb.insert(dbMessages).values({
      id: `m${i}`,
      chatId: chat.id,
      role: i % 2 === 0 ? "user" : "assistant",
      content: `tin ${i}`,
      createdAt: new Date(base + i * 60_000),
    });
  }
  return chat.id;
}

async function load(chatId: string, options?: { limit?: number; before?: Date }) {
  const { getChatMessages } = await import("@/app/chat/actions");
  return getChatMessages(chatId, options);
}

const contents = (r: { messages: { content: string }[] }) => r.messages.map((m) => m.content);

beforeAll(async () => { await ensureTestSchema(); });
beforeEach(async () => {
  await resetTables();
  currentUserId = USER_A;
});
afterAll(async () => { await closeTestDb(); });

describe("getChatMessages — phân trang", () => {
  it("link gõ sai hoặc không có thật thì báo không tìm thấy, không phải lỗi database", async () => {
    await expect(load("abc")).rejects.toBeInstanceOf(ChatNotFoundError);
    await expect(load("99999999-9999-4999-8999-999999999999")).rejects.toBeInstanceOf(ChatNotFoundError);
  });

  it("trang đầu là những tin MỚI NHẤT, vẫn xếp cũ trước mới sau", async () => {
    const chatId = await seedChat(USER_A, 10);

    const res = await load(chatId, { limit: 4 });

    expect(contents(res)).toEqual(["tin 6", "tin 7", "tin 8", "tin 9"]);
    expect(res.hasMore).toBe(true);
  });

  it("chưa chạm trần thì trả hết và hasMore là false", async () => {
    const chatId = await seedChat(USER_A, 3);

    const res = await load(chatId, { limit: 10 });

    expect(contents(res)).toEqual(["tin 0", "tin 1", "tin 2"]);
    expect(res.hasMore).toBe(false);
  });

  /**
   * `before` là mốc lùi về quá khứ: lấy những tin CŨ HƠN tin cũ nhất đang hiện.
   * Vẫn phải trả về theo thứ tự cũ-trước-mới-sau, vì giao diện chèn nguyên khối
   * vào đầu danh sách.
   */
  it("tải tiếp phần cũ hơn một mốc", async () => {
    const chatId = await seedChat(USER_A, 10);

    const first = await load(chatId, { limit: 4 });
    const oldest = first.messages[0];
    const older = await load(chatId, { limit: 4, before: oldest.createdAt });

    expect(contents(older)).toEqual(["tin 2", "tin 3", "tin 4", "tin 5"]);
    expect(older.hasMore).toBe(true);
  });

  /**
   * Đi ngược hết các trang phải gom đúng tập ban đầu, đúng thứ tự — không sót,
   * không lặp. Đây là bài bắt lỗi mốc lệch một bậc, thứ rất khó thấy bằng mắt.
   */
  it("lùi hết các trang thì gom đủ, đúng thứ tự, không lặp", async () => {
    const chatId = await seedChat(USER_A, 11);

    let page = await load(chatId, { limit: 3 });
    const seen = [...page.messages];
    for (let guard = 0; guard < 10 && page.hasMore; guard++) {
      page = await load(chatId, { limit: 3, before: seen[0].createdAt });
      seen.unshift(...page.messages);
    }

    expect(seen).toHaveLength(11);
    expect(seen.map((m) => m.content)).toEqual(
      Array.from({ length: 11 }, (_, i) => `tin ${i}`)
    );
  });

  it("gọi không tham số vẫn có trần mặc định", async () => {
    const chatId = await seedChat(USER_A, 3);

    const res = await load(chatId);

    expect(res.messages).toHaveLength(3);
    expect(res.hasMore).toBe(false);
  });

  it("không đọc được tin nhắn của đoạn chat người khác", async () => {
    const chatId = await seedChat(USER_B, 5);
    currentUserId = USER_A;

    await expect(load(chatId)).rejects.toThrow();
  });
});
