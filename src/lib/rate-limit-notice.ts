import { isQuotaTier, MODEL_TIERS } from "./models";
import type { ModelTier, QuotaTier } from "./models";

/**
 * Định dạng dây dẫn giữa route chat và giao diện khi một lượt bị chặn vì trần,
 * cùng câu chữ hiện cho người dùng.
 *
 * Tách khỏi `rate-limit.ts` vì file đó import `@/db` — kéo nó vào một component
 * `"use client"` là kéo cả Drizzle lẫn chuỗi kết nối database vào bundle trình
 * duyệt. File này thuần, không import gì ngoài bảng tên hai bậc.
 *
 * Cả bên gửi (route.ts) lẫn bên đọc (chat-client.tsx) đều dùng chung hàm ở đây,
 * nên hai đầu không thể lệch định dạng — kiểu lỗi mà biểu hiện duy nhất là
 * người dùng thấy "Có lỗi xảy ra khi kết nối với AI" thay vì lời giải thích
 * thật.
 */

export type RateLimitReason = "user-daily" | "user-minute" | "app-daily" | "app-hourly";

/** "none" chứ không phải chuỗi rỗng: chuỗi rỗng làm regex bên dưới mơ hồ. */
type Alternative = QuotaTier | "none";

export function formatRateLimited(
  reason: RateLimitReason,
  tier: ModelTier,
  alternative: QuotaTier | null
): string {
  const alt: Alternative = alternative ?? "none";
  return `RATE_LIMITED:${reason}:${tier}:${alt}`;
}

export function parseRateLimited(errorMessage: string): {
  reason: RateLimitReason;
  tier: ModelTier;
  alternative: QuotaTier | null;
} | null {
  const match = errorMessage.match(
    /RATE_LIMITED:(user-daily|user-minute|app-daily|app-hourly):(fast|smart|local|local-code):(fast|smart|none)/
  );
  if (!match) return null;
  return {
    reason: match[1] as RateLimitReason,
    tier: match[2] as ModelTier,
    alternative: match[3] === "none" ? null : (match[3] as QuotaTier),
  };
}

/**
 * Câu chữ hiện cho người dùng.
 *
 * Nguyên tắc: nói rõ hết lượt của bậc nào, và chỉ mời đổi bậc khi bậc kia THẬT
 * SỰ nhận được request đó — `alternative` đã được server kiểm bằng chính bộ đếm,
 * không phải đoán.
 *
 * Vì sao không đoán được: hai quỹ hoàn toàn tách rời (Nhanh 1.000/ngày, Thông
 * minh 80/ngày). Cạn bên này không nói gì về bên kia. Bản đầu của file này mặc
 * định "hết Nhanh là hết tất cả" nên bảo người dùng hẹn ngày mai trong khi bậc
 * Thông minh còn nguyên — và ở chiều ngược lại thì mời đổi sang Nhanh mà không
 * kiểm, tức là có lúc chỉ thẳng người ta sang một cái tường khác.
 *
 * KHÔNG nêu con số trần. Người dùng không cần biết "90 lượt", và in ra thì mỗi
 * lần đổi env lại thành một câu chữ nói dối.
 */
export function rateLimitNotice(
  reason: RateLimitReason,
  tier: ModelTier,
  alternative: QuotaTier | null
): string {
  // Lấy nhãn từ MODEL_TIERS để câu thông báo không tự khai lại tên bậc — đổi
  // tên bậc trong menu mà quên chỗ này thì hai nơi gọi cùng một thứ bằng hai
  // cái tên.
  //
  // Hai bậc tự host chung một trần, nên phải nêu cả hai: chỉ nói "hết Nova" là
  // đẩy người ta sang Nova Code, vốn cũng đã hết.
  const name = isQuotaTier(tier)
    ? MODEL_TIERS[tier].label
    : `${MODEL_TIERS.local.label} và ${MODEL_TIERS["local-code"].label}`;

  if (reason === "user-minute") {
    return "Bạn gửi hơi nhanh. Chờ khoảng một phút rồi thử lại nhé.";
  }

  const hint = alternative
    ? ` Đổi sang mức ${MODEL_TIERS[alternative].label} để trò chuyện tiếp.`
    : " Hẹn gặp lại bạn vào ngày mai.";

  if (reason === "app-hourly") {
    // Trần giờ tự mở lại sau chưa tới một tiếng, nên đừng hẹn ngày mai.
    return alternative
      ? `Mức ${name} đang quá tải trong giờ này.` +
          ` Đổi sang mức ${MODEL_TIERS[alternative].label} để trò chuyện tiếp.`
      : `Mức ${name} đang quá tải trong giờ này. Thử lại sau ít phút nhé.`;
  }

  if (reason === "user-daily") {
    return `Bạn đã dùng hết lượt mức ${name} hôm nay.` + hint;
  }

  return `Mức ${name} đã hết lượt cho hôm nay.` + hint;
}
