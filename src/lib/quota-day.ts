/** Một "ngày" của các hạn mức: bắt đầu và kết thúc lúc nào, và đọc ngưỡng từ env. */

/**
 * Đọc ngưỡng từ env, thiếu hoặc rác thì dùng mặc định ở trên.
 *
 * CỐ Ý không "thiếu env = không giới hạn": quên một biến lúc deploy sẽ mở toang
 * đúng cái cửa mà toàn bộ file này sinh ra để đóng. Cũng cố ý không "thiếu env =
 * chặn hết": như vậy một biến gõ sai làm chết cả app. Mặc định bằng đúng số đã
 * duyệt là lựa chọn duy nhất mà cả hai kiểu nhầm đều không gây hại.
 */
export function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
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
export function quotaDay(now: Date): string {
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

const STEP = 15 * 60_000;

/**
 * Lúc trần ngày mở lại: thời điểm đầu tiên mà `quotaDay` đổi sang ngày khác.
 *
 * Dò từng 15 phút thay vì tính độ lệch múi giờ: ngày đổi giờ mùa dài 23 hoặc 25
 * tiếng, và mọi múi giờ đều lệch UTC một bội số của 15 phút.
 */
export function nextQuotaReset(now: Date): number {
  const today = quotaDay(now);
  let at = (Math.floor(now.getTime() / STEP) + 1) * STEP;
  while (quotaDay(new Date(at)) === today) at += STEP;
  return at;
}

/** Lúc ngày hiện tại bắt đầu: ngược chiều với `nextQuotaReset`, cùng cách dò. */
export function quotaDayStart(now: Date): Date {
  const today = quotaDay(now);
  let at = Math.floor(now.getTime() / STEP) * STEP;
  while (quotaDay(new Date(at - STEP)) === today) at -= STEP;
  return new Date(at);
}
