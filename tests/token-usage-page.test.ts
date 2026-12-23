import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { tokenUsage } from "@/db/schema";

/** Số liệu cho trang Token — chỉ chủ app đọc được. */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const OWNER = "11111111-1111-1111-1111-111111111111";
const NGUOI_KHAC = "22222222-2222-2222-2222-222222222222";
// 08:00 ngày 23/12 ở Việt Nam, tức 01:00 UTC.
const NOW = new Date("2026-12-23T01:00:00Z");

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  currentUserId = OWNER;
  process.env.RATE_LIMIT_OWNER_USER_ID = OWNER;
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.RATE_LIMIT_OWNER_USER_ID;
  await closeTestDb();
});

async function read(days: 1 | 7 | 30) {
  const { getTokenUsage } = await import("@/app/chat/token-usage-actions");
  return getTokenUsage(days);
}

async function seed(overrides: Partial<typeof tokenUsage.$inferInsert> = {}) {
  await testDb.insert(tokenUsage).values({
    userId: OWNER,
    kind: "answer",
    model: "qwen3:14b",
    inputTokens: 100,
    outputTokens: 10,
    createdAt: NOW,
    ...overrides,
  });
}

describe("getTokenUsage", () => {
  it("người không phải chủ app bị từ chối", async () => {
    currentUserId = NGUOI_KHAC;
    await expect(read(1)).rejects.toThrow();
  });

  it("người không phải chủ app mở trang thì nhận 404, không phải 403", async () => {
    const { default: Page } = await import("@/app/chat/tokens/page");
    const open = () => Page({ searchParams: Promise.resolve({}) });
    await expect(open()).resolves.toBeTruthy();
    currentUserId = NGUOI_KHAC;
    await expect(open()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("cộng theo người dùng và theo model, tốn nhiều đứng trước", async () => {
    await seed();
    await seed({ kind: "title", inputTokens: 5, outputTokens: 1 });
    await seed({ userId: NGUOI_KHAC, model: "gemini-3.5-flash-lite", inputTokens: 900, estimated: true });

    const report = await read(1);

    expect(report.total).toEqual({ calls: 3, input: 1005, output: 21, estimated: 1 });
    expect(report.titles).toEqual({ calls: 1, input: 5, output: 1, estimated: 0 });
    expect(report.byModel).toEqual([
      { model: "gemini-3.5-flash-lite", calls: 1, input: 900, output: 10, estimated: 1 },
      { model: "qwen3:14b", calls: 2, input: 105, output: 11, estimated: 0 },
    ]);
    expect(report.byUser.map((row) => [row.userId, row.input])).toEqual([
      [NGUOI_KHAC, 900],
      [OWNER, 105],
    ]);
  });

  it("hiện email để biết là ai", async () => {
    await testDb.execute(sql`update auth.users set email = 'chu@example.test' where id = ${OWNER}`);
    await seed();
    expect((await read(1)).byUser[0].email).toBe("chu@example.test");
  });

  // 00:30 sáng ở Việt Nam vẫn là hôm TRƯỚC theo giờ UTC của server.
  it("'hôm nay' tính theo giờ Việt Nam", async () => {
    await seed({ createdAt: new Date("2026-12-22T17:30:00Z") }); // 00:30 ngày 23
    await seed({ createdAt: new Date("2026-12-22T16:30:00Z") }); // 23:30 ngày 22
    expect((await read(1)).total.calls).toBe(1);
  });

  it("7 ngày và 30 ngày tính cả hôm nay", async () => {
    await seed({ createdAt: new Date("2026-12-16T17:30:00Z") }); // đầu ngày 17: ngày thứ 7
    await seed({ createdAt: new Date("2026-12-16T16:30:00Z") }); // cuối ngày 16
    expect((await read(7)).total.calls).toBe(1);
    expect((await read(30)).total.calls).toBe(2);
  });

  it("chưa có gì thì trả số 0, không lỗi", async () => {
    expect(await read(30)).toEqual({
      total: { calls: 0, input: 0, output: 0, estimated: 0 },
      titles: { calls: 0, input: 0, output: 0, estimated: 0 },
      byModel: [],
      byUser: [],
    });
  });

  it("xoá tài khoản: tổng token còn nguyên, chỉ mất tên", async () => {
    const id = "33333333-3333-4333-8333-333333333333";
    await testDb.execute(sql`insert into auth.users (id) values (${id})`);
    await seed({ userId: id });
    await testDb.execute(sql`delete from auth.users where id = ${id}`);

    const report = await read(1);
    expect(report.total.calls).toBe(1);
    expect(report.byUser).toMatchObject([{ userId: null, email: null }]);
  });
});
