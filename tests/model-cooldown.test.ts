import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { eq, sql } from "drizzle-orm";
import { APICallError, RetryError } from "ai";
import { testDb, ensureTestSchema, resetTables, closeTestDb } from "./helpers/db";
import { chats, messages, modelCooldowns } from "@/db/schema";
import {
  classifyModelError,
  nextQuotaResetAt,
  recordCooldown,
  pickModel,
} from "@/lib/model-cooldown";
import { MODEL_TIERS } from "@/lib/models";

const USER_ID = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

async function makeChat() {
  const [chat] = await testDb
    .insert(chats)
    .values({ userId: USER_ID, title: "Cuộc trò chuyện mới" })
    .returning();
  return chat.id;
}

describe("cột messages.model", () => {
  it("ghi và đọc lại được id của model đã trả lời", async () => {
    const chatId = await makeChat();
    await testDb.insert(messages).values({
      id: "m1",
      chatId,
      role: "assistant",
      content: "Xin chào",
      model: "gemini-3.7-flash",
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m1"));
    expect(row.model).toBe("gemini-3.7-flash");
  });

  // Tin nhắn có TRƯỚC tính năng này không được backfill — chúng thật sự không
  // biết model nào đã trả lời, và bịa ra một giá trị là nói dối trong giao diện.
  it("để trống được, nghĩa là tin nhắn có trước tính năng", async () => {
    const chatId = await makeChat();
    await testDb.insert(messages).values({
      id: "m2",
      chatId,
      role: "assistant",
      content: "Câu trả lời cũ",
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m2"));
    expect(row.model).toBeNull();
  });
});

describe("bảng model_cooldowns", () => {
  it("ghi và đọc lại được một cooldown", async () => {
    const until = new Date("2026-08-23T08:00:00.000Z");
    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until, reason: "daily: quota" });

    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.model).toBe("gemini-3.7-flash");
    expect(row.until.toISOString()).toBe(until.toISOString());
    expect(row.reason).toBe("daily: quota");
  });

  // Khoá chính là chính id model: mỗi model có nhiều nhất một cooldown đang
  // hiệu lực, nên ghi đè là đủ và không bao giờ phải dọn bản ghi cũ.
  it("mỗi model chỉ có một hàng, ghi lại thì đè lên", async () => {
    const first = new Date("2026-08-23T08:00:00.000Z");
    const second = new Date("2026-08-24T08:00:00.000Z");

    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until: first, reason: "rate: a" });
    await testDb
      .insert(modelCooldowns)
      .values({ model: "gemini-3.7-flash", until: second, reason: "daily: b" })
      .onConflictDoUpdate({
        target: modelCooldowns.model,
        set: { until: second, reason: "daily: b" },
      });

    const rows = await testDb.select().from(modelCooldowns);
    expect(rows).toHaveLength(1);
    expect(rows[0].until.toISOString()).toBe(second.toISOString());
  });

  // resetTables() phải dọn cả bảng này, nếu không một cooldown sót lại từ test
  // trước sẽ làm test sau đỏ theo cách rất khó lần ra.
  it("được resetTables dọn sạch", async () => {
    await testDb.insert(modelCooldowns).values({
      model: "gemini-3.7-flash",
      until: new Date("2026-08-23T08:00:00.000Z"),
      reason: "daily: quota",
    });
    await resetTables();
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });

  // Migration 0013 bật RLS cho bảng này bằng tay, và entry journal cho nó
  // cũng được thêm bằng tay — `drizzle-kit generate` không biết tới file đó.
  // Nếu entry journal bị thiếu hoặc sai, migrate() bỏ qua file 0013 trong im
  // lặng: không có lỗi nào, RLS không bật, ai cũng ghi/đọc được qua PostgREST.
  // 4 test phía trên vẫn xanh trong tình huống đó vì chúng đi thẳng qua
  // Drizzle (role postgres, BYPASSRLS) chứ không qua RLS. Test này tồn tại để
  // biến entry journal viết tay đó thành thứ có tác dụng thật: nếu ai đó lỡ
  // xoá entry idx 13, test này phải đỏ ngay thay vì để lọt một bảng không có
  // bảo vệ nào ra production.
  it("migration 0013 đã bật RLS và không cấp policy nào", async () => {
    const [{ relrowsecurity }] = (await testDb.execute(sql`
      SELECT relrowsecurity FROM pg_class WHERE relname = 'model_cooldowns'
    `)) as unknown as { relrowsecurity: boolean }[];
    expect(relrowsecurity).toBe(true);

    const policies = await testDb.execute(sql`
      SELECT 1 FROM pg_policies WHERE tablename = 'model_cooldowns'
    `);
    expect(policies).toHaveLength(0);
  });
});

/**
 * Dựng lại đúng hình dạng lỗi mà @ai-sdk/google ném ra. Thân lỗi dưới đây chép
 * nguyên văn từ một lượt gọi thật ngày 22/08/2026 — đừng "dọn gọn" nó, chính
 * cấu trúc lồng nhau này là thứ đang được test.
 */
function googleQuotaError(quotaIds: string[], retryDelay?: string) {
  return new APICallError({
    message: "You exceeded your current quota",
    url: "https://generativelanguage.googleapis.com/",
    requestBodyValues: {},
    statusCode: 429,
    responseBody: JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: quotaIds.map((quotaId) => ({
              quotaMetric: "generativelanguage.googleapis.com/generate_content_free_tier_requests",
              quotaId,
            })),
          },
          ...(retryDelay
            ? [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay }]
            : []),
        ],
      },
    }),
  });
}

/**
 * Lỗi 503 "quá tải" mà Google trả về cho các model dòng Flash nhu cầu cao.
 * Thân lỗi chép nguyên văn từ một lượt gọi thật `gemini-3.7-flash` ngày
 * 22/08/2026 — bốn lần gọi liên tiếp thì ba lần trả về đúng thứ này.
 */
function googleOverloadedError(statusCode = 503) {
  return new APICallError({
    message:
      "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
    url: "https://generativelanguage.googleapis.com/",
    requestBodyValues: {},
    statusCode,
    isRetryable: true,
    responseBody: JSON.stringify({
      error: {
        code: statusCode,
        status: "UNAVAILABLE",
        message: "This model is currently experiencing high demand.",
      },
    }),
  });
}

describe("classifyModelError", () => {
  it("hết hạn mức ngày → daily", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"])
    );
    expect(result?.kind).toBe("daily");
  });

  it("hết hạn mức phút → rate, lấy đúng retryDelay", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"], "39s")
    );
    expect(result?.kind).toBe("rate");
    expect(result?.retryAfterMs).toBe(39_000);
  });

  it("rate mà không có retryDelay thì dùng mốc dự phòng 60 giây", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateContentInputTokensPerModelPerMinute-FreeTier"])
    );
    expect(result?.kind).toBe("rate");
    expect(result?.retryAfterMs).toBe(60_000);
  });

  // Đây là test quan trọng nhất trong nhóm này. Một model bị cấm hoàn toàn
  // (hạn mức 0) vi phạm CẢ BA quota cùng lúc và kèm retryDelay 39 giây. Nếu
  // PerMinute được xét trước thì model đó sẽ được thử lại sau 39 giây, mãi mãi.
  it("vi phạm cả ngày lẫn phút thì tính là daily", () => {
    const result = classifyModelError(
      googleQuotaError(
        [
          "GenerateRequestsPerDayPerProjectPerModel-FreeTier",
          "GenerateRequestsPerMinutePerProjectPerModel-FreeTier",
          "GenerateContentInputTokensPerModelPerMinute-FreeTier",
        ],
        "39s"
      )
    );
    expect(result?.kind).toBe("daily");
  });

  it("404 → gone, vì model đã bị gỡ chứ không phải hết lượt", () => {
    const error = new APICallError({
      message: "This model is no longer available to new users",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 404,
    });
    expect(classifyModelError(error)?.kind).toBe("gone");
  });

  // 500 KHÔNG còn nằm trong ca này — xem describe "lỗi quá tải (5xx)" bên dưới.
  // Bản đầu của test này khẳng định 500 trả null; đo thực tế cho thấy đó là
  // quyết định sai và nó làm hỏng hẳn bậc Thông minh, nên nó đã được đảo lại
  // một cách có chủ đích.
  it("lỗi không phải lỗi HTTP thì trả null, không cấm oan model", () => {
    expect(classifyModelError(new Error("mạng hỏng"))).toBeNull();
    expect(classifyModelError(undefined)).toBeNull();
    expect(classifyModelError({ statusCode: 429 })).toBeNull();
  });

  it("thân lỗi hỏng không làm sập, chỉ coi là rate", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: "<html>502 Bad Gateway</html>",
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });

  // streamText mặc định retry 2 lần (route.ts, không đổi). Hết lượt retry thì
  // AI SDK ném RetryError bọc ngoài, không còn là APICallError trực tiếp —
  // đây là lỗi 429 thật sự sẽ gặp trong production, không phải trường hợp
  // biên.
  it("RetryError bọc APICallError 429 hết ngày vẫn tính là daily", () => {
    const quotaError = googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"]);
    const retryError = new RetryError({
      message: "Failed after 3 attempts. Last error: You exceeded your current quota",
      reason: "maxRetriesExceeded",
      errors: [quotaError, quotaError, quotaError],
    });
    expect(classifyModelError(retryError)?.kind).toBe("daily");
  });

  it("RetryError bọc lỗi không đáng cấm thì vẫn trả null", () => {
    // 400 chứ không phải 500: request hỏng sẽ hỏng y hệt trên mọi mắt xích, nên
    // đây mới là ca "đừng cấm". 500 giờ là quá tải và ĐƯỢC cấm ngắn.
    const badRequest = new APICallError({
      message: "Invalid argument",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 400,
    });
    const retryError = new RetryError({
      message: "Failed after 3 attempts. Last error: Invalid argument",
      reason: "maxRetriesExceeded",
      errors: [badRequest, badRequest, badRequest],
    });
    expect(classifyModelError(retryError)).toBeNull();
  });

  // parseDetails chỉ lọc trong try/catch của chính nó; những chỗ gọi
  // detail.violations / violation.quotaId nằm ngoài try đó nên một phần tử
  // hỏng hình có thể ném TypeError giữa đường xử lý lỗi hạn mức.
  it("phần tử details là null thì bỏ qua, không sập, coi là rate", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: JSON.stringify({ error: { details: [null] } }),
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });

  it("details có mặt nhưng không phải mảng thì coi là rate, không sập", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: JSON.stringify({ error: { details: "not-an-array" } }),
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });

  it("violations có mặt nhưng không phải mảng thì coi là rate, không sập", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: JSON.stringify({
        error: {
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.QuotaFailure",
              violations: "not-an-array",
            },
          ],
        },
      }),
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });

  it("quotaId không phải chuỗi thì không được tính là daily", () => {
    const error = new APICallError({
      message: "quota",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: JSON.stringify({
        error: {
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.QuotaFailure",
              violations: [{ quotaId: 12345 }],
            },
          ],
        },
      }),
    });
    expect(classifyModelError(error)?.kind).toBe("rate");
  });

  // Google có lúc trả retryDelay "0s". `?? RATE_FALLBACK_MS` không bắt được
  // giá trị 0 vì 0 không phải nullish — nếu không áp sàn riêng thì cooldown
  // dài đúng 0 mili giây.
  it("retryDelay 0s vẫn tạo cooldown có độ dài, không phải 0", () => {
    const result = classifyModelError(
      googleQuotaError(["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"], "0s")
    );
    expect(result?.kind).toBe("rate");
    expect(result?.retryAfterMs).toBeGreaterThan(0);
  });
});

describe("classifyModelError với lỗi quá tải (5xx)", () => {
  // Đây là lỗi ĐÃ LÀM HỎNG bậc Thông minh trên máy thật: gemini-3.7-flash là
  // model mới nhất nên nhu cầu cao nhất, và nó nằm ở mắt xích ĐẦU. Trước khi có
  // nhánh này, 503 không khớp 404 cũng không khớp 429 nên classify trả null,
  // không cooldown nào được ghi, và request kế tiếp lại chọn đúng model đó.
  // Chuỗi dự phòng không bao giờ tụt xuống mắt xích thứ hai.
  it("503 quá tải → overloaded, cấm ngắn chứ không cấm cả ngày", () => {
    const result = classifyModelError(googleOverloadedError(503));
    expect(result?.kind).toBe("overloaded");
    expect(result?.retryAfterMs).toBeGreaterThan(0);
    // Quá tải là chuyện tạm thời (Google nói rõ trong thông báo). Cấm cả ngày
    // model tốt nhất chỉ vì một đợt cao điểm là phí cả bậc Thông minh. Nhưng
    // cũng phải đủ dài để model bận không quay lại vấp liên tục — xem
    // OVERLOADED_MS. Cận trên rộng ở đây là cố ý: test này ghim "ngắn hơn một
    // ngày rất nhiều", không ghim con số cụ thể.
    expect(result?.retryAfterMs).toBeGreaterThanOrEqual(5 * 60 * 1000);
    expect(result?.retryAfterMs).toBeLessThan(60 * 60 * 1000);
  });

  it("500 cũng tính là quá tải", () => {
    expect(classifyModelError(googleOverloadedError(500))?.kind).toBe("overloaded");
  });

  // Trong production lỗi KHÔNG bao giờ tới dưới dạng APICallError trần: 5xx là
  // lỗi đáng thử lại nên streamText retry 2 lần rồi bọc trong RetryError.
  it("RetryError bọc 503 vẫn ra overloaded", () => {
    const inner = googleOverloadedError(503);
    const wrapped = new RetryError({
      message: "Failed after 3 attempts",
      reason: "maxRetriesExceeded",
      errors: [inner, inner, inner],
    });
    expect(classifyModelError(wrapped)?.kind).toBe("overloaded");
  });

  // Ranh giới quan trọng: 4xx KHÔNG được cấm model. Một request hỏng (nội dung
  // sai định dạng chẳng hạn) sẽ hỏng y hệt trên MỌI mắt xích, nên cấm theo nó
  // là tự tay dọn sạch cả chuỗi vì một tin nhắn lỗi.
  it("400 không cấm model nào", () => {
    const badRequest = new APICallError({
      message: "Invalid argument",
      url: "https://generativelanguage.googleapis.com/",
      requestBodyValues: {},
      statusCode: 400,
    });
    expect(classifyModelError(badRequest)).toBeNull();
  });

  it("recordCooldown ghi lệnh cấm ngắn cho lỗi quá tải, không phải tới mốc reset ngày", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    const written = await recordCooldown("gemini-3.7-flash", googleOverloadedError(503), now);

    expect(written).toBe(true);
    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.reason).toMatch(/^overloaded/);
    const minutes = (row.until.getTime() - now.getTime()) / 60_000;
    expect(minutes).toBeGreaterThanOrEqual(5);
    expect(minutes).toBeLessThan(60);
  });
});

describe("nextQuotaResetAt", () => {
  it("nhảy tới mốc reset trong ngày nếu chưa qua", () => {
    const reset = nextQuotaResetAt(new Date("2026-08-22T03:00:00.000Z"));
    expect(reset.toISOString()).toBe("2026-08-22T08:00:00.000Z");
  });

  it("nhảy sang hôm sau nếu mốc reset đã qua", () => {
    const reset = nextQuotaResetAt(new Date("2026-08-22T09:00:00.000Z"));
    expect(reset.toISOString()).toBe("2026-08-23T08:00:00.000Z");
  });

  it("luôn trả về một mốc ở tương lai", () => {
    const now = new Date("2026-08-22T08:00:00.000Z");
    expect(nextQuotaResetAt(now).getTime()).toBeGreaterThan(now.getTime());
  });
});

describe("recordCooldown", () => {
  it("lỗi hạn mức ngày thì ghi cooldown tới mốc reset", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    const written = await recordCooldown(
      "gemini-3.7-flash",
      googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"]),
      now
    );

    expect(written).toBe(true);
    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.model).toBe("gemini-3.7-flash");
    expect(row.until.toISOString()).toBe("2026-08-22T08:00:00.000Z");
    expect(row.reason).toMatch(/^daily/);
  });

  it("lỗi không phải hạn mức thì không ghi gì", async () => {
    const written = await recordCooldown("gemini-3.7-flash", new Error("mạng hỏng"));
    expect(written).toBe(false);
    expect(await testDb.select().from(modelCooldowns)).toHaveLength(0);
  });

  it("ghi hai lần cho cùng model thì đè, không nhân bản hàng", async () => {
    const error = googleQuotaError(["GenerateRequestsPerDayPerProjectPerModel-FreeTier"]);
    await recordCooldown("gemini-3.7-flash", error, new Date("2026-08-22T03:00:00.000Z"));
    await recordCooldown("gemini-3.7-flash", error, new Date("2026-08-23T03:00:00.000Z"));

    const rows = await testDb.select().from(modelCooldowns);
    expect(rows).toHaveLength(1);
    expect(rows[0].until.toISOString()).toBe("2026-08-23T08:00:00.000Z");
  });

  // Ba test recordCooldown ở trên đều dùng lỗi hạn mức NGÀY — một bản cài đặt
  // luôn gọi nextQuotaResetAt() bất kể `kind` vẫn xanh cả ba. Test này buộc
  // nhánh rate phải thật sự cộng retryAfterMs vào `now`.
  it("lỗi hạn mức phút thì ghi until = now + retryAfterMs, không phải mốc reset ngày", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    await recordCooldown(
      "gemini-3.7-flash",
      googleQuotaError(["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"], "39s"),
      now
    );

    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.until.toISOString()).toBe("2026-08-22T03:00:39.000Z");
    expect(row.reason).toMatch(/^rate/);
  });

  it("retryDelay 0s thì until vẫn lớn hơn now, không đứng yên tại chỗ", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    await recordCooldown(
      "gemini-3.7-flash",
      googleQuotaError(["GenerateRequestsPerMinutePerProjectPerModel-FreeTier"], "0s"),
      now
    );

    const [row] = await testDb.select().from(modelCooldowns);
    expect(row.until.getTime()).toBeGreaterThan(now.getTime());
  });
});

describe("pickModel", () => {
  const now = new Date("2026-08-22T03:00:00.000Z");

  it("bảng trống thì lấy mắt xích đầu tiên", async () => {
    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });

  it("bỏ qua mắt xích đang bị cấm", async () => {
    await testDb.insert(modelCooldowns).values({
      model: MODEL_TIERS.smart.chain[0].id,
      until: new Date("2026-08-22T08:00:00.000Z"),
      reason: "daily: quota",
    });

    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[1].id);
  });

  it("cooldown đã hết hạn thì dùng lại model đó", async () => {
    await testDb.insert(modelCooldowns).values({
      model: MODEL_TIERS.smart.chain[0].id,
      until: new Date("2026-08-22T02:00:00.000Z"),
      reason: "rate: quota",
    });

    const picked = await pickModel("smart", now);
    expect(picked?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });

  it("cả chuỗi bị cấm thì trả null, không trả undefined", async () => {
    for (const link of MODEL_TIERS.fast.chain) {
      await testDb.insert(modelCooldowns).values({
        model: link.id,
        until: new Date("2026-08-22T08:00:00.000Z"),
        reason: "daily: quota",
      });
    }

    expect(await pickModel("fast", now)).toBeNull();
  });

  // Hai bậc dùng chung bảng cooldown nhưng không dùng chung model. Cấm sạch bậc
  // này không được làm chết bậc kia.
  it("cấm hết bậc Nhanh không ảnh hưởng bậc Thông minh", async () => {
    for (const link of MODEL_TIERS.fast.chain) {
      await testDb.insert(modelCooldowns).values({
        model: link.id,
        until: new Date("2026-08-22T08:00:00.000Z"),
        reason: "daily: quota",
      });
    }

    expect(await pickModel("fast", now)).toBeNull();

    const smart = await pickModel("smart", now);
    expect(smart?.id).toBe(MODEL_TIERS.smart.chain[0].id);
  });
});

/**
 * Bài test round-trip ở khối "cột messages.model" phía trên tự gõ tay một
 * chuỗi model cụ thể (`model: "gemini-3.7-flash"`) — nó chứng minh CỘT ghi và
 * đọc lại đúng, nhưng không thể bắt được route.ts ghi NHẦM id (ví dụ ghi cứng
 * `MODEL_TIERS.fast.chain[0].id` thay vì biến `selectedModel.id` mà
 * `pickModel()` thật sự trả về — xem route.ts dòng ~317).
 *
 * Bài dưới đây khép khoảng hở đó ở mức XA NHẤT có thể tới được mà KHÔNG đụng
 * route.ts: gọi `pickModel()` thật (không phải chuỗi gõ tay) để lấy mắt xích
 * kế tiếp khi mắt xích đầu bị cấm, rồi ghi xuống DB đúng HÌNH DẠNG câu lệnh mà
 * route.ts dùng (`model: selectedModel.id` trong `onFinish`).
 *
 * GIỚI HẠN THẬT — đọc trước khi tin bài test này chứng minh nhiều hơn nó thật
 * sự chứng minh: route.ts KHÔNG được gọi ở đây. Nhánh ghi `messages.model`
 * nằm trong `onFinish` của `toUIMessageStream`, chỉ chạy được sau một lượt
 * `streamText` thật — không test end-to-end được nếu không gọi Gemini thật
 * (đề bài cấm làm vậy). Bài test dưới đây CHỈ chứng minh được hai điều:
 *   (a) `pickModel("fast")` bỏ qua mắt xích đang bị cấm và trả về đúng mắt
 *       xích kế tiếp, không phải mắt xích đầu.
 *   (b) NẾU route ghi đúng biến đã chọn (giống hệt cách route.ts đang làm ở
 *       dòng ~317) thì cột `messages.model` sẽ mang giá trị của mắt xích kế
 *       tiếp đó, không phải mắt xích đầu.
 * Nó KHÔNG chứng minh được rằng route.ts thật sự đọc biến `selectedModel.id`
 * thay vì hardcode `MODEL_TIERS.fast.chain[0].id` — muốn chứng minh trọn vẹn
 * điều đó phải tách một hàm thuần khỏi route hoặc gọi `streamText` thật.
 */
describe("messages.model phải mang model THẬT SỰ được pickModel() chọn, không phải mắt xích đầu", () => {
  it("mắt xích đầu bị cấm thì cột messages.model phải mang id mắt xích kế, không phải mắt xích đầu", async () => {
    const now = new Date("2026-08-22T03:00:00.000Z");
    const chatId = await makeChat();

    await testDb.insert(modelCooldowns).values({
      model: MODEL_TIERS.fast.chain[0].id,
      until: new Date("2026-08-22T08:00:00.000Z"),
      reason: "daily: quota",
    });

    const picked = await pickModel("fast", now);
    expect(picked?.id).toBe(MODEL_TIERS.fast.chain[1].id);
    expect(picked?.id).not.toBe(MODEL_TIERS.fast.chain[0].id);

    // Hình dạng câu lệnh ghi giống HỆT route.ts (`model: selectedModel.id`) —
    // không phải chuỗi gõ tay như bài round-trip ở khối trên.
    await testDb.insert(messages).values({
      id: "m-seam",
      chatId,
      role: "assistant",
      content: "Xin chào",
      model: picked!.id,
    });

    const [row] = await testDb.select().from(messages).where(eq(messages.id, "m-seam"));
    expect(row.model).toBe(MODEL_TIERS.fast.chain[1].id);
    expect(row.model).not.toBe(MODEL_TIERS.fast.chain[0].id);
  });
});

describe("pickModel với preferSearch", () => {
  it("đẩy model tra cứu được lên đầu khi câu hỏi cần tra cứu", async () => {
    const chon = await pickModel("smart", new Date(), { preferSearch: true });

    expect(chon?.supportsSearch).toBe(true);
  });

  it("giữ thứ tự mới-nhất-trước khi không cần tra cứu", async () => {
    const chon = await pickModel("smart", new Date());

    expect(chon?.id).toBe(MODEL_TIERS.smart.chain[0].id);
    expect(chon?.supportsSearch).toBeUndefined();
  });

  it("KHÔNG loại mắt xích nào — model tra cứu bị cấm thì vẫn có model trả lời", async () => {
    // Thà một câu trả lời không nguồn còn hơn không có câu nào. Nếu preferSearch
    // lọc bỏ thay vì sắp lại thứ tự, cạn hạn mức 2.5-flash là bậc Thông minh
    // chết hẳn với mọi câu hỏi thực tế.
    const timKiem = MODEL_TIERS.smart.chain.find((link) => link.supportsSearch)!;
    const until = new Date(Date.now() + 60 * 60 * 1000);
    await testDb.insert(modelCooldowns).values({ model: timKiem.id, until, reason: "thử" });

    const chon = await pickModel("smart", new Date(), { preferSearch: true });

    expect(chon).not.toBeNull();
    expect(chon?.id).not.toBe(timKiem.id);
  });
});
