"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userSettings } from "@/db/schema";
import { getRequiredUser } from "@/lib/require-user";
import { normalizeCustomInstructions } from "@/lib/system-prompt";
import { loggedAction } from "@/lib/logged-action";

/** null = chưa đặt gì. Chuỗi rỗng không bao giờ được ghi xuống, xem bên dưới. */
export async function getCustomInstructions(): Promise<string | null> {
  return loggedAction("chat/đọc lời dặn", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;

    const [row] = await db
      .select({ customInstructions: userSettings.customInstructions })
      .from(userSettings)
      .where(eq(userSettings.userId, user.id))
      .limit(1);

    return row?.customInstructions ?? null;
  });
}

/**
 * Lưu lời dặn riêng. Tạo hàng nếu chưa có, ghi đè nếu đã có.
 *
 * `normalizeCustomInstructions` chạy Ở ĐÂY chứ không chỉ ở client: đây là server
 * action, tức một HTTP endpoint bình thường, nên trần độ dài của ô nhập chỉ là
 * lời hứa của một caller tử tế. Cùng lý do mà `setMessageFeedback` kiểm lại
 * `value` và `renameChatSession` cắt lại `title`.
 *
 * Xoá trắng ô nhập là một lần UPDATE về NULL, không phải xoá hàng — hàng còn
 * lại chẳng tốn gì, mà xoá thì phải nghĩ thêm về việc tạo lại.
 */
export async function saveCustomInstructions(raw: string | null) {
  return loggedAction("chat/lưu lời dặn", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    const customInstructions = normalizeCustomInstructions(raw);

    await db
      .insert(userSettings)
      .values({ userId: user.id, customInstructions })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { customInstructions, updatedAt: new Date() },
      });

    return { success: true, customInstructions };
  });
}
