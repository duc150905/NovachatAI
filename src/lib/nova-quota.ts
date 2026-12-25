import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { tokenUsage } from "@/db/schema";
import { SELF_HOSTED_MODEL_IDS } from "./models";
import { isOwner } from "./owner";
import { envInt, quotaDayStart } from "./quota-day";

/**
 * Hạn mức mỗi ngày của Nova và Nova Code, tính bằng token quy đổi:
 *
 *     token đọc MỚI + 10 x token viết
 *
 * - Nhân 10 vì viết tốn GPU hơn hẳn: đo được khoảng 570 token đọc mỗi giây, nhưng
 *   chỉ khoảng 22 token viết mỗi giây.
 * - Phần Nova còn nhớ từ câu trước thì không tính. Tệp dưới 10.000 token được gửi
 *   cả tệp ở mọi câu, nên tính luôn phần đó thì mỗi ngày chỉ hỏi được 7-8 câu.
 *
 * Không có bộ đếm riêng: cộng thẳng từ `token_usage`, bảng mà trang Token cũng đọc,
 * nên hai bên không thể lệch nhau.
 */
export const NOVA_OUTPUT_WEIGHT = 10;

const DEFAULT_DAILY_TOKENS = 100_000;

export type NovaUsage = { used: number; limit: number };

/** Đặt tên chat, vector của tệp, và lượt đã chuyển sang Gemini đều không tính. */
export async function novaUsage(userId: string, now: Date = new Date()): Promise<NovaUsage> {
  const { inputTokens, cachedInputTokens, outputTokens } = tokenUsage;
  const [row] = await db
    .select({
      // float8: để nguyên bigint thì driver trả về chuỗi.
      used: sql<number>`coalesce(sum(
        ${inputTokens} - ${cachedInputTokens} + ${NOVA_OUTPUT_WEIGHT}::int * ${outputTokens}
      ), 0)::float8`,
    })
    .from(tokenUsage)
    .where(
      and(
        eq(tokenUsage.userId, userId),
        eq(tokenUsage.kind, "answer"),
        inArray(tokenUsage.model, SELF_HOSTED_MODEL_IDS),
        gte(tokenUsage.createdAt, quotaDayStart(now))
      )
    );

  const limit = isOwner(userId)
    ? envInt("RATE_LIMIT_NOVA_OWNER_DAILY_TOKENS", DEFAULT_DAILY_TOKENS)
    : envInt("RATE_LIMIT_NOVA_USER_DAILY_TOKENS", DEFAULT_DAILY_TOKENS);
  return { used: row.used, limit };
}

/** Làm tròn LÊN: chỉ ghi 0% khi thật sự hết, nếu không người dùng thấy 0% mà vẫn chat được. */
export function remainingPercent({ used, limit }: NovaUsage): number {
  if (used >= limit) return 0;
  return Math.ceil(((limit - used) / limit) * 100);
}
