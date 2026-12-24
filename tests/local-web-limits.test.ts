import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { checkAndConsume, consumeEmbedding, consumeLocalTurn, consumeWebSearch } from "@/lib/rate-limit";
import { formatRateLimited, parseRateLimited, rateLimitNotice } from "@/lib/rate-limit-notice";

/** Trần của GPU tự thuê và của credit Tavily — hai thứ không nằm trong hạn mức Google. */

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const NOW = new Date("2026-12-16T05:00:10Z");
const minutesLater = (n: number) => new Date(NOW.getTime() + n * 60_000);

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  vi.stubEnv("RATE_LIMIT_LOCAL_USER_DAILY", "4");
  vi.stubEnv("RATE_LIMIT_LOCAL_USER_MINUTE", "2");
  vi.stubEnv("RATE_LIMIT_WEB_USER_DAILY", "3");
  vi.stubEnv("RATE_LIMIT_WEB_APP_DAILY", "5");
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await closeTestDb();
});

describe("consumeLocalTurn", () => {
  it("hai bậc tự host dùng chung một trần phút, và phút sau lại mở", async () => {
    expect((await consumeLocalTurn(USER_A, "local", false, NOW)).allowed).toBe(true);
    expect((await consumeLocalTurn(USER_A, "local-code", false, NOW)).allowed).toBe(true);
    expect(await consumeLocalTurn(USER_A, "local", false, NOW)).toMatchObject({
      allowed: false,
      reason: "user-minute",
    });
    expect((await consumeLocalTurn(USER_A, "local", false, minutesLater(1))).allowed).toBe(true);
  });

  it("chạm trần ngày thì chặn và mời sang bậc Nhanh; người khác không bị ảnh hưởng", async () => {
    for (let i = 0; i < 4; i++) await consumeLocalTurn(USER_A, "local", false, minutesLater(i));
    expect(await consumeLocalTurn(USER_A, "local", false, minutesLater(5))).toEqual({
      allowed: false,
      reason: "user-daily",
      tier: "local",
      alternative: "fast",
    });
    expect((await consumeLocalTurn(USER_B, "local", false, minutesLater(5))).allowed).toBe(true);
  });

  it("chỉ mời sang bậc còn nhận được thật", async () => {
    vi.stubEnv("RATE_LIMIT_LOCAL_USER_DAILY", "0");
    vi.stubEnv("RATE_LIMIT_FAST_USER_DAILY", "1");
    await checkAndConsume(USER_A, "fast", false, NOW);
    expect(await consumeLocalTurn(USER_A, "local", false, NOW)).toMatchObject({ alternative: "smart" });
    vi.stubEnv("RATE_LIMIT_SMART_USER_DAILY", "0");
    expect(await consumeLocalTurn(USER_A, "local", false, minutesLater(1))).toMatchObject({ alternative: null });
  });

  it("gửi dồn cùng lúc cũng không lọt quá trần", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => consumeLocalTurn(USER_A, "local", false, NOW))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(2);
  });
});

describe("consumeWebSearch", () => {
  it("trần mỗi người đếm theo LẦN tìm, không theo credit", async () => {
    vi.stubEnv("RATE_LIMIT_WEB_APP_DAILY", "100");
    for (let i = 0; i < 3; i++) expect(await consumeWebSearch(USER_A, 2, NOW)).toBe(true);
    expect(await consumeWebSearch(USER_A, 1, NOW)).toBe(false);
    expect(await consumeWebSearch(USER_B, 1, NOW)).toBe(true);
  });

  it("trần toàn app đếm theo CREDIT", async () => {
    expect(await consumeWebSearch(USER_A, 2, NOW)).toBe(true);
    expect(await consumeWebSearch(USER_A, 2, NOW)).toBe(true);
    expect(await consumeWebSearch(USER_B, 2, NOW)).toBe(false);
    expect(await consumeWebSearch(USER_B, 1, NOW)).toBe(true);
  });

  it("sang ngày khác thì mở lại", async () => {
    for (let i = 0; i < 3; i++) await consumeWebSearch(USER_A, 1, NOW);
    expect(await consumeWebSearch(USER_A, 1, NOW)).toBe(false);
    expect(await consumeWebSearch(USER_A, 1, minutesLater(24 * 60))).toBe(true);
  });
});

describe("consumeEmbedding", () => {
  it("mỗi người một phần, cả app một trần, và tệp nào không vừa TRỌN thì không trừ gì", async () => {
    vi.stubEnv("RATE_LIMIT_EMBED_USER_DAILY", "450");
    vi.stubEnv("RATE_LIMIT_EMBED_APP_DAILY", "600");
    expect(await consumeEmbedding(USER_A, 300, NOW)).toBe(true);
    expect(await consumeEmbedding(USER_A, 200, NOW)).toBe(false);
    expect(await consumeEmbedding(USER_A, 150, NOW)).toBe(true);
    expect(await consumeEmbedding(USER_B, 200, NOW)).toBe(false);
    expect(await consumeEmbedding(USER_B, 150, NOW)).toBe(true);
    expect(await consumeEmbedding(USER_A, 300, minutesLater(24 * 60))).toBe(true);
  });
});

describe("câu báo cho người dùng", () => {
  it("đi hết đường dây với bậc tự host, và nói cả hai bậc vì chung một trần", () => {
    const parsed = parseRateLimited(formatRateLimited("user-daily", "local-code", "fast"));
    expect(parsed).toEqual({ reason: "user-daily", tier: "local-code", alternative: "fast" });
    const text = rateLimitNotice("user-daily", "local-code", "fast");
    expect(text).toContain("Nova và Nova Code");
    expect(text).toContain("Nhanh");
  });

  it("trần phút thì bảo chờ, không hẹn ngày mai", () => {
    const parsed = parseRateLimited(formatRateLimited("user-minute", "local", null));
    expect(parsed?.reason).toBe("user-minute");
    const text = rateLimitNotice("user-minute", "local", null);
    expect(text).toContain("một phút");
    expect(text).not.toContain("ngày mai");
  });
});
