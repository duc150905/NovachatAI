import { APICallError } from "ai";
import { and, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { modelCooldowns } from "@/db/schema";
import { MODEL_TIERS, type ModelChainLink, type ModelTier } from "./models";

export type CooldownKind = "daily" | "rate" | "gone";

/** Dùng khi Google trả 429 mà không kèm RetryInfo. */
const RATE_FALLBACK_MS = 60_000;

/** Model bị gỡ hẳn thì không chờ nổi trong ngày — cấm dài cho khỏi hỏi lại. */
const GONE_MS = 24 * 60 * 60 * 1000;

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
    return Array.isArray(details) ? (details as ErrorDetail[]) : [];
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
 * Trả `null` nghĩa là "không phải lỗi hạn mức" — mạng hỏng hay lỗi 500 của
 * Google thì KHÔNG được cấm model, vì lần sau nó vẫn chạy tốt.
 */
export function classifyModelError(
  error: unknown
): { kind: CooldownKind; retryAfterMs: number } | null {
  if (!APICallError.isInstance(error)) return null;

  // 404 = model đã bị gỡ. Đây là cái bẫy gemini-2.5-flash-lite: nó vẫn nằm
  // trong dashboard và trong GET /v1beta/models, nhưng gọi thì không có.
  if (error.statusCode === 404) {
    return { kind: "gone", retryAfterMs: GONE_MS };
  }

  if (error.statusCode !== 429) return null;

  const details = parseDetails(error.responseBody);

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

  return { kind: "rate", retryAfterMs: retryDelay ?? RATE_FALLBACK_MS };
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

  const rawMessage = APICallError.isInstance(error) ? error.message : String(error);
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
  now: Date = new Date()
): Promise<ModelChainLink | null> {
  const chain = MODEL_TIERS[tier].chain;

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
