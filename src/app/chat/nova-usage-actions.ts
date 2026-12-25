"use server";

import { loggedAction } from "@/lib/logged-action";
import { novaUsage, remainingPercent } from "@/lib/nova-quota";
import { nextQuotaReset } from "@/lib/quota-day";
import { getRequiredUser } from "@/lib/require-user";

export type NovaUsageView = {
  /** 0 đến 100, chỉ bằng 0 khi thật sự hết. */
  remainingPercent: number;
  /** Lúc hạn mức đầy lại, epoch ms. */
  reopensAt: number;
};

/** Hạn mức Nova còn lại hôm nay của chính người gọi. */
export async function getNovaUsage(): Promise<NovaUsageView> {
  return loggedAction("chat/đọc mức Nova", async (ctx) => {
    const user = await getRequiredUser();
    ctx.userId = user.id;
    const now = new Date();
    return {
      remainingPercent: remainingPercent(await novaUsage(user.id, now)),
      reopensAt: nextQuotaReset(now),
    };
  });
}
