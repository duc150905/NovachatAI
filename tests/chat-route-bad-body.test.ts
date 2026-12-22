import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";

/**
 * Thân yêu cầu hỏng là lỗi của BÊN GỬI: trả 400 và không ghi gì vào bảng lỗi.
 * Ra internet là có bot gửi đủ thứ rác vào mọi đường dẫn, và mỗi lần thành 500
 * kèm một hàng lỗi thì bảng lỗi ngập thứ không ai cần sửa.
 */

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  }),
}));

beforeAll(ensureTestSchema);
beforeEach(async () => {
  await resetTables();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(closeTestDb);

describe("POST /api/chat — thân yêu cầu hỏng", () => {
  it.each([
    ["rỗng", ""],
    ["không phải JSON", "xin chao"],
    ["JSON null", "null"],
    ["messages là chuỗi", JSON.stringify({ chatId: "c1", messages: "abc" })],
    ["chatId là số", JSON.stringify({ chatId: 1, messages: [{ id: "u", role: "user", parts: [] }] })],
  ])("%s: 400, không ghi lỗi", async (_ten, body) => {
    const { POST } = await import("@/app/api/chat/route");

    const res = await POST(new Request("http://localhost/api/chat", { method: "POST", body }));

    expect(res.status).toBe(400);
    expect(await testDb.select().from(errorLog)).toHaveLength(0);
  });
});
