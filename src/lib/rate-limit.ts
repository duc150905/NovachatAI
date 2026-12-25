import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { usageCounters } from "@/db/schema";
import { tryConsume } from "./usage-counter";
import type { LocalTier, QuotaTier } from "./models";
import type { RateLimit, RateLimitReason } from "./rate-limit-notice";
import { isOwner } from "./owner";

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
 *   Bậc Thông minh = 2 x 20    =    40 lượt/ngày (hai model Flash)
 *
 * Một trần chung cho cả hai là sai hình dạng: người dùng bậc Thông minh giết
 * sạch 40 lượt của mọi người trong khi bộ đếm chung mới nhích 40/1040 và chưa
 * chạm trần nào. Nên mỗi bậc có bộ đếm riêng.
 *
 * ĐẶT TIÊU ĐỀ LUÔN TRỪ VÀO QUỸ NHANH, kể cả khi người dùng đang ở bậc Thông
 * minh: `TITLE_MODEL` là một model Flash-Lite cố định, không đổi theo bậc.
 */

/** Ngưỡng mặc định = đúng bảng số đã duyệt. Biến môi trường ghi đè được. */
const DEFAULTS = {
  userDaily: { fast: 90, smart: 5 },
  ownerDaily: { fast: 100, smart: 15 },
  // Trần Thông minh hạ từ 45 xuống 20 khi bậc này mất hai model (80 → 40 lượt).
  // Chủ app đếm riêng (15) nên tổng là 35, còn chừa lại 5.
  appDaily: { fast: 800, smart: 20 },
  appHourly: { fast: 200, smart: 12 },
  // GPU tự thuê, tính tiền theo thời gian chạy. Hai bậc tự host dùng CHUNG một
  // GPU nên dùng chung một trần.
  localUserDaily: 60,
  localUserMinute: 6,
  // Tavily: 1.000 credit/tháng cho cả app. Trần mỗi người tính theo LẦN tìm,
  // trần toàn app tính theo CREDIT (một lần tìm tốn 1 hoặc 2).
  webUserDaily: 30,
  webAppDaily: 100,
  // Gemini Embedding 2, gói miễn phí: 1.000 đoạn mỗi ngày cho cả app, câu hỏi cũng
  // tốn một. Chừa 100 cho câu hỏi. Một tệp 94 trang là 298 đoạn.
  embedUserDaily: 450,
  embedAppDaily: 900,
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

function limits(tier: QuotaTier) {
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

/**
 * Lúc trần ngày mở lại: thời điểm đầu tiên mà `quotaDay` đổi sang ngày khác.
 *
 * Dò từng 15 phút thay vì tính độ lệch múi giờ: ngày đổi giờ mùa dài 23 hoặc 25
 * tiếng, và mọi múi giờ đều lệch UTC một bội số của 15 phút. Chỉ chạy khi một
 * lượt bị chặn.
 */
function nextQuotaReset(now: Date): number {
  const step = 15 * 60_000;
  const today = quotaDay(now);
  let at = (Math.floor(now.getTime() / step) + 1) * step;
  while (quotaDay(new Date(at)) === today) at += step;
  return at;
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
export function callCost(tier: QuotaTier, willGenerateTitle: boolean): Cost {
  const cost: Cost = { fast: 0, smart: 0 };
  cost[tier] += 1;
  // Tiêu đề luôn chạy bằng TITLE_MODEL — một model của bậc Nhanh.
  if (willGenerateTitle) cost.fast += 1;
  return cost;
}

export type RateLimitDecision =
  | {
      allowed: true;
      /**
       * Có được phép tiêu một lượt gọi model để ĐẶT TÊN đoạn chat không.
       *
       * false khi đoạn chat cần tên nhưng quỹ Nhanh không còn chỗ cho lượt gọi
       * đó. Nơi gọi phải lấy tên từ đoạn cắt câu hỏi đầu thay vì gọi model —
       * `generateChatTitle` vốn đã có sẵn đường lui đó cho trường hợp lượt gọi
       * hỏng, ở đây chỉ là đi thẳng vào đường lui mà không tốn lượt.
       *
       * Vì sao đáng làm: tên đoạn chat chỉ là điểm tô, còn không có nó thì cạn
       * quỹ Nhanh nghĩa là KHÔNG MỞ ĐƯỢC đoạn chat mới nào trong ngày, kể cả ở
       * bậc Thông minh — vì tin nhắn đầu tiên luôn cần một lượt Nhanh để đặt
       * tên. Hy sinh cái tên để giữ lại cả cuộc trò chuyện là đổi chác dễ chọn.
       */
      titleGranted: boolean;
    }
  | ({ allowed: false } & RateLimit);

/** Đọc bộ đếm của cả hai bậc Gemini, kèm phép thử một request — CHƯA cộng gì. */
async function readQuota(userId: string, now: Date) {
  const day = quotaDay(now);
  const hour = quotaHour(now);
  const owner = isOwner(userId);

  const keyFor = {
    user: (t: QuotaTier) => `u:${userId}:${t}:${day}`,
    appDay: (t: QuotaTier) => `a:${t}:${day}`,
    appHour: (t: QuotaTier) => `a:${t}:h:${hour}`,
  };

  /**
   * Những khoá một request tốn `cost` sẽ phải cộng vào.
   *
   * Giữ luôn số phải cộng cạnh mỗi khoá, thay vì suy ngược ra bậc từ chuỗi khoá
   * lúc ghi. Suy ngược chạy được nhưng phụ thuộc vào việc userId không bao giờ
   * chứa chữ "fast" — đúng với uuid, nhưng là loại giả định không nên gieo.
   */
  function keysFor(cost: Cost): { key: string; amount: number }[] {
    const touched: { key: string; amount: number }[] = [];
    for (const t of ["fast", "smart"] as const) {
      if (cost[t] === 0) continue;
      touched.push({ key: keyFor.user(t), amount: cost[t] });
      // Chủ app không cộng vào bộ đếm chung và cũng không bị nó chặn — cả hai
      // chiều. Đây là lý do tồn tại của phần miễn trừ: một buổi demo không bao
      // giờ được khoá chủ app ra khỏi app của chính họ.
      if (!owner) {
        touched.push({ key: keyFor.appDay(t), amount: cost[t] });
        touched.push({ key: keyFor.appHour(t), amount: cost[t] });
      }
    }
    return touched;
  }

  // Đọc bộ đếm của CẢ HAI bậc trong một lượt, dù request chỉ tiêu một bậc: khi
  // bậc này chạm trần, câu thông báo cần biết bậc kia có thật sự còn chỗ hay
  // không trước khi mời người dùng đổi sang.
  const allKeys = (["fast", "smart"] as const).flatMap((t) => [
    keyFor.user(t),
    keyFor.appDay(t),
    keyFor.appHour(t),
  ]);

  const rows = await db
    .select({ key: usageCounters.key, count: usageCounters.count })
    .from(usageCounters)
    .where(inArray(usageCounters.key, allKeys));

  const current = new Map(rows.map((row) => [row.key, row.count]));
  const used = (key: string) => current.get(key) ?? 0;

  /** Request tốn `cost` có lọt không, và nếu không thì vì trần nào. */
  function verdict(cost: Cost): RateLimitReason | null {
    for (const t of ["fast", "smart"] as const) {
      const need = cost[t];
      if (need === 0) continue;
      const limit = limits(t);

      const userLimit = owner ? limit.owner : limit.user;
      if (used(keyFor.user(t)) + need > userLimit) return "user-daily";

      if (!owner) {
        if (used(keyFor.appDay(t)) + need > limit.appDay) return "app-daily";
        if (used(keyFor.appHour(t)) + need > limit.appHour) return "app-hourly";
      }
    }
    return null;
  }

  /**
   * Thử một bậc, ưu tiên phương án đầy đủ rồi mới tới phương án cắt bớt.
   *
   * Đoạn chat cần tên thì thử "trả lời + đặt tên" trước; không đủ chỗ thì HẠ
   * CẤP xuống "chỉ trả lời" thay vì từ chối luôn. Từ chối là mất cả cuộc trò
   * chuyện chỉ vì thiếu chỗ cho một cái tên — mà cái tên thì đã có sẵn đường
   * lui không tốn lượt gọi nào.
   */
  function attempt(
    t: QuotaTier,
    willGenerateTitle: boolean
  ): { cost: Cost; titleGranted: boolean } | RateLimitReason {
    if (willGenerateTitle) {
      const withTitle = callCost(t, true);
      if (verdict(withTitle) === null) return { cost: withTitle, titleGranted: true };
    }
    const withoutTitle = callCost(t, false);
    const reason = verdict(withoutTitle);
    return reason ?? { cost: withoutTitle, titleGranted: false };
  }

  return { attempt, keysFor };
}

const localKeys = (userId: string, now: Date) => ({
  day: `u:${userId}:local:${quotaDay(now)}`,
  minute: `u:${userId}:local:m:${now.toISOString().slice(0, 16)}`, // YYYY-MM-DDTHH:MM
});
const localLimits = () => ({
  day: envInt("RATE_LIMIT_LOCAL_USER_DAILY", DEFAULTS.localUserDaily),
  minute: envInt("RATE_LIMIT_LOCAL_USER_MINUTE", DEFAULTS.localUserMinute),
});

/** Quỹ Nova có nhận thêm một lượt không — chỉ đọc, KHÔNG trừ. */
async function localBlock(userId: string, now: Date): Promise<RateLimitReason | null> {
  const keys = localKeys(userId, now);
  const limit = localLimits();
  const rows = await db
    .select({ key: usageCounters.key, count: usageCounters.count })
    .from(usageCounters)
    .where(inArray(usageCounters.key, [keys.day, keys.minute]));
  const used = (key: string) => rows.find((row) => row.key === key)?.count ?? 0;

  // Trần ngày xét TRƯỚC: bấm dồn lúc đã hết ngày làm đầy cả trần phút, mà bảo
  // người ta "chờ một phút" lúc đó là nói sai.
  if (used(keys.day) >= limit.day) return "user-daily";
  if (used(keys.minute) >= limit.minute) return "user-minute";
  return null;
}

/**
 * Lời từ chối, kèm trạng thái của MỌI quỹ để câu thông báo chỉ mời sang chỗ thật
 * sự nhận được request này. Vì vậy hai bậc Gemini đi qua `attempt` (có thử hạ
 * cấp, bỏ lượt đặt tên) chứ không chỉ hỏi "còn lượt không".
 */
async function refused(
  userId: string,
  tier: RateLimit["tier"],
  willGenerateTitle: boolean,
  { attempt }: Awaited<ReturnType<typeof readQuota>>,
  now: Date
): Promise<RateLimitDecision> {
  const whyNot = (t: QuotaTier) => {
    const result = attempt(t, willGenerateTitle);
    return typeof result === "string" ? result : null;
  };
  return {
    allowed: false,
    tier,
    blocked: { fast: whyNot("fast"), smart: whyNot("smart"), local: await localBlock(userId, now) },
    reopensAt: nextQuotaReset(now),
    gpuDown: false,
  };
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
  tier: QuotaTier,
  willGenerateTitle: boolean,
  now: Date = new Date()
): Promise<RateLimitDecision> {
  const quota = await readQuota(userId, now);
  const result = quota.attempt(tier, willGenerateTitle);
  if (typeof result === "string") return refused(userId, tier, willGenerateTitle, quota, now);

  // Cộng đúng phương án đã được chấp nhận — có thể là bản đã hạ cấp, không kèm
  // lượt đặt tên.
  //
  // Một câu lệnh cho tất cả các khoá: mỗi lượt chat đã phải chờ vài vòng gọi DB
  // rồi, không đáng thêm ba vòng nữa chỉ để cộng ba con số.
  const values = quota.keysFor(result.cost).map(
    (row) => sql`(${row.key}, ${row.amount}, now())`
  );

  await db.execute(sql`
    insert into usage_counters (key, count, updated_at)
    values ${sql.join(values, sql`, `)}
    on conflict (key) do update
      set count = usage_counters.count + excluded.count,
          updated_at = now()
  `);

  return { allowed: true, titleGranted: result.titleGranted };
}

/**
 * Trần cho hai bậc tự host. Không đụng tới hạn mức Google, nên lượt đặt tiêu đề
 * (chạy trên chính GPU đó) không tính riêng.
 *
 * Chủ app KHÔNG được miễn: đây là tiền thuê GPU, và chính chủ app trả.
 */
export async function consumeLocalTurn(
  userId: string,
  tier: LocalTier,
  willGenerateTitle: boolean,
  now: Date = new Date()
): Promise<RateLimitDecision> {
  const keys = localKeys(userId, now);
  const limit = localLimits();
  // Trần phút trước: lượt bị chặn vì gửi nhanh không được ăn vào trần ngày.
  if ((await tryConsume(keys.minute, 1, limit.minute)) && (await tryConsume(keys.day, 1, limit.day))) {
    return { allowed: true, titleGranted: true };
  }
  return refused(userId, tier, willGenerateTitle, await readQuota(userId, now), now);
}

/**
 * Lượt này có được tìm web không. false thì vẫn trả lời, chỉ là không tra cứu.
 *
 * Trần mỗi người xét trước: người đã hết lượt không được ăn vào phần của cả app.
 */
export async function consumeWebSearch(
  userId: string,
  credits: number,
  now: Date = new Date()
): Promise<boolean> {
  const day = quotaDay(now);
  const userLimit = envInt("RATE_LIMIT_WEB_USER_DAILY", DEFAULTS.webUserDaily);
  if (!(await tryConsume(`u:${userId}:web:${day}`, 1, userLimit))) return false;
  return tryConsume(`a:web:${day}`, credits, envInt("RATE_LIMIT_WEB_APP_DAILY", DEFAULTS.webAppDaily));
}

/**
 * Còn chỗ để đổi `chunks` đoạn thành vector bằng Gemini không. false thì không nạp
 * tệp đó, và Gemini vẫn đọc cả tệp như thường.
 */
export async function consumeEmbedding(userId: string, chunks: number, now: Date = new Date()): Promise<boolean> {
  const day = quotaDay(now);
  const userLimit = envInt("RATE_LIMIT_EMBED_USER_DAILY", DEFAULTS.embedUserDaily);
  if (!(await tryConsume(`u:${userId}:embed:${day}`, chunks, userLimit))) return false;
  return tryConsume(`a:embed:${day}`, chunks, envInt("RATE_LIMIT_EMBED_APP_DAILY", DEFAULTS.embedAppDaily));
}
