import { isQuotaTier, MODEL_TIERS } from "./models";
import type { ModelTier, QuotaTier } from "./models";

/**
 * Định dạng dây dẫn giữa route chat và giao diện khi một lượt bị chặn vì trần,
 * cùng câu chữ hiện cho người dùng.
 *
 * Tách khỏi `rate-limit.ts` vì file đó import `@/db` — kéo nó vào một component
 * `"use client"` là kéo cả Drizzle lẫn chuỗi kết nối database vào bundle trình
 * duyệt. File này thuần, không import gì ngoài bảng tên các bậc.
 *
 * Cả bên gửi (route.ts) lẫn bên đọc (chat-client.tsx) đều dùng chung hàm ở đây,
 * nên hai đầu không thể lệch định dạng — kiểu lỗi mà biểu hiện duy nhất là
 * người dùng thấy "Có lỗi xảy ra khi kết nối với AI" thay vì lời giải thích
 * thật.
 */

export type RateLimitReason = "user-daily" | "user-minute" | "app-daily" | "app-hourly";

/** Các quỹ lượt tách rời nhau. Nova và Nova Code chung một GPU nên chung quỹ `local`. */
export type TurnPool = QuotaTier | "local";

export function poolOf(tier: ModelTier): TurnPool {
  return isQuotaTier(tier) ? tier : "local";
}

export interface RateLimit {
  /** Bậc người dùng đang chọn. */
  tier: ModelTier;
  /**
   * Trạng thái của MỌI quỹ, null = quỹ đó nhận được đúng request này. Server kiểm
   * bằng chính bộ đếm: đoán thì có lúc chỉ người dùng sang một cái tường khác, có
   * lúc bảo họ về trong khi họ còn chat được.
   */
  blocked: Record<TurnPool, RateLimitReason | null>;
  /** Lúc lượt theo ngày mở lại, epoch ms. */
  reopensAt: number;
  /** Chọn Nova, GPU không dậy được, và lượt dự phòng sang Nhanh cũng bị chặn. */
  gpuDown: boolean;
}

const PREFIX = "RATE_LIMITED:";

export function formatRateLimited({ tier, blocked, reopensAt, gpuDown }: RateLimit): string {
  return PREFIX + JSON.stringify({ tier, blocked, reopensAt, gpuDown });
}

export function parseRateLimited(errorMessage: string): RateLimit | null {
  if (!errorMessage.startsWith(PREFIX)) return null;
  try {
    const limit = JSON.parse(errorMessage.slice(PREFIX.length)) as RateLimit;
    return limit.blocked && limit.tier in MODEL_TIERS ? limit : null;
  } catch {
    return null;
  }
}

/**
 * Có nên hiện nút gửi lại không, với bậc ĐANG chọn (có thể đã đổi sau khi bị chặn).
 *
 * Trần ngày thì không: mỗi lần bấm là thêm một request đâm vào đúng cái tường đó.
 * Trần phút và trần giờ tự mở lại sớm nên vẫn cho.
 */
export function canSendAgain({ blocked }: RateLimit, tier: ModelTier): boolean {
  const reason = blocked[poolOf(tier)];
  return reason !== "user-daily" && reason !== "app-daily";
}

/**
 * Câu chữ hiện cho người dùng: hết cái gì, rồi làm gì tiếp.
 *
 * KHÔNG nêu con số trần. Người dùng không cần biết "90 lượt", và in ra thì mỗi
 * lần đổi env lại thành một câu chữ nói dối.
 *
 * `timeZone` chỉ để test; bỏ trống là múi giờ của trình duyệt.
 */
export function rateLimitNotice(limit: RateLimit, timeZone?: string): string {
  return `${whatHappened(limit)} ${whatNext(limit, timeZone)}`;
}

// Nhãn luôn lấy từ MODEL_TIERS, để đổi tên bậc trong menu thì câu ở đây đổi theo.
const labelOf = (pool: TurnPool) => MODEL_TIERS[pool].label;

function whatHappened({ tier, blocked, gpuDown }: RateLimit): string {
  const nova = labelOf("local");
  const fast = labelOf("fast");

  if (gpuDown) {
    const start = `${nova} đang không khởi động được, và`;
    if (blocked.fast === "app-daily") return `${start} mức ${fast} hôm nay cũng đã hết lượt chung của cả app.`;
    if (blocked.fast === "app-hourly") return `${start} mức ${fast} cũng đang quá tải trong giờ này.`;
    return `${start} lượt ${fast} của bạn hôm nay cũng đã hết.`;
  }

  const pool = poolOf(tier);
  if (blocked[pool] === "user-minute") return `Bạn gửi cho ${nova} hơi nhanh.`;
  if (blocked[pool] === "app-hourly") return `Mức ${labelOf(pool)} đang quá tải trong giờ này.`;
  if (pool === "local" && blocked.local === "app-daily") {
    return `Hôm nay cả app đã dùng hết mức ${nova} (tính chung với ${MODEL_TIERS["local-code"].label}).`;
  }
  if (blocked[pool] === "app-daily") return `Hôm nay mức ${labelOf(pool)} đã hết lượt chung của cả app.`;

  // Chỉ gộp những quỹ mà CHÍNH người này đã dùng hết.
  const geminiUsedUp = blocked.fast === "user-daily" && blocked.smart === "user-daily";
  if (geminiUsedUp && blocked.local === "user-daily") return "Bạn đã dùng hết lượt của mọi mức hôm nay.";
  if (pool === "local") {
    return `Bạn đã dùng hết mức ${nova} hôm nay (tính chung với ${MODEL_TIERS["local-code"].label}).`;
  }
  if (geminiUsedUp) return `Bạn đã dùng hết lượt Gemini hôm nay (cả ${fast} và ${labelOf("smart")}).`;
  return `Bạn đã dùng hết lượt ${labelOf(pool)} hôm nay.`;
}

function whatNext({ tier, blocked, reopensAt, gpuDown }: RateLimit, timeZone?: string): string {
  const nova = labelOf("local");
  const pool = poolOf(tier);

  if (!gpuDown && blocked[pool] === "user-minute") return "Chờ khoảng một phút rồi thử lại nhé.";

  const open = (["fast", "smart", "local"] as const).filter(
    (other) => blocked[other] === null && !(gpuDown && other === "local")
  );
  if (open.length > 0) return `Đổi sang ${open.map(labelOf).join(" hoặc ")} để chat tiếp.`;

  if (gpuDown) return `Thử lại ${nova} sau ít phút nhé.`;
  if (blocked[pool] === "app-hourly") return "Thử lại sau ít phút nhé.";
  if (blocked.local === "user-minute") return `Chờ khoảng một phút rồi đổi sang ${nova} nhé.`;

  // Kèm ngày: lượt mở lại lúc nửa đêm giờ Mỹ, nên tuỳ lúc đọc mà "15:00" là hôm
  // nay hoặc ngày mai.
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "numeric",
    hourCycle: "h23",
  }).formatToParts(reopensAt);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `Lượt mới mở lại lúc ${part("hour")}:${part("minute")} ngày ${part("day")}/${part("month")}.`;
}
