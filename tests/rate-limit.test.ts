import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { testDb, ensureTestSchema, resetTables, closeTestDb } from "./helpers/db";
import { usageCounters } from "@/db/schema";
import { callCost, checkAndConsume } from "@/lib/rate-limit";
import {
  formatRateLimited,
  parseRateLimited,
  rateLimitNotice,
} from "@/lib/rate-limit-notice";
import { decideRetry } from "@/lib/chat-retry";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const OWNER = "39c5daf1-6865-4898-b864-0ab69ba23a56";

/** Một mốc thời gian cố định, để cửa sổ ngày/giờ không đổi giữa chừng khi test
 *  chạy đúng lúc giao thừa của một cửa sổ. */
const NOW = new Date("2026-08-25T10:30:00Z");

const ENV_KEYS = [
  "RATE_LIMIT_OWNER_USER_ID",
  "RATE_LIMIT_FAST_USER_DAILY",
  "RATE_LIMIT_SMART_USER_DAILY",
  "RATE_LIMIT_FAST_OWNER_DAILY",
  "RATE_LIMIT_SMART_OWNER_DAILY",
  "RATE_LIMIT_FAST_APP_DAILY",
  "RATE_LIMIT_SMART_APP_DAILY",
  "RATE_LIMIT_FAST_APP_HOURLY",
  "RATE_LIMIT_SMART_APP_HOURLY",
  "RATE_LIMIT_RESET_TIMEZONE",
] as const;

const savedEnv: Record<string, string | undefined> = {};

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

afterAll(async () => {
  await closeTestDb();
});

async function counter(key: string): Promise<number> {
  const rows = await testDb
    .select({ count: usageCounters.count })
    .from(usageCounters)
    .where(eq(usageCounters.key, key));
  return rows[0]?.count ?? 0;
}

/** Cùng cách cắt ngày với rate-limit.ts, để test đọc đúng khoá nó vừa ghi. */
function day(now: Date) {
  const timeZone = process.env.RATE_LIMIT_RESET_TIMEZONE || "America/Los_Angeles";
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

describe("callCost — một request tốn mấy lượt, trừ vào quỹ nào", () => {
  it("bậc Nhanh, đoạn chat đã có tên: 1 lượt Nhanh", () => {
    expect(callCost("fast", false)).toEqual({ fast: 1, smart: 0 });
  });

  it("bậc Nhanh, đoạn chat mới: 2 lượt Nhanh (trả lời + tiêu đề)", () => {
    expect(callCost("fast", true)).toEqual({ fast: 2, smart: 0 });
  });

  it("bậc Thông minh, đoạn chat đã có tên: 1 lượt Thông minh", () => {
    expect(callCost("smart", false)).toEqual({ fast: 0, smart: 1 });
  });

  it("bậc Thông minh, đoạn chat mới: tiêu đề trừ vào quỹ NHANH, không phải Thông minh", () => {
    // Đây là chỗ dễ sai nhất của cả tính năng: TITLE_MODEL là một model
    // Flash-Lite cố định, không đổi theo bậc người dùng chọn.
    expect(callCost("smart", true)).toEqual({ fast: 1, smart: 1 });
  });
});

describe("thông báo cho người dùng", () => {
  it("gửi đi rồi đọc lại ra đúng thứ ban đầu", () => {
    const wire = formatRateLimited("app-hourly", "smart", "fast");
    expect(parseRateLimited(wire)).toEqual({
      reason: "app-hourly",
      tier: "smart",
      alternative: "fast",
    });
  });

  it("đọc lại được cả trường hợp không có bậc nào để đổi sang", () => {
    const wire = formatRateLimited("user-daily", "fast", null);
    expect(parseRateLimited(wire)?.alternative).toBeNull();
  });

  it("bỏ qua chuỗi lỗi không phải của trần lượt", () => {
    expect(parseRateLimited("ALL_MODELS_EXHAUSTED")).toBeNull();
    expect(parseRateLimited("Unauthorized")).toBeNull();
  });

  it("mời đổi bậc theo ĐÚNG bậc server nói là còn chỗ, cả hai chiều", () => {
    // Hai quỹ tách rời, nên cả hai chiều đều xảy ra thật.
    expect(rateLimitNotice("user-daily", "smart", "fast")).toContain("mức Nhanh");
    expect(rateLimitNotice("user-daily", "fast", "smart")).toContain("mức Thông minh");
  });

  it("không có bậc nào còn chỗ thì hẹn ngày mai, không chỉ sang một cái tường khác", () => {
    const notice = rateLimitNotice("user-daily", "fast", null);
    expect(notice).not.toContain("Đổi sang");
    expect(notice).toContain("ngày mai");
  });

  it("chạm trần theo GIỜ thì không hẹn ngày mai — nó tự mở lại trong vòng một tiếng", () => {
    const notice = rateLimitNotice("app-hourly", "fast", null);
    expect(notice).not.toContain("ngày mai");
    expect(notice).toContain("ít phút");
  });

  it("chạm trần KHÔNG kích hoạt tự động gửi lại", () => {
    // Nếu decideRetry coi lỗi này là đáng thử lại thì client sẽ đâm vào tường
    // liên tục, mỗi lần một request thật. Khoá hành vi đó lại ở đây phòng khi
    // ai đó đổi tên chuỗi lỗi sau này.
    const decision = decideRetry({
      errorMessage: formatRateLimited("user-daily", "fast", null),
      attempts: 0,
      maxAttempts: 3,
    });
    expect(decision).toEqual({ retry: false, reason: "not-retryable" });
  });
});

describe("checkAndConsume", () => {
  it("cộng dồn rồi chặn đúng ở trần cá nhân", async () => {
    process.env.RATE_LIMIT_FAST_USER_DAILY = "3";

    for (let i = 0; i < 3; i++) {
      expect((await checkAndConsume(USER, "fast", false, NOW)).allowed).toBe(true);
    }

    const blocked = await checkAndConsume(USER, "fast", false, NOW);
    expect(blocked).toMatchObject({ allowed: false, reason: "user-daily", tier: "fast" });
    expect(await counter(`u:${USER}:fast:${day(NOW)}`)).toBe(3);
  });

  it("đủ chỗ cho câu trả lời nhưng không đủ cho cả tên → vẫn cho qua, chỉ bỏ tên", async () => {
    process.env.RATE_LIMIT_FAST_USER_DAILY = "3";
    await checkAndConsume(USER, "fast", true, NOW); // tốn 2, còn 1

    // Hạ cấp chứ không từ chối: mất cái tên nhẹ hơn hẳn mất cả cuộc trò chuyện.
    const degraded = await checkAndConsume(USER, "fast", true, NOW);
    expect(degraded).toEqual({ allowed: true, titleGranted: false });

    // Và chỉ cộng 1, đúng thứ thật sự được tiêu — không cộng 2 rồi vượt trần.
    expect(await counter(`u:${USER}:fast:${day(NOW)}`)).toBe(3);
  });

  it("hết sạch thì mới từ chối, kể cả sau khi đã bỏ tên", async () => {
    process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
    await checkAndConsume(USER, "fast", false, NOW);

    const blocked = await checkAndConsume(USER, "fast", true, NOW);
    expect(blocked).toMatchObject({ allowed: false, reason: "user-daily", tier: "fast" });
  });

  it("request bị chặn KHÔNG làm phình bộ đếm", async () => {
    process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
    await checkAndConsume(USER, "fast", false, NOW);

    for (let i = 0; i < 5; i++) await checkAndConsume(USER, "fast", false, NOW);

    // Bấm liên tục vào tường không được phép đẩy người khác ra khỏi quỹ chung.
    expect(await counter(`u:${USER}:fast:${day(NOW)}`)).toBe(1);
    expect(await counter(`a:fast:${day(NOW)}`)).toBe(1);
  });

  it("hai bậc đếm RIÊNG — cạn bậc Thông minh không đụng tới bậc Nhanh", async () => {
    process.env.RATE_LIMIT_SMART_USER_DAILY = "1";
    process.env.RATE_LIMIT_FAST_USER_DAILY = "10";

    expect((await checkAndConsume(USER, "smart", false, NOW)).allowed).toBe(true);
    expect((await checkAndConsume(USER, "smart", false, NOW)).allowed).toBe(false);

    // Bậc Nhanh vẫn chạy — chính là lời khuyên mà thông báo đưa ra.
    expect((await checkAndConsume(USER, "fast", false, NOW)).allowed).toBe(true);
  });

  it("tiêu đề của người dùng bậc Thông minh trừ vào quỹ Nhanh", async () => {
    await checkAndConsume(USER, "smart", true, NOW);

    expect(await counter(`u:${USER}:smart:${day(NOW)}`)).toBe(1);
    expect(await counter(`u:${USER}:fast:${day(NOW)}`)).toBe(1);
    expect(await counter(`a:smart:${day(NOW)}`)).toBe(1);
    expect(await counter(`a:fast:${day(NOW)}`)).toBe(1);
  });

  it("trần toàn app chặn người dùng thứ hai dù người đó chưa dùng gì", async () => {
    process.env.RATE_LIMIT_FAST_APP_DAILY = "2";
    process.env.RATE_LIMIT_FAST_USER_DAILY = "100";

    await checkAndConsume(USER, "fast", false, NOW);
    await checkAndConsume(USER, "fast", false, NOW);

    const blocked = await checkAndConsume(OTHER, "fast", false, NOW);
    expect(blocked).toMatchObject({ allowed: false, reason: "app-daily", tier: "fast" });
  });

  it("trần theo giờ chặn một cú dồn dù trần ngày còn nguyên", async () => {
    process.env.RATE_LIMIT_FAST_APP_HOURLY = "1";
    process.env.RATE_LIMIT_FAST_APP_DAILY = "100";
    process.env.RATE_LIMIT_FAST_USER_DAILY = "100";

    await checkAndConsume(USER, "fast", false, NOW);
    const blocked = await checkAndConsume(USER, "fast", false, NOW);
    expect(blocked).toMatchObject({ allowed: false, reason: "app-hourly", tier: "fast" });

    // Sang giờ sau là đi tiếp được.
    const nextHour = new Date(NOW.getTime() + 60 * 60 * 1000);
    expect((await checkAndConsume(USER, "fast", false, nextHour)).allowed).toBe(true);
  });

  describe("chủ app được miễn trừ", () => {
    beforeEach(() => {
      process.env.RATE_LIMIT_OWNER_USER_ID = OWNER;
    });

    it("KHÔNG cộng vào bộ đếm chung", async () => {
      await checkAndConsume(OWNER, "fast", true, NOW);

      expect(await counter(`u:${OWNER}:fast:${day(NOW)}`)).toBe(2);
      // Đây là nửa quan trọng nhất: lượt của chủ app không được ăn vào quỹ
      // chung, nếu không thì việc test app cũng đẩy người dùng thật ra.
      expect(await counter(`a:fast:${day(NOW)}`)).toBe(0);
    });

    it("KHÔNG bị bộ đếm chung chặn, kể cả khi quỹ chung đã cạn sạch", async () => {
      process.env.RATE_LIMIT_FAST_APP_DAILY = "1";
      await checkAndConsume(USER, "fast", false, NOW);
      expect((await checkAndConsume(OTHER, "fast", false, NOW)).allowed).toBe(false);

      // Buổi phỏng vấn không bao giờ được khoá chủ app ra khỏi app của chính họ.
      expect((await checkAndConsume(OWNER, "fast", false, NOW)).allowed).toBe(true);
    });

    it("vẫn có trần của riêng mình", async () => {
      process.env.RATE_LIMIT_FAST_OWNER_DAILY = "1";
      await checkAndConsume(OWNER, "fast", false, NOW);

      const blocked = await checkAndConsume(OWNER, "fast", false, NOW);
      expect(blocked).toMatchObject({ allowed: false, reason: "user-daily", tier: "fast" });
    });

    it("không đặt biến môi trường thì không ai được miễn trừ", async () => {
      delete process.env.RATE_LIMIT_OWNER_USER_ID;
      await checkAndConsume(OWNER, "fast", false, NOW);
      expect(await counter(`a:fast:${day(NOW)}`)).toBe(1);
    });
  });

  it("sang ngày mới là cửa sổ mới", async () => {
    process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
    await checkAndConsume(USER, "fast", false, NOW);
    expect((await checkAndConsume(USER, "fast", false, NOW)).allowed).toBe(false);

    const tomorrow = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    expect((await checkAndConsume(USER, "fast", false, tomorrow)).allowed).toBe(true);
  });

  it("cắt ngày theo múi giờ đã cấu hình, không theo giờ máy chủ", async () => {
    // 2026-08-25T05:00Z là vẫn 24/08 ở giờ Thái Bình Dương, nhưng đã 25/08 ở UTC.
    // Nếu cắt sai múi giờ thì một ngày của Google trải qua hai cửa sổ đếm và
    // hạn mức thật bị tiêu gấp đôi trần đặt ra.
    const beforePacificMidnight = new Date("2026-08-25T05:00:00Z");

    process.env.RATE_LIMIT_RESET_TIMEZONE = "America/Los_Angeles";
    await checkAndConsume(USER, "fast", false, beforePacificMidnight);
    expect(await counter(`u:${USER}:fast:2026-08-24`)).toBe(1);

    process.env.RATE_LIMIT_RESET_TIMEZONE = "UTC";
    await checkAndConsume(USER, "fast", false, beforePacificMidnight);
    expect(await counter(`u:${USER}:fast:2026-08-25`)).toBe(1);
  });

  describe("bậc còn lại có thật sự nhận được request không", () => {
    it("cạn bậc Nhanh, đoạn chat đã có tên → mời sang bậc Thông minh", async () => {
      process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
      await checkAndConsume(USER, "fast", false, NOW);

      const blocked = await checkAndConsume(USER, "fast", false, NOW);
      expect(blocked).toMatchObject({ allowed: false, alternative: "smart" });
    });

    it("cạn bậc Nhanh, đoạn chat MỚI → VẪN mời sang bậc Thông minh", async () => {
      // Từng là trường hợp mời-đổi-bậc-là-nói-dối, vì tin nhắn đầu của đoạn chat
      // mới cần một lượt Nhanh để đặt tên. Từ khi lượt đặt tên biết tự bỏ qua
      // lúc quỹ Nhanh cạn, đổi sang bậc Thông minh CỨU được thật — đoạn chat mở
      // ra bình thường, chỉ mang tên cắt từ câu hỏi đầu.
      process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
      await checkAndConsume(USER, "fast", false, NOW);

      const blocked = await checkAndConsume(USER, "fast", true, NOW);
      expect(blocked).toMatchObject({ allowed: false, alternative: "smart" });
    });

    it("và đổi sang bậc Thông minh thật thì mở được đoạn chat mới, không tốn lượt Nhanh nào", async () => {
      process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
      await checkAndConsume(USER, "fast", false, NOW);

      const ok = await checkAndConsume(USER, "smart", true, NOW);
      expect(ok).toEqual({ allowed: true, titleGranted: false });

      // Quỹ Nhanh đã cạn nên không được đụng thêm lượt nào vào nó.
      expect(await counter(`u:${USER}:fast:${day(NOW)}`)).toBe(1);
      expect(await counter(`u:${USER}:smart:${day(NOW)}`)).toBe(1);
    });

    it("cạn bậc Thông minh, bậc Nhanh còn → mời sang bậc Nhanh", async () => {
      process.env.RATE_LIMIT_SMART_USER_DAILY = "1";
      await checkAndConsume(USER, "smart", false, NOW);

      const blocked = await checkAndConsume(USER, "smart", false, NOW);
      expect(blocked).toMatchObject({ allowed: false, alternative: "fast" });
    });

    it("cả hai bậc cùng cạn → không mời đi đâu cả", async () => {
      process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
      process.env.RATE_LIMIT_SMART_USER_DAILY = "1";
      await checkAndConsume(USER, "fast", false, NOW);
      await checkAndConsume(USER, "smart", false, NOW);

      const blocked = await checkAndConsume(USER, "fast", false, NOW);
      expect(blocked).toMatchObject({ allowed: false, alternative: null });
    });

    it("trần TOÀN APP của bậc kia cũng được tính, không chỉ trần cá nhân", async () => {
      process.env.RATE_LIMIT_FAST_USER_DAILY = "1";
      process.env.RATE_LIMIT_SMART_APP_DAILY = "1";

      // Người khác vét sạch quỹ Thông minh chung.
      await checkAndConsume(OTHER, "smart", false, NOW);

      await checkAndConsume(USER, "fast", false, NOW);
      const blocked = await checkAndConsume(USER, "fast", false, NOW);
      // USER còn nguyên trần Thông minh cá nhân, nhưng quỹ chung đã hết.
      expect(blocked).toMatchObject({ allowed: false, alternative: null });
    });
  });
});
