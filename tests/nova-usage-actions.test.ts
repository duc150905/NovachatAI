import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { tokenUsage } from "@/db/schema";
import { NotSignedInError } from "@/lib/action-errors";

/** Mỗi người chỉ xem được mức của CHÍNH mình. */

let currentUserId: string | null = null;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: currentUserId ? { id: currentUserId } : null }, error: null }),
    },
  }),
}));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T05:00:00Z") });
});
afterAll(async () => {
  vi.useRealTimers();
  await closeTestDb();
});

const read = async () => (await import("@/app/chat/nova-usage-actions")).getNovaUsage();

it("trả phần trăm của người đang gọi và giờ mở lại", async () => {
  await testDb.insert(tokenUsage).values({
    userId: USER_A,
    kind: "answer",
    model: "qwen3:14b",
    inputTokens: 8_000,
    outputTokens: 2_000,
    createdAt: new Date(),
  });
  const reopensAt = Date.parse("2026-12-25T08:00:00Z");

  currentUserId = USER_A;
  expect(await read()).toEqual({ remainingPercent: 72, reopensAt });
  currentUserId = USER_B;
  expect(await read()).toEqual({ remainingPercent: 100, reopensAt });
});

it("chưa đăng nhập thì bị từ chối", async () => {
  currentUserId = null;
  await expect(read()).rejects.toBeInstanceOf(NotSignedInError);
});
