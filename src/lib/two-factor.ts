import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Xác thực 2 lớp: mật khẩu (hoặc Google) rồi mới tới mã 6 số trên điện thoại.
 *
 * Supabase cho đăng nhập NGAY sau lớp đầu, và chỉ ghi vào token là phiên này mới qua
 * một lớp (`aal1`) hay đủ hai (`aal2`). Chặn phiên một lớp là việc của app: mọi chỗ
 * hỏi "ai đang đăng nhập" phải đi qua `getSignedInUser`, đừng gọi thẳng `getUser()`.
 * Đường đi thẳng tới database và Storage thì do policy chặn (migration 0028).
 */

type Auth = { auth: Pick<SupabaseClient["auth"], "getUser" | "getSession"> };

/** Mã trên điện thoại đã bật xong. Mã đang quét dở thì chưa tính. */
export function verifiedFactor(user: User) {
  return user.factors?.find((factor) => factor.status === "verified") ?? null;
}

/**
 * `user` phải lấy từ `getUser()`, tức là hỏi máy chủ Supabase. KHÔNG dùng
 * `mfa.getAuthenticatorAssuranceLevel()`: hàm đó đọc danh sách thiết bị từ cookie, mà
 * cookie thì người gửi sửa được, xoá danh sách đi là qua.
 */
export async function missingSecondFactor(supabase: Auth, user: User): Promise<boolean> {
  if (!verifiedFactor(user)) return false;
  // Chính token mà `getUser()` vừa nhờ Supabase kiểm, nên đọc thẳng được.
  const { data } = await supabase.auth.getSession();
  return assuranceLevel(data.session?.access_token) !== "aal2";
}

function assuranceLevel(token: string | undefined): unknown {
  try {
    return JSON.parse(Buffer.from(token!.split(".")[1], "base64url").toString("utf8")).aal;
  } catch {
    return null;
  }
}

/** Người đã đăng nhập ĐỦ các lớp, hoặc `null`. */
export async function getSignedInUser(supabase: Auth): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return (await missingSecondFactor(supabase, data.user)) ? null : data.user;
}
