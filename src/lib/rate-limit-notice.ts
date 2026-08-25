import type { ModelTier } from "./models";

/**
 * Định dạng dây dẫn giữa route chat và giao diện khi một lượt bị chặn vì trần,
 * cùng câu chữ hiện cho người dùng.
 *
 * Tách khỏi `rate-limit.ts` vì file đó import `@/db` — kéo nó vào một component
 * `"use client"` là kéo cả Drizzle lẫn chuỗi kết nối database vào bundle trình
 * duyệt. File này thuần, không import gì ngoài một kiểu.
 *
 * Cả bên gửi (route.ts) lẫn bên đọc (chat-client.tsx) đều dùng chung hàm ở đây,
 * nên hai đầu không thể lệch định dạng — kiểu lỗi mà biểu hiện duy nhất là
 * người dùng thấy "Có lỗi xảy ra khi kết nối với AI" thay vì lời giải thích
 * thật.
 */

export type RateLimitReason = "user-daily" | "app-daily" | "app-hourly";

const PREFIX = "RATE_LIMITED";

export function formatRateLimited(reason: RateLimitReason, tier: ModelTier): string {
  return `${PREFIX}:${reason}:${tier}`;
}

export function parseRateLimited(
  errorMessage: string
): { reason: RateLimitReason; tier: ModelTier } | null {
  const match = errorMessage.match(
    /RATE_LIMITED:(user-daily|app-daily|app-hourly):(fast|smart)/
  );
  if (!match) return null;
  return { reason: match[1] as RateLimitReason, tier: match[2] as ModelTier };
}

/**
 * Câu chữ hiện cho người dùng.
 *
 * Nguyên tắc: nói rõ hết lượt của AI hay của cả app, và LUÔN chỉ ra việc tiếp
 * theo làm được. Bậc Thông minh hết lượt mà bậc Nhanh còn nguyên là trường hợp
 * hay gặp nhất — quỹ Thông minh chỉ có 80 lượt/ngày cho cả app — nên ở đó phải
 * mời người ta đổi bậc, thay vì để họ tưởng app hỏng và đóng tab.
 *
 * KHÔNG nêu con số trần. Người dùng không cần biết "90 lượt", và in ra thì mỗi
 * lần đổi env lại thành một câu chữ nói dối.
 */
export function rateLimitNotice(reason: RateLimitReason, tier: ModelTier): string {
  const switchHint = " Đổi sang mức Nhanh để trò chuyện tiếp.";

  if (reason === "app-hourly") {
    return tier === "smart"
      ? "Mức Thông minh đang quá tải trong giờ này." + switchHint
      : "NovaChat đang quá tải trong giờ này. Thử lại sau ít phút nhé.";
  }

  if (reason === "user-daily") {
    return tier === "smart"
      ? "Bạn đã dùng hết lượt mức Thông minh hôm nay." + switchHint
      : "Bạn đã dùng hết lượt trò chuyện hôm nay. Hẹn gặp lại bạn vào ngày mai.";
  }

  return tier === "smart"
    ? "Mức Thông minh đã hết lượt cho hôm nay." + switchHint
    : "NovaChat đã hết lượt cho hôm nay. Hẹn gặp lại bạn vào ngày mai.";
}
