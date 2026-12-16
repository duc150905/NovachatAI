import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats, messages, usageCounters } from "@/db/schema";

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

const message = (id: string, role: string, length: number) => ({
  id,
  role,
  parts: [{ type: "text", text: "a".repeat(length) }],
});

/** Đoạn chat đã có hai tin, gửi lên kèm yêu cầu xoá mọi thứ sau tin đầu. */
async function post(list: unknown[]) {
  const [chat] = await testDb.insert(chats).values({ userId: USER, title: "Thử" }).returning();
  await testDb.insert(messages).values([
    { id: "cu-1", chatId: chat.id, role: "user", content: "một", createdAt: new Date("2026-12-01T00:00:00Z") },
    { id: "cu-2", chatId: chat.id, role: "assistant", content: "hai", createdAt: new Date("2026-12-01T00:01:00Z") },
  ]);
  const { POST } = await import("@/app/api/chat/route");
  return POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ chatId: chat.id, tier: "fast", messages: list, truncateAfterMessageId: "cu-1" }),
    })
  );
}

describe("POST /api/chat — độ dài tin nhắn", () => {
  it.each([
    ["tin người dùng", [message("u", "user", 20_001)]],
    ["tin cuối giả làm câu trả lời", [message("u", "user", 5), message("a", "assistant", 20_001)]],
  ])("%s quá dài: 413, không xoá, không ghi, không tốn lượt", async (_name, list) => {
    const res = await post(list);
    expect(res.status).toBe(413);
    expect(await res.text()).toBe("MESSAGE_TOO_LONG");
    expect(await testDb.select().from(messages)).toHaveLength(2);
    expect(await testDb.select().from(usageCounters)).toHaveLength(0);
    expect(streamText).not.toHaveBeenCalled();
  });

  it("đúng mức tối đa thì nhận, và câu trả lời cũ dài hơn mức vẫn không chặn lượt mới", async () => {
    const res = await post([
      message("u0", "user", 5),
      message("a0", "assistant", 30_000),
      message("u1", "user", 20_000),
    ]);
    expect(res.status).toBe(200);
    expect(streamText).toHaveBeenCalledTimes(1);
  });
});
