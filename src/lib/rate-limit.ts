import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { usageCounters } from "@/db/schema";
import type { ModelTier } from "./models";
import type { RateLimitReason } from "./rate-limit-notice";

/**
 * Trần số lượt gọi model, để một người — hoặc một script — không vét sạch hạn
 * mức Gemini của cả app trong một buổi sáng.
 *
 * ĐẾM LƯỢT GỌI MODEL, KHÔNG ĐẾM TIN NHẮN. Một tin nhắn gửi vào đoạn chat còn
 * mang tên mặc định tốn HAI lượt (câu trả lời + đặt tiêu đề), các tin sau tốn
 * một. Đếm tin nhắn thì phải đoán một hệ số quy đổi, và lần đoán đầu tiên (1,25)
 * đã sai — khách xem demo gửi rất ít tin mỗi đoạn chat nên tỉ lệ thật nằm quanh
 * 1,4–1,5.
 *
 * HAI QUỸ RIÊNG BIỆT, KHÔNG PHẢI MỘT. Hạn mức Gemini tính theo từng model:
 *
 *   Bậc Nhanh      = 500 + 500 = 1.000 lượt/ngày (hai model Flash-Lite)
 *   Bậc Thông minh = 4 x 20    =    80 lượt/ngày (bốn model Flash)
 *
 * Một trần chung cho cả hai là sai hình dạng: người dùng bậc Thông minh giết
 * sạch 80 lượt của mọi người trong khi bộ đếm chung mới nhích 80/1080 và chưa
 * chạm trần nào. Nên mỗi bậc có bộ đếm riêng.
 *
 * ĐẶT TIÊU ĐỀ LUÔN TRỪ VÀO QUỸ NHANH, kể cả khi người dùng đang ở bậc Thông
 * minh: `TITLE_MODEL` là một model Flash-Lite cố định, không đổi theo bậc.
 */

/** Ngưỡng mặc định = đúng bảng số đã duyệt. Biến môi trường ghi đè được. */
const DEFAULTS = {
  userDaily: { fast: 90, smart: 5 },
  ownerDaily: { fast: 100, smart: 15 },
  appDaily: { fast: 800, smart: 45 },
  appHourly: { fast: 200, smart: 12 },
} as const;

/**
 * Đọc ngưỡng từ env, thiếu hoặc rác thì dùng mặc định ở trên.
 *
 * CỐ Ý không "thiếu env = không giới hạn": quên một biến lúc deploy sẽ mở toang
 * đúng cái cửa mà toàn bộ file này sinh ra để đóng. Cũng cố ý không "thiếu env =
 * chặn hết": như vậy một biến gõ sai làm chết cả app. Mặc định bằng đúng số đã
 * duyệt là lựa chọn duy nhất mà cả hai kiểu nhầm đều không gây hại.
 */
function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function limits(tier: ModelTier) {
  const T = tier.toUpperCase();
  return {
    user: envInt(`RATE_LIMIT_${T}_USER_DAILY`, DEFAULTS.userDaily[tier]),
    owner: envInt(`RATE_LIMIT_${T}_OWNER_DAILY`, DEFAULTS.ownerDaily[tier]),
    appDay: envInt(`RATE_LIMIT_${T}_APP_DAILY`, DEFAULTS.appDaily[tier]),
    appHour: envInt(`RATE_LIMIT_${T}_APP_HOURLY`, DEFAULTS.appHourly[tier]),
  };
}

/**
 * Múi giờ dùng để cắt ngày.
 *
 * PHẢI trùng với lúc Google reset hạn mức ngày, nếu không cả thiết kế này vô
 * nghĩa: cửa sổ của mình reset lúc nửa đêm giờ Việt Nam trong khi Google reset
 * lúc ~14h giờ Việt Nam thì MỘT ngày của Google trải qua hai cửa sổ của mình —
 * tức là hạn mức thật bị tiêu gấp đôi trần mình đặt.
 *
 * Mặc định là giờ Thái Bình Dương vì tài liệu Google ghi nguyên văn "Requests
 * per day (RPD) quotas reset at midnight Pacific time". CHƯA ĐO ĐƯỢC trên tài
 * khoản thật — chatbot Gemini từng nói 00:00 UTC, và hai nguồn đó mâu thuẫn
 * nhau. Tài liệu thắng chatbot, nhưng cách giải quyết thật là nhìn biểu đồ RPD
 * trong AI Studio xem ranh giới ngày rơi vào đâu. Vì vậy nó là biến môi trường:
 * đo xong đổi một dòng env, không phải sửa code.
 */
function quotaDay(now: Date): string {
  const timeZone = process.env.RATE_LIMIT_RESET_TIMEZONE || "America/Los_Angeles";
  try {
    // en-CA cho thẳng dạng YYYY-MM-DD, không phải cắt chuỗi.
    return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
  } catch {
    // Múi giờ gõ sai thì vẫn phải đếm được — thà cắt ngày sai chỗ còn hơn ném
    // lỗi và chặn mọi lượt chat.
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(now);
  }
}

/** Cửa sổ giờ dùng UTC: nó chỉ để chặn một cú dồn, không cần khớp với ai. */
function quotaHour(now: Date): string {
  return now.toISOString().slice(0, 13);
}

export type Cost = { fast: number; smart: number };

/**
 * Một request tốn bao nhiêu lượt, và trừ vào quỹ nào.
 *
 * Tách riêng ra để test được mà không cần database — đây là phần dễ sai nhất và
 * cũng là phần rẻ nhất để kiểm.
 */
export function callCost(tier: ModelTier, willGenerateTitle: boolean): Cost {
  const cost: Cost = { fast: 0, smart: 0 };
  cost[tier] += 1;
  // Tiêu đề luôn chạy bằng TITLE_MODEL — một model của bậc Nhanh.
  if (willGenerateTitle) cost.fast += 1;
  return cost;
}

export type RateLimitDecision =
  | { allowed: true }
  | { allowed: false; reason: RateLimitReason; tier: ModelTier };

function isOwner(userId: string): boolean {
  const owner = process.env.RATE_LIMIT_OWNER_USER_ID?.trim();
  return owner !== undefined && owner !== "" && owner === userId;
}

/**
 * Kiểm tra rồi cộng dồn. Trả về quyết định cho MỘT request.
 *
 * Phải gọi SAU khi đã kiểm quyền sở hữu đoạn chat: chỉ tới lúc đó mới biết đoạn
 * chat còn mang tên mặc định hay không, tức là mới tính được giá của request.
 *
 * Đọc trước rồi mới ghi, KHÔNG phải cộng-rồi-kiểm. Hai request đồng thời có thể
 * cùng đọc được một giá trị cũ và cùng lọt qua — chấp nhận được, vì RPM đỉnh đo
 * được là 5 và phần dự phòng 10% nuốt trọn sai số đó. Đổi lại, một request bị
 * chặn KHÔNG làm bộ đếm phình lên, nên ai đó bấm liên tục vào tường cũng không
 * đẩy được người khác ra.
 */
export async function checkAndConsume(
  userId: string,
  tier: ModelTier,
  willGenerateTitle: boolean,
  now: Date = new Date()
): Promise<RateLimitDecision> {
  const cost = callCost(tier, willGenerateTitle);
  const day = quotaDay(now);
  const hour = quotaHour(now);
  const owner = isOwner(userId);

  // Chỉ đụng tới quỹ nào request này thật sự tiêu.
  const tiers = (["fast", "smart"] as const).filter((t) => cost[t] > 0);

  const keyFor = {
    user: (t: ModelTier) => `u:${userId}:${t}:${day}`,
    appDay: (t: ModelTier) => `a:${t}:${day}`,
    appHour: (t: ModelTier) => `a:${t}:h:${hour}`,
  };

  // Giữ luôn số phải cộng cạnh mỗi khoá, thay vì suy ngược ra bậc từ chuỗi khoá
  // lúc ghi. Suy ngược chạy được nhưng phụ thuộc vào việc userId không bao giờ
  // chứa chữ "fast" — đúng với uuid, nhưng là loại giả định không nên gieo.
  const touched: { key: string; amount: number }[] = [];
  for (const t of tiers) {
    touched.push({ key: keyFor.user(t), amount: cost[t] });
    // Chủ app không cộng vào bộ đếm chung và cũng không bị nó chặn — cả hai
    // chiều. Đây là lý do tồn tại của phần miễn trừ: một buổi demo không bao
    // giờ được khoá chủ app ra khỏi app của chính họ.
    if (!owner) {
      touched.push({ key: keyFor.appDay(t), amount: cost[t] });
      touched.push({ key: keyFor.appHour(t), amount: cost[t] });
    }
  }

  const rows = await db
    .select({ key: usageCounters.key, count: usageCounters.count })
    .from(usageCounters)
    .where(inArray(usageCounters.key, touched.map((row) => row.key)));

  const current = new Map(rows.map((row) => [row.key, row.count]));
  const used = (key: string) => current.get(key) ?? 0;

  for (const t of tiers) {
    const limit = limits(t);
    const need = cost[t];

    const userLimit = owner ? limit.owner : limit.user;
    if (used(keyFor.user(t)) + need > userLimit) {
      return { allowed: false, reason: "user-daily", tier: t };
    }

    if (!owner) {
      if (used(keyFor.appDay(t)) + need > limit.appDay) {
        return { allowed: false, reason: "app-daily", tier: t };
      }
      if (used(keyFor.appHour(t)) + need > limit.appHour) {
        return { allowed: false, reason: "app-hourly", tier: t };
      }
    }
  }

  // Một câu lệnh cho tất cả các khoá: mỗi lượt chat đã phải chờ vài vòng gọi DB
  // rồi, không đáng thêm ba vòng nữa chỉ để cộng ba con số.
  const values = touched.map((row) => sql`(${row.key}, ${row.amount}, now())`);

  await db.execute(sql`
    insert into usage_counters (key, count, updated_at)
    values ${sql.join(values, sql`, `)}
    on conflict (key) do update
      set count = usage_counters.count + excluded.count,
          updated_at = now()
  `);

  return { allowed: true };
}
