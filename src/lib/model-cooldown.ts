import { APICallError, RetryError } from "ai";
import { and, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { modelCooldowns } from "@/db/schema";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "./models";

type CooldownKind = "daily" | "rate" | "gone" | "overloaded";

/** Dùng khi Google trả 429 mà không kèm RetryInfo. */
const RATE_FALLBACK_MS = 60_000;

/**
 * Sàn dưới cho mọi cooldown theo phút. Google có lúc trả retryDelay "0s" (thấy
 * thật ngày 22/08/2026) — không áp sàn thì `until` bằng đúng `now`, pickModel
 * coi cooldown đã hết ngay lập tức, và request kế tiếp lại đập thẳng vào đúng
 * model vừa 429 xong. Sàn này chỉ cần đủ để phá vòng lặp sát nút, không cần
 * chính xác.
 */
const MIN_RATE_COOLDOWN_MS = 5_000;

/** Model bị gỡ hẳn thì không chờ nổi trong ngày — cấm dài cho khỏi hỏi lại. */
const GONE_MS = 24 * 60 * 60 * 1000;

/**
 * Model quá tải thì cho nghỉ bấy nhiêu rồi thử lại.
 *
 * Không cấm cả ngày: Google nói thẳng trong thông báo 503 rằng cao điểm chỉ là
 * tạm thời, nên vứt bỏ một model tốt tới nửa đêm vì một đợt đông là quá đắt.
 *
 * Nhưng cũng KHÔNG ngắn: bản đầu đặt 2 phút và đó là sai. Model bận thì cứ hết
 * 2 phút lại được thử lại, lại 503, lại cấm — trong một phiên chat 20 phút là
 * tới 10 lần vấp. Mà mỗi lần vấp không rẻ: streamText còn tự thử lại model đó
 * hai lần nữa với backoff trước khi chịu bỏ cuộc, nên người dùng ngồi chờ thật.
 * 15 phút đưa con số đó về 4 lần/giờ mà vẫn để model tự quay lại trong ngày.
 */
const OVERLOADED_MS = 15 * 60 * 1000;

/** RetryError lồng RetryError tối đa bấy nhiêu lớp trước khi bỏ cuộc. */
const MAX_UNWRAP_DEPTH = 5;

/**
 * Bóc các lớp RetryError để tìm APICallError gốc bên trong.
 *
 * `streamText` mặc định retry tối đa 2 lần (xem route.ts, quyết định đó vẫn
 * giữ nguyên). Hết lượt retry thì AI SDK ném ra RetryError bọc ngoài, KHÔNG
 * còn là APICallError trực tiếp nữa. Không bóc lớp này thì mọi lỗi hạn mức
 * thật sự đều bị coi là "không phải lỗi hạn mức" — recordCooldown không ghi
 * gì, và pickModel cứ đưa lại đúng model vừa 429, mãi mãi.
 *
 * RetryError.lastError luôn là phần tử cuối của RetryError.errors (theo cách
 * lớp này được dựng trong gói `ai`), nên thử lastError trước; nếu nó không
 * phải APICallError hữu ích thì quét ngược errors tìm cái đầu tiên là
 * APICallError. lastError có thể lại là một RetryError khác (retry lồng
 * retry) nên vòng lặp có giới hạn độ sâu — không dùng while vô hạn ở đây.
 */
function resolveApiCallError(error: unknown): APICallError | null {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_UNWRAP_DEPTH; depth++) {
    if (APICallError.isInstance(current)) return current;
    if (!RetryError.isInstance(current)) return null;

    if (APICallError.isInstance(current.lastError)) return current.lastError;

    const fromErrors = [...current.errors]
      .reverse()
      .find((candidate): candidate is APICallError => APICallError.isInstance(candidate));
    if (fromErrors) return fromErrors;

    current = current.lastError;
  }
  return null;
}

/**
 * Giờ (UTC) mà hạn mức theo ngày của Google được cấp lại.
 *
 * CHƯA CHỐT, và đây là chỗ duy nhất phải sửa khi biết đáp án. Tài liệu của
 * Google ghi "midnight Pacific time" (08:00 UTC vào mùa đông, 07:00 UTC vào mùa
 * hè); Gemini nói với chủ dự án là 00:00 UTC. Chưa ai kiểm trên tài khoản thật.
 *
 * Chọn 08:00 UTC vì đó là mốc MUỘN NHẤT trong các khả năng. Đoán muộn hơn thực
 * tế chỉ làm phí một ít quota; đoán sớm hơn thực tế thì model được thả ra khi
 * chưa hồi, và mỗi tin nhắn lại vấp một lần nữa.
 *
 * Kiểm bằng biểu đồ RPD trong AI Studio, đừng kiểm bằng cách đoán.
 */
const QUOTA_RESET_UTC_HOUR = 8;

/** Mốc reset hạn mức ngày kế tiếp tính từ `now`. Luôn ở tương lai. */
export function nextQuotaResetAt(now: Date): Date {
  const reset = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      QUOTA_RESET_UTC_HOUR,
      0,
      0,
      0
    )
  );
  if (reset.getTime() <= now.getTime()) {
    reset.setUTCDate(reset.getUTCDate() + 1);
  }
  return reset;
}

type QuotaViolation = { quotaId?: unknown };
type ErrorDetail = { "@type"?: unknown; violations?: unknown; retryDelay?: unknown };

function parseDetails(responseBody: string | undefined): ErrorDetail[] {
  if (!responseBody) return [];
  try {
    const parsed = JSON.parse(responseBody) as { error?: { details?: unknown } };
    const details = parsed.error?.details;
    if (!Array.isArray(details)) return [];
    // Từng thấy `details: [null]` từ thực tế — phần tử không phải object thì
    // detail.violations sẽ ném TypeError nếu không lọc trước ở đây. Lọc rồi
    // thì phần dưới luôn được cầm một mảng object thật, không cần đoán nữa.
    return details.filter(
      (detail): detail is ErrorDetail => typeof detail === "object" && detail !== null
    );
  } catch {
    // Thân lỗi không phải JSON (ví dụ trang 502 của proxy). Không có gì để đọc,
    // nhưng status 429 vẫn là thật — người gọi sẽ coi đây là lỗi theo phút.
    return [];
  }
}

/** "39s" → 39000. Trả null nếu không đọc được. */
function parseRetryDelayMs(retryDelay: unknown): number | null {
  if (typeof retryDelay !== "string") return null;
  const match = /^([\d.]+)s$/.exec(retryDelay.trim());
  if (!match) return null;
  const seconds = Number.parseFloat(match[1]);
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/**
 * Đọc lỗi từ @ai-sdk/google và nói xem có nên cấm model này không, cấm bao lâu.
 *
 * Trả `null` nghĩa là "không đáng cấm model này" — lỗi mạng, hay bất cứ lỗi 4xx
 * nào, thì lần sau model vẫn chạy tốt (hoặc sẽ hỏng y hệt trên mọi mắt xích).
 *
 * LƯU Ý VỀ 5xx — bản đầu của hàm này CỐ Ý bỏ qua lỗi 5xx, với lý do "lỗi máy chủ
 * là tạm thời, lần sau vẫn chạy". Lý do đó sai trong thực tế và đã làm hỏng hẳn
 * bậc Thông minh: đo ngày 22/08/2026, bốn lượt gọi `gemini-3.7-flash` liên tiếp
 * thì BA lượt trả 503 "This model is currently experiencing high demand". Model
 * mới nhất là model đông nhất, và nó nằm ở mắt xích đầu — nên không cấm 503 thì
 * chuỗi không bao giờ tụt xuống mắt xích thứ hai, và người dùng chỉ thấy một
 * thông báo lỗi chung chung. Quá tải chính là ca mà chuỗi dự phòng sinh ra để
 * xử lý; bỏ qua nó là bỏ qua đúng lý do tính năng này tồn tại.
 */
export function classifyModelError(
  error: unknown
): { kind: CooldownKind; retryAfterMs: number } | null {
  const apiError = resolveApiCallError(error);
  if (!apiError) return null;

  // 404 = model đã bị gỡ. Đây là cái bẫy gemini-2.5-flash-lite: nó vẫn nằm
  // trong dashboard và trong GET /v1beta/models, nhưng gọi thì không có.
  if (apiError.statusCode === 404) {
    return { kind: "gone", retryAfterMs: GONE_MS };
  }

  // 5xx = phía Google hỏng hoặc quá tải. Cấm NGẮN rồi để chuỗi đi tiếp.
  //
  // Ranh giới ở đây quan trọng: chỉ 5xx, KHÔNG phải mọi lỗi không-429. Một lỗi
  // 4xx (nội dung sai định dạng chẳng hạn) sẽ hỏng y hệt trên mọi mắt xích, nên
  // cấm theo nó là tự tay dọn sạch cả chuỗi vì đúng một tin nhắn lỗi.
  if (apiError.statusCode !== undefined && apiError.statusCode >= 500) {
    return { kind: "overloaded", retryAfterMs: OVERLOADED_MS };
  }

  if (apiError.statusCode !== 429) return null;

  const details = parseDetails(apiError.responseBody);

  // PerDay PHẢI xét trước PerMinute. Một model bị cấm hoàn toàn (hạn mức 0) vi
  // phạm cả ba quota cùng lúc VÀ kèm retryDelay ngắn — xét PerMinute trước thì
  // nó được thử lại sau 39 giây, mãi mãi.
  const violations = details.flatMap((detail) =>
    Array.isArray(detail.violations) ? (detail.violations as QuotaViolation[]) : []
  );
  const isDaily = violations.some(
    (violation) => typeof violation.quotaId === "string" && violation.quotaId.includes("PerDay")
  );
  if (isDaily) return { kind: "daily", retryAfterMs: 0 };

  const retryDelay = details
    .map((detail) => parseRetryDelayMs(detail.retryDelay))
    .find((value): value is number => value !== null);

  // Math.max chặn cả trường hợp retryDelay đọc được nhưng là "0s" lẫn trường
  // hợp không đọc được gì (RATE_FALLBACK_MS vốn đã lớn hơn sàn, nên vô hại).
  return {
    kind: "rate",
    retryAfterMs: Math.max(retryDelay ?? RATE_FALLBACK_MS, MIN_RATE_COOLDOWN_MS),
  };
}

/**
 * Ghi lại rằng model này đang không dùng được.
 *
 * Trả `true` nếu đã ghi, `false` nếu lỗi không phải lỗi hạn mức. Người gọi dùng
 * giá trị đó để quyết định báo gì cho client.
 */
export async function recordCooldown(
  model: string,
  error: unknown,
  now: Date = new Date()
): Promise<boolean> {
  const classified = classifyModelError(error);
  if (!classified) return false;

  const until =
    classified.kind === "daily"
      ? nextQuotaResetAt(now)
      : new Date(now.getTime() + classified.retryAfterMs);

  // Dùng lỗi đã bóc RetryError để lấy thông báo gốc của Google, không phải
  // thông báo chung chung "Failed after N attempts" của RetryError.
  const rawMessage = resolveApiCallError(error)?.message ?? String(error);
  const reason = `${classified.kind}: ${rawMessage}`.slice(0, 300);

  await db
    .insert(modelCooldowns)
    .values({ model, until, reason })
    .onConflictDoUpdate({ target: modelCooldowns.model, set: { until, reason } });

  return true;
}

/**
 * Mắt xích đầu tiên của bậc `tier` mà không đang bị cấm.
 *
 * Trả `null` khi cả chuỗi đã cạn — người gọi PHẢI xử lý trường hợp này, đừng ép
 * kiểu cho qua.
 */
export async function pickModel(
  tier: ModelTier,
  now: Date = new Date(),
  options?: { preferSearch?: boolean }
): Promise<ModelChainLink | null> {
  // `preferSearch` đẩy những mắt xích tra cứu web được lên ĐẦU, giữ nguyên thứ
  // tự tương đối của phần còn lại. KHÔNG lọc bỏ mắt xích nào: nếu model tra
  // cứu được đang bị cấm hoặc cạn hạn mức thì vẫn phải có model trả lời, thà
  // một câu trả lời không nguồn còn hơn không có câu nào.
  const goc = MODEL_TIERS[tier].chain;
  const chain = options?.preferSearch
    ? [...goc].sort((a, b) => Number(b.supportsSearch ?? false) - Number(a.supportsSearch ?? false))
    : goc;

  // Chỉ hỏi về đúng những model của bậc này, và chỉ những cooldown còn hiệu
  // lực. Hàng hết hạn không cần xoá — chúng đơn giản là không khớp `gt`.
  const blocked = await db
    .select({ model: modelCooldowns.model })
    .from(modelCooldowns)
    .where(
      and(
        inArray(
          modelCooldowns.model,
          chain.map((link) => link.id)
        ),
        gt(modelCooldowns.until, now)
      )
    );

  const blockedIds = new Set(blocked.map((row) => row.model));
  return chain.find((link) => !blockedIds.has(link.id)) ?? null;
}
