import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { tokenUsage, usageCounters } from "@/db/schema";
import { novaAppUsage, novaUsage, remainingPercent } from "@/lib/nova-quota";
import { checkAndConsume, consumeEmbedding, consumeLocalTurn, consumeSearchRewrite, consumeWebSearch } from "@/lib/rate-limit";

/** Trần của GPU tự thuê và của credit Tavily — hai thứ không nằm trong hạn mức Google. */

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_C = "33333333-3333-3333-3333-333333333333";
const NOW = new Date("2026-12-16T05:00:10Z");
/** Một lượt Nova đã chạy xong. Mặc định tốn đúng 100: đọc 80, viết 2 (tính gấp 10). */
const ran = (row: Partial<typeof tokenUsage.$inferInsert> = {}) =>
  testDb.insert(tokenUsage).values({
    userId: USER_A,
    kind: "answer",
    model: "qwen3:14b",
    inputTokens: 80,
    outputTokens: 2,
    createdAt: NOW,
    ...row,
  });
const usedBy = async (userId: string, now = NOW) => (await novaUsage(userId, now)).used;
const minutesLater = (n: number) => new Date(NOW.getTime() + n * 60_000);

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  vi.stubEnv("RATE_LIMIT_NOVA_USER_DAILY_TOKENS", "1000");
  vi.stubEnv("RATE_LIMIT_NOVA_OWNER_DAILY_TOKENS", "1000");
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
      tier: "local",
      blocked: { local: "user-minute" },
    });
    expect((await consumeLocalTurn(USER_A, "local", false, minutesLater(1))).allowed).toBe(true);
  });

  it("hết token trong ngày thì chặn và mời sang bậc Nhanh; người khác không bị ảnh hưởng", async () => {
    await ran({ inputTokens: 1000, outputTokens: 0 });
    expect(await consumeLocalTurn(USER_A, "local", false, minutesLater(5))).toMatchObject({
      allowed: false,
      tier: "local",
      blocked: { fast: null, smart: null, local: "user-daily" },
    });
    expect((await consumeLocalTurn(USER_B, "local", false, minutesLater(5))).allowed).toBe(true);
  });

  it("chỉ mời sang bậc còn nhận được thật", async () => {
    vi.stubEnv("RATE_LIMIT_NOVA_USER_DAILY_TOKENS", "0");
    vi.stubEnv("RATE_LIMIT_FAST_USER_DAILY", "1");
    await checkAndConsume(USER_A, "fast", false, NOW);
    expect(await consumeLocalTurn(USER_A, "local", false, NOW)).toMatchObject({
      blocked: { fast: "user-daily", smart: null },
    });
    vi.stubEnv("RATE_LIMIT_SMART_USER_DAILY", "0");
    expect(await consumeLocalTurn(USER_A, "local", false, minutesLater(1))).toMatchObject({
      blocked: { fast: "user-daily", smart: "user-daily" },
    });
  });

  it("còn một token vẫn được trả lời, đúng mức thì chặn", async () => {
    await ran({ inputTokens: 999, outputTokens: 0 });
    expect((await consumeLocalTurn(USER_A, "local", false, NOW)).allowed).toBe(true);
    await ran({ inputTokens: 1, outputTokens: 0 });
    expect((await consumeLocalTurn(USER_A, "local", false, NOW)).allowed).toBe(false);
  });

  it("lượt bị chặn vì hết token không ăn vào trần phút", async () => {
    await ran({ inputTokens: 1000, outputTokens: 0 });
    await consumeLocalTurn(USER_A, "local", false, NOW);
    expect(await testDb.select().from(usageCounters)).toHaveLength(0);
  });

  it("đã hết token mà còn bấm dồn thì vẫn báo hết ngày, không bảo chờ một phút", async () => {
    vi.stubEnv("RATE_LIMIT_NOVA_USER_DAILY_TOKENS", "0");
    for (let i = 0; i < 4; i++) {
      expect(await consumeLocalTurn(USER_A, "local", false, NOW)).toMatchObject({ blocked: { local: "user-daily" } });
    }
  });

  it("gửi dồn cùng lúc cũng không lọt quá trần", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => consumeLocalTurn(USER_A, "local", false, NOW))
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(2);
  });
});

describe("mức Nova chung của cả app", () => {
  beforeEach(() => {
    vi.stubEnv("RATE_LIMIT_NOVA_APP_DAILY_TOKENS", "1500");
  });

  it("nhiều người cộng lại chạm mức thì chặn cả người chưa dùng gì, và mời sang Gemini", async () => {
    await ran({ inputTokens: 900, outputTokens: 0 });
    await ran({ userId: USER_B, inputTokens: 599, outputTokens: 0 });
    expect((await consumeLocalTurn(USER_C, "local", false, NOW)).allowed).toBe(true);

    await ran({ userId: USER_B, inputTokens: 1, outputTokens: 0 });
    expect(await consumeLocalTurn(USER_C, "local-code", false, NOW)).toMatchObject({
      allowed: false,
      blocked: { fast: null, smart: null, local: "app-daily" },
    });
  });

  it("hết mức của mình thì nói về mức của mình, kể cả khi cả app cũng hết", async () => {
    await ran({ inputTokens: 1500, outputTokens: 0 });
    expect(await consumeLocalTurn(USER_A, "local", false, NOW)).toMatchObject({ blocked: { local: "user-daily" } });
  });

  it("lượt bị chặn không ăn vào trần phút, và hôm sau lại mở", async () => {
    await ran({ inputTokens: 1500, outputTokens: 0 });
    await consumeLocalTurn(USER_B, "local", false, NOW);
    expect(await testDb.select().from(usageCounters)).toHaveLength(0);
    expect((await consumeLocalTurn(USER_B, "local", false, minutesLater(24 * 60))).allowed).toBe(true);
  });

  it("chủ app không bị chặn bởi mức chung, và cũng không ăn vào nó", async () => {
    vi.stubEnv("RATE_LIMIT_OWNER_USER_ID", USER_A);
    await ran({ inputTokens: 900, outputTokens: 0 });
    expect((await novaAppUsage(NOW)).used).toBe(0);
    await ran({ userId: USER_B, inputTokens: 1500, outputTokens: 0 });
    expect((await consumeLocalTurn(USER_A, "local", false, NOW)).allowed).toBe(true);
    expect((await consumeLocalTurn(USER_C, "local", false, NOW)).allowed).toBe(false);
  });

  // Xoá tài khoản thì `user_id` thành trống. Bỏ sót những hàng đó thì dùng hết mức,
  // xoá tài khoản rồi tạo lại là cả app có lại mức mới.
  it.each(["", USER_A])("tài khoản đã xoá vẫn tính vào mức chung (chủ app: '%s')", async (owner) => {
    vi.stubEnv("RATE_LIMIT_OWNER_USER_ID", owner);
    await ran({ userId: null, inputTokens: 1500, outputTokens: 0 });
    expect((await novaAppUsage(NOW)).used).toBe(1500);
    expect(await consumeLocalTurn(USER_B, "local", false, NOW)).toMatchObject({ blocked: { local: "app-daily" } });
  });

  it("dùng cùng công thức với mức mỗi người, và mặc định là 1.000.000", async () => {
    vi.stubEnv("RATE_LIMIT_NOVA_APP_DAILY_TOKENS", "");
    await ran({ inputTokens: 1000, cachedInputTokens: 900, outputTokens: 5 });
    await ran({ kind: "title" });
    await ran({ model: "gemini-3.5-flash-lite" });
    await ran({ createdAt: new Date("2026-12-15T07:59:59Z") });
    expect(await novaAppUsage(NOW)).toEqual({ used: 150, limit: 1_000_000 });
  });
});

describe("novaUsage", () => {
  it("token đọc mới cộng 10 lần token viết; phần Nova còn nhớ không bị tính", async () => {
    await ran({ inputTokens: 10_607, cachedInputTokens: 10_572, outputTokens: 140 });
    expect(await usedBy(USER_A)).toBe(35 + 1400);
    await ran({ inputTokens: 10_604, outputTokens: 68 });
    expect(await usedBy(USER_A)).toBe(35 + 1400 + 10_604 + 680);
  });

  it.each(["qwen3:14b", "qwen2.5-coder:14b", "qwen3-vl:8b-instruct"])("tính cả %s", async (model) => {
    await ran({ model });
    expect(await usedBy(USER_A)).toBe(100);
  });

  it.each([
    ["đặt tên đoạn chat", { kind: "title" as const }],
    ["đổi tệp thành vector", { kind: "embed" as const, model: "bge-m3" }],
    ["lượt đã chuyển sang Gemini", { model: "gemini-3.5-flash-lite" }],
    ["người khác", { userId: USER_B }],
  ])("không tính: %s", async (_, row) => {
    await ran(row);
    expect(await usedBy(USER_A)).toBe(0);
  });

  // NOW là 21:00 ngày 15/12 giờ Mỹ; ngày hạn mức mở lúc 08:00 UTC.
  it("đếm từ lúc hạn mức Gemini mở lại, không phải từ nửa đêm", async () => {
    await ran({ createdAt: new Date("2026-12-15T07:59:59Z") });
    expect(await usedBy(USER_A)).toBe(0);
    await ran({ createdAt: new Date("2026-12-15T08:00:00Z") });
    expect(await usedBy(USER_A)).toBe(100);
    expect(await usedBy(USER_A, new Date("2026-12-16T08:00:00Z"))).toBe(0);
  });

  it("chủ app có mức riêng, và mặc định ai cũng 100.000", async () => {
    vi.stubEnv("RATE_LIMIT_OWNER_USER_ID", USER_A);
    vi.stubEnv("RATE_LIMIT_NOVA_OWNER_DAILY_TOKENS", "5000");
    expect((await novaUsage(USER_A, NOW)).limit).toBe(5000);
    expect((await novaUsage(USER_B, NOW)).limit).toBe(1000);
    vi.stubEnv("RATE_LIMIT_NOVA_OWNER_DAILY_TOKENS", "");
    vi.stubEnv("RATE_LIMIT_NOVA_USER_DAILY_TOKENS", "");
    expect((await novaUsage(USER_A, NOW)).limit).toBe(100_000);
    expect((await novaUsage(USER_B, NOW)).limit).toBe(100_000);
  });
});

describe("remainingPercent", () => {
  it.each([
    [0, 100],
    [28_000, 72],
    [99_999, 1],
    [100_000, 0],
    [130_000, 0],
  ])("đã dùng %i thì còn %i%%", (used, percent) => {
    expect(remainingPercent({ used, limit: 100_000 })).toBe(percent);
  });

  it("mức 0 thì là hết, không phải chia cho 0", () => {
    expect(remainingPercent({ used: 0, limit: 0 })).toBe(0);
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

describe("consumeSearchRewrite", () => {
  it("trần mỗi người", async () => {
    vi.stubEnv("RATE_LIMIT_REWRITE_USER_DAILY", "2");
    expect(await consumeSearchRewrite(USER_A, NOW)).toBe(true);
    expect(await consumeSearchRewrite(USER_A, NOW)).toBe(true);
    expect(await consumeSearchRewrite(USER_A, NOW)).toBe(false);
    expect(await consumeSearchRewrite(USER_B, NOW)).toBe(true);
  });

  it("trừ vào quỹ Nhanh của cả app, không trừ vào lượt Nhanh của người dùng", async () => {
    vi.stubEnv("RATE_LIMIT_FAST_APP_DAILY", "2");
    vi.stubEnv("RATE_LIMIT_FAST_USER_DAILY", "1");
    expect(await consumeSearchRewrite(USER_A, NOW)).toBe(true);
    expect((await checkAndConsume(USER_A, "fast", false, NOW)).allowed).toBe(true);
    expect(await consumeSearchRewrite(USER_B, NOW)).toBe(false);
  });

  it("hết lượt tìm web thì khỏi viết lại câu tìm", async () => {
    for (let i = 0; i < 3; i++) await consumeWebSearch(USER_A, 1, NOW);
    expect(await consumeSearchRewrite(USER_A, NOW)).toBe(false);
    expect(await consumeSearchRewrite(USER_B, NOW)).toBe(true);
  });
});
