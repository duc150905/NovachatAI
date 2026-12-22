import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { usageCounters } from "@/db/schema";
import {
  AUTH_ATTEMPTS_PER_EMAIL,
  AUTH_ATTEMPTS_PER_IP,
  consumeAuthAttempt,
} from "@/lib/auth-attempt-gate";

/**
 * Trần số lần thử đăng nhập. Supabase đếm theo IP của máy chủ, nên cả app chung
 * một rổ; trần này đếm theo IP thật của người dùng và theo email.
 */

// 10:07, tức phút thứ 7 của cửa sổ 10:00–10:15.
const LUC = new Date("2026-12-22T10:07:00Z");

beforeAll(ensureTestSchema);
beforeEach(resetTables);
afterAll(closeTestDb);

/** Thử `n` lần, mỗi lần một email khác, để chỉ rổ IP bị đầy. */
async function thuNhieuEmail(ip: string, n: number) {
  for (let i = 0; i < n; i++) {
    expect(await consumeAuthAttempt({ ip, email: `nguoi${i}@vi.du` }, LUC)).toEqual({ allowed: true });
  }
}

describe("consumeAuthAttempt", () => {
  it("cho đúng tới trần của một IP rồi chặn, kèm số phút tới hết cửa sổ", async () => {
    await thuNhieuEmail("1.2.3.4", AUTH_ATTEMPTS_PER_IP);

    expect(await consumeAuthAttempt({ ip: "1.2.3.4", email: "moi@vi.du" }, LUC)).toEqual({
      allowed: false,
      retryAfterMinutes: 8,
    });
  });

  it("IP khác không bị vạ lây", async () => {
    await thuNhieuEmail("1.2.3.4", AUTH_ATTEMPTS_PER_IP);

    expect(await consumeAuthAttempt({ ip: "5.6.7.8", email: "moi@vi.du" }, LUC)).toEqual({ allowed: true });
  });

  it("một email bị dò từ nhiều IP vẫn bị chặn, viết hoa hay có khoảng trắng cũng vậy", async () => {
    for (let i = 0; i < AUTH_ATTEMPTS_PER_EMAIL; i++) {
      const email = i % 2 ? " An@Vi.Du " : "an@vi.du";
      expect(await consumeAuthAttempt({ ip: `10.0.0.${i}`, email }, LUC)).toEqual({ allowed: true });
    }

    const ketQua = await consumeAuthAttempt({ ip: "10.0.0.99", email: "AN@vi.du" }, LUC);
    expect(ketQua.allowed).toBe(false);
  });

  it("sang cửa sổ mới thì được thử lại", async () => {
    await thuNhieuEmail("1.2.3.4", AUTH_ATTEMPTS_PER_IP);

    const cuaSoSau = new Date("2026-12-22T10:15:00Z");
    expect(await consumeAuthAttempt({ ip: "1.2.3.4", email: "moi@vi.du" }, cuaSoSau)).toEqual({ allowed: true });
  });

  it("không lưu email thật vào bảng đếm", async () => {
    await consumeAuthAttempt({ ip: "1.2.3.4", email: "an@vi.du" }, LUC);

    const keys = (await testDb.select().from(usageCounters)).map((row) => row.key);
    expect(keys).toHaveLength(2);
    expect(keys.join(" ")).not.toContain("an@vi.du");
  });

  it("không rõ IP thì mọi người chung một rổ, không ai được rổ riêng", async () => {
    await thuNhieuEmail("", AUTH_ATTEMPTS_PER_IP);

    expect((await consumeAuthAttempt({ ip: null, email: "moi@vi.du" }, LUC)).allowed).toBe(false);
  });
});
