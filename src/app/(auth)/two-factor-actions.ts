"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { authAttemptBlockedMessage, consumeAuthAttempt } from "@/lib/auth-attempt-gate";
import { authErrorMessage } from "@/lib/auth-errors";
import { clientIp } from "@/lib/client-ip";
import { loggedAction } from "@/lib/logged-action";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser, verifiedFactor } from "@/lib/two-factor";

type Result = { error: string } | { success: true };
type Supabase = Awaited<ReturnType<typeof createClient>>;

const EXPIRED = "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.";

/** Kiểm một mã 6 số. Đúng thì phiên hiện tại thành phiên đủ hai lớp. */
async function checkCode(supabase: Supabase, email: string | undefined, factorId: string, code: string): Promise<Result> {
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return { error: "Mã gồm đúng 6 chữ số." };

  // Mã chỉ có một triệu khả năng, nên phải có trần như đoán mật khẩu.
  const attempt = await consumeAuthAttempt({ ip: clientIp(await headers()), email: email ?? null });
  if (!attempt.allowed) return { error: authAttemptBlockedMessage(attempt.retryAfterMinutes) };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: digits });
  return error ? { error: authErrorMessage(error) } : { success: true };
}

/** Bước 1 khi bật: tạo mã bí mật. Chưa có tác dụng gì cho tới khi nhập đúng một mã. */
export async function startTwoFactor(): Promise<
  { error: string } | { factorId: string; qrCode: string; secret: string }
> {
  return loggedAction("auth/bật 2 lớp", async () => {
    const supabase = await createClient();
    const user = await getSignedInUser(supabase);
    if (!user) return { error: EXPIRED };
    if (verifiedFactor(user)) return { error: "Xác thực 2 lớp đang bật rồi." };

    // Lần trước mở ra rồi bỏ dở thì còn lại một bản nháp, và Supabase không cho trùng tên.
    for (const draft of user.factors ?? []) await supabase.auth.mfa.unenroll({ factorId: draft.id });

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      issuer: "NovaChat",
      friendlyName: "NovaChat",
    });
    if (error) return { error: authErrorMessage(error) };
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  });
}

/** Bước 2 khi bật. Supabase tự đăng xuất các máy khác: phiên của chúng mới qua một lớp. */
export async function confirmTwoFactor(factorId: string, code: string): Promise<Result> {
  return loggedAction("auth/bật 2 lớp", async () => {
    const supabase = await createClient();
    const user = await getSignedInUser(supabase);
    if (!user) return { error: EXPIRED };
    const result = await checkCode(supabase, user.email, factorId, code);
    if ("success" in result) revalidatePath("/chat/account");
    return result;
  });
}

/** Tắt cũng phải nhập mã: người ngồi vào máy đang mở sẵn không được gỡ lớp này. */
export async function disableTwoFactor(code: string): Promise<Result> {
  return loggedAction("auth/tắt 2 lớp", async () => {
    const supabase = await createClient();
    const user = await getSignedInUser(supabase);
    if (!user) return { error: EXPIRED };
    const factor = verifiedFactor(user);
    if (!factor) return { success: true };

    const result = await checkCode(supabase, user.email, factor.id, code);
    if ("error" in result) return result;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) return { error: authErrorMessage(error) };
    revalidatePath("/chat/account");
    return { success: true };
  });
}

/** Lớp thứ hai lúc đăng nhập. Người gọi mới qua một lớp, nên KHÔNG dùng `getSignedInUser`. */
export async function verifyLoginCode(code: string): Promise<Result> {
  return loggedAction("auth/nhập mã 2 lớp", async () => {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: EXPIRED };
    const factor = verifiedFactor(user);
    if (!factor) return { success: true };
    const result = await checkCode(supabase, user.email, factor.id, code);
    if ("success" in result) revalidatePath("/", "layout");
    return result;
  });
}
