import { db } from "@/db";
import { tokenUsage, type TokenUsageKind } from "@/db/schema";
import { logError } from "./error-log";
import type { TokenCount } from "./token-count";

/**
 * Ghi số token của một lần gọi model.
 *
 * KHÔNG BAO GIỜ ném lỗi: nó chạy ngay giữa lúc câu trả lời đang tới tay người
 * dùng, và mất một hàng thống kê nhẹ hơn hẳn mất câu trả lời.
 */
export async function recordTokenUsage(
  entry: { userId: string; kind: TokenUsageKind; model: string } & TokenCount
): Promise<void> {
  try {
    await db.insert(tokenUsage).values(entry);
  } catch (error) {
    await logError("token-usage", error, { userId: entry.userId });
  }
}
