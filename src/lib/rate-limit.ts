import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { usageCounters } from "@/db/schema";
import { tryConsume } from "./usage-counter";
import type { LocalTier, QuotaTier } from "./models";
import type { RateLimit, RateLimitReason } from "./rate-limit-notice";
import { isOwner } from "./owner";
import { envInt, nextQuotaReset, quotaDay } from "./quota-day";
import { novaAppUsage, novaUsage, type NovaUsage } from "./nova-quota";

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
  // Hai bậc tự host dùng CHUNG một GPU nên dùng chung một trần. Phần theo ngày
  // tính bằng token, xem `nova-quota.ts`; trần phút chặn việc gửi dồn.
  localUserMinute: 6,
  // Tavily: 1.000 credit/tháng cho cả app. Trần mỗi người tính theo LẦN tìm,
  // trần toàn app tính theo CREDIT (một lần tìm tốn 1 hoặc 2).
  webUserDaily: 30,
  webAppDaily: 100,
  // Mỗi câu nối tiếp tốn một lượt Gemini, kể cả khi rốt cuộc không cần tìm.
  rewriteUserDaily: 60,
  // Gemini Embedding 2, gói miễn phí: 1.000 đoạn mỗi ngày cho cả app, câu hỏi cũng
  // tốn một. Chừa 100 cho câu hỏi. Một tệp 94 trang là 298 đoạn.
  embedUserDaily: 450,
  embedAppDaily: 900,
} as const;

function limits(tier: QuotaTier) {
  const T = tier.toUpperCase();
  return {
    user: envInt(`RATE_LIMIT_${T}_USER_DAILY`, DEFAULTS.userDaily[tier]),
    owner: envInt(`RATE_LIMIT_${T}_OWNER_DAILY`, DEFAULTS.ownerDaily[tier]),
    appDay: envInt(`RATE_LIMIT_${T}_APP_DAILY`, DEFAULTS.appDaily[tier]),
    appHour: envInt(`RATE_LIMIT_${T}_APP_HOURLY`, DEFAULTS.appHourly[tier]),
  };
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

const localMinuteKey = (userId: string, now: Date) =>
  `u:${userId}:local:m:${now.toISOString().slice(0, 16)}`; // YYYY-MM-DDTHH:MM
const localMinuteLimit = () => envInt("RATE_LIMIT_LOCAL_USER_MINUTE", DEFAULTS.localUserMinute);

/** Hết token trong ngày thì vì mức nào. Mức của mình xét trước: nói "cả app hết" lúc đó là nói sai. */
async function novaDayBlock(userId: string, now: Date): Promise<"user-daily" | "app-daily" | null> {
  const isUsedUp = ({ used, limit }: NovaUsage) => used >= limit;
  const [own, app] = await Promise.all([
    novaUsage(userId, now),
    isOwner(userId) ? null : novaAppUsage(now),
  ]);
  if (isUsedUp(own)) return "user-daily";
  return app && isUsedUp(app) ? "app-daily" : null;
}

/** Quỹ Nova có nhận thêm một lượt không — chỉ đọc, KHÔNG trừ. */
async function localBlock(userId: string, now: Date): Promise<RateLimitReason | null> {
  // Hạn mức ngày xét TRƯỚC: bảo người ta "chờ một phút" lúc đã hết ngày là nói sai.
  const dayBlock = await novaDayBlock(userId, now);
  if (dayBlock) return dayBlock;
  const [row] = await db
    .select({ count: usageCounters.count })
    .from(usageCounters)
    .where(eq(usageCounters.key, localMinuteKey(userId, now)));
  return (row?.count ?? 0) >= localMinuteLimit() ? "user-minute" : null;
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
 * Trần cho hai bậc tự host. Không đụng tới hạn mức Google.
 *
 * Token chỉ biết được khi câu trả lời XONG, nên ở đây chỉ hỏi "còn không": còn thì
 * chạy trọn câu, câu cuối có thể làm lố. Trần phút giữ cho phần lố đó nhỏ khi có
 * người gửi nhiều câu cùng lúc.
 */
export async function consumeLocalTurn(
  userId: string,
  tier: LocalTier,
  willGenerateTitle: boolean,
  now: Date = new Date()
): Promise<RateLimitDecision> {
  // Hạn mức ngày trước: lượt bị chặn vì hết token không được ăn vào trần phút.
  if (!(await novaDayBlock(userId, now)) && (await tryConsume(localMinuteKey(userId, now), 1, localMinuteLimit()))) {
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
 * Có được nhờ Gemini viết lại câu tìm không. false thì tìm bằng câu gốc.
 *
 * Lượt gọi này trừ vào quỹ Nhanh của CẢ APP vì nó tiêu cùng hạn mức Google, nhưng
 * không trừ vào lượt Nhanh của người dùng: họ không chọn gọi nó. Trần riêng mỗi
 * người chặn một script vét quỹ chung. Hết lượt tìm web thì viết lại cũng vô ích.
 */
export async function consumeSearchRewrite(userId: string, now: Date = new Date()): Promise<boolean> {
  const day = quotaDay(now);
  const webKeys = { user: `u:${userId}:web:${day}`, app: `a:web:${day}` };
  const rows = await db
    .select({ key: usageCounters.key, count: usageCounters.count })
    .from(usageCounters)
    .where(inArray(usageCounters.key, [webKeys.user, webKeys.app]));
  const used = (key: string) => rows.find((row) => row.key === key)?.count ?? 0;
  if (used(webKeys.user) >= envInt("RATE_LIMIT_WEB_USER_DAILY", DEFAULTS.webUserDaily)) return false;
  if (used(webKeys.app) >= envInt("RATE_LIMIT_WEB_APP_DAILY", DEFAULTS.webAppDaily)) return false;
  return consumeRewrite(userId, now);
}

/** Như trên, cho câu tìm trong tệp (`rag/rephrase.ts`). Hai loại dùng chung một trần. */
export async function consumeRewrite(userId: string, now: Date = new Date()): Promise<boolean> {
  const day = quotaDay(now);
  const userLimit = envInt("RATE_LIMIT_REWRITE_USER_DAILY", DEFAULTS.rewriteUserDaily);
  if (!(await tryConsume(`u:${userId}:rewrite:${day}`, 1, userLimit))) return false;
  // Chủ app không đụng tới quỹ chung, giống `checkAndConsume`.
  if (isOwner(userId)) return true;
  const { appDay, appHour } = limits("fast");
  return (
    (await tryConsume(`a:fast:${day}`, 1, appDay)) &&
    (await tryConsume(`a:fast:h:${quotaHour(now)}`, 1, appHour))
  );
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
