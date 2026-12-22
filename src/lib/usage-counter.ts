import { sql } from "drizzle-orm";
import { db } from "@/db";
import { usageCounters } from "@/db/schema";

/**
 * Cộng `amount` vào một bộ đếm nếu còn chỗ. Trả false, và không cộng gì, nếu hết.
 *
 * Kiểm và cộng trong MỘT câu lệnh: trần sinh ra để chặn script gửi dồn, mà gửi
 * dồn chính là lúc "đọc rồi mới ghi" để lọt.
 *
 * `usage_counters` là bảng hệ thống, RLS bật và không có policy nào — xem AGENTS.md.
 */
export async function tryConsume(key: string, amount: number, limit: number): Promise<boolean> {
  if (amount > limit) return false;
  const rows = await db
    .insert(usageCounters)
    .values({ key, count: amount })
    .onConflictDoUpdate({
      target: usageCounters.key,
      set: { count: sql`${usageCounters.count} + ${amount}`, updatedAt: new Date() },
      setWhere: sql`${usageCounters.count} + ${amount} <= ${limit}`,
    })
    .returning({ count: usageCounters.count });
  return rows.length > 0;
}
