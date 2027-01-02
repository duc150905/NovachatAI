"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { authErrorMessage } from "@/lib/auth-errors";
import { logError } from "@/lib/error-log";
import { loggedAction } from "@/lib/logged-action";
import { authAttemptBlockedMessage, consumeAuthAttempt } from "@/lib/auth-attempt-gate";
import { clientIp } from "@/lib/client-ip";
import { getSignedInUser, verifiedFactor } from "@/lib/two-factor";

/**
 * Ghi một lượt thử trước khi gọi Supabase; hết lượt thì trả câu báo lỗi.
 *
 * Phải đứng TRƯỚC lời gọi Supabase: lượt nào đã tới Supabase là đã ăn vào rổ
 * chung của cả app bên đó. Xem `@/lib/auth-attempt-gate`.
 */
async function attemptBlocked(email: string | null): Promise<string | null> {
  const decision = await consumeAuthAttempt({ ip: clientIp(await headers()), email });
  return decision.allowed ? null : authAttemptBlockedMessage(decision.retryAfterMinutes);
}

/** Mã của ô kiểm tra người thật. App chỉ chuyển đi, Supabase mới là bên kiểm. */
function captchaTokenOf(formData: FormData): string | undefined {
  return (formData.get("captchaToken") as string | null) ?? undefined;
}

// Đăng nhập bằng Email/Password.
// KHÔNG nhận tham số `prevState`: project không dùng `useActionState`, hai chỗ
// gọi đều truyền `null` cứng và thân hàm chưa bao giờ đọc tới nó.
export async function login(formData: FormData) {
  const supabase = await createClient();

  const email = formData.get("email") as string;
  const password = formData.get("password") as string;

  if (!email || !password) {
    return { error: "Vui lòng nhập đầy đủ email và mật khẩu." };
  }

  const blocked = await attemptBlocked(email);
  if (blocked) return { error: blocked };

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
    options: { captchaToken: captchaTokenOf(formData) },
  });

  if (error) {
    return { error: authErrorMessage(error) };
  }

  revalidatePath("/", "layout");
  return { success: true };
}

// Đăng ký bằng Email/Password. Không nhận `prevState` — xem ghi chú ở `login`.
export async function signup(formData: FormData) {
  const supabase = await createClient();

  const email = formData.get("email") as string;
  const password = formData.get("password") as string;
  const confirmPassword = formData.get("confirmPassword") as string;

  if (!email || !password || !confirmPassword) {
    return { error: "Vui lòng nhập đầy đủ thông tin." };
  }

  if (password !== confirmPassword) {
    return { error: "Mật khẩu xác nhận không khớp." };
  }

  // Cùng trần với `changePassword` và `updatePassword` bên dưới. Không có dòng
  // này thì Supabase vẫn từ chối, nhưng từ chối bằng tiếng Anh và chỉ sau một
  // vòng gọi mạng — trong khi hai đường đổi mật khẩu kia đã báo bằng tiếng Việt
  // ngay tại chỗ. Cùng một luật mà ba đường nói ba kiểu là lỗi của app.
  if (password.length < 6) {
    return { error: "Mật khẩu phải có ít nhất 6 ký tự." };
  }

  const blocked = await attemptBlocked(email);
  if (blocked) return { error: blocked };

  const origin = (await headers()).get("origin") || "http://localhost:3000";

  const { error, data } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // Chuyển hướng người dùng về trang callback của ứng dụng Next.js để xử lý session
      emailRedirectTo: `${origin}/auth/callback?type=signup`,
      captchaToken: captchaTokenOf(formData),
    },
  });

  if (error) {
    return { error: authErrorMessage(error) };
  }

  revalidatePath("/", "layout");

  // Nếu Supabase cấu hình tự động đăng nhập sau khi đăng ký (không cần xác nhận email)
  if (data.session) {
    return { success: true };
  }

  // Nếu cần xác nhận email.
  // Nói rõ việc tiếp theo diễn ra ở đâu: trình duyệt KHÔNG cho phép một trang web
  // tự chuyển tiêu điểm sang tab khác, nên tab này không thể tự bật lên khi người
  // dùng bấm link trong mail. Vì vậy phải nói trước để họ không ngồi chờ vô ích.
  return {
    success: true,
    needsVerification: true,
    message:
      "Đã gửi email xác nhận. Hãy mở link trong hộp thư để hoàn tất — bạn có thể đóng tab này.",
  };
}

// Đăng nhập bằng mạng xã hội. Hiện chỉ hỗ trợ Google — thu hẹp kiểu tham số để
// không ai gọi nhầm một nhà cung cấp chưa được cấu hình bên Supabase.
export async function signInWithOAuthAction(provider: "google", origin: string) {
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      // Điểm trả về sau khi đăng nhập thành công ở cổng OAuth.
      //
      // KHÔNG kèm chuỗi truy vấn. `?type=login` từng nằm ở đây nhưng thừa —
      // callback đã mặc định "login" khi không thấy tham số đó (route.ts) — mà
      // Supabase thì so địa chỉ này với danh sách Redirect URLs trong dashboard,
      // và chuỗi truy vấn là thứ hay làm phép so khớp đó trượt. Trượt thì
      // Supabase lặng lẽ trả người dùng về Site URL mặc định thay vì về đây:
      // trên điện thoại, Site URL là `http://localhost:3000` nên màn hình báo
      // "localhost đã từ chối kết nối" dù đăng nhập đã thành công.
      //
      // Luồng đặt lại mật khẩu bên dưới VẪN cần tham số của nó, đừng bỏ theo.
      redirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    return { error: authErrorMessage(error) };
  }

  if (data.url) {
    // Chuyển hướng trình duyệt đến trang đăng nhập của nhà cung cấp
    redirect(data.url);
  }
}

// Gửi email đặt lại mật khẩu
export async function requestPasswordReset(email: string, origin: string, captchaToken?: string) {
  // Báo bị chặn KHÔNG làm lộ email có tồn tại hay không: rổ đếm theo IP và theo
  // chuỗi email người gửi gõ vào, có tài khoản hay không đều như nhau.
  const blocked = await attemptBlocked(email);
  if (blocked) return { error: blocked };

  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    // `type=recovery` để callback biết đưa về trang đặt mật khẩu mới thay vì /chat.
    redirectTo: `${origin}/auth/callback?type=recovery&next=/reset-password`,
    captchaToken,
  });

  // Supabase kiểm CAPTCHA trước khi xem tới email, nên câu này không lộ gì.
  if (error?.code === "captcha_failed") return { error: authErrorMessage(error) };

  // CỐ TÌNH không phân biệt email có tồn tại hay không, kể cả khi Supabase báo
  // lỗi: trả lời khác nhau sẽ biến ô này thành công cụ dò xem ai đã đăng ký tài
  // khoản. Lỗi thật vẫn ghi log phía server để còn debug.
  if (error) {
    await logError("auth/reset-password", error);
  }

  return {
    success: true,
    message: "Nếu email này đã đăng ký, chúng tôi vừa gửi link đặt lại mật khẩu.",
  };
}

/**
 * Đổi mật khẩu từ trang tài khoản, có kiểm mật khẩu HIỆN TẠI.
 *
 * Khác `updatePassword` bên dưới: hàm đó dành cho link khôi phục trong email,
 * nơi người dùng theo định nghĩa là đã quên mật khẩu cũ. Ở trang tài khoản thì
 * họ nhớ, và bắt nhập lại là lớp chặn cho tình huống rất thật: một máy đăng
 * nhập sẵn bị người khác ngồi vào. Supabase mặc định CHO PHÉP đổi mật khẩu chỉ
 * với phiên đăng nhập hợp lệ, nên lớp chặn này phải do app tự dựng.
 *
 * Kiểm bằng cách đăng nhập lại với mật khẩu cũ. Việc đó tạo một phiên mới cho
 * chính người đó — vô hại, và là cách duy nhất xác minh được mật khẩu qua API
 * công khai của Supabase.
 *
 * Người bật xác thực 2 lớp phải nhập thêm `code`: phiên mới đó chỉ qua một lớp, và
 * Supabase không cho phiên như vậy đổi mật khẩu.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
  code?: string,
  captchaToken?: string
) {
  return loggedAction("auth/đổi mật khẩu", async () => {
    if (newPassword.length < 6) {
      return { error: "Mật khẩu mới phải có ít nhất 6 ký tự." };
    }

    const supabase = await createClient();
    const user = await getSignedInUser(supabase);
    if (!user?.email) {
      return { error: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." };
    }

    const factor = verifiedFactor(user);
    const digits = code?.replace(/\s/g, "") ?? "";
    if (factor && !/^\d{6}$/.test(digits)) return { error: "Mã gồm đúng 6 chữ số." };

    // Kẻ ngồi vào một máy đã đăng nhập sẵn không được đoán mật khẩu hiện tại mãi.
    const blocked = await attemptBlocked(user.email);
    if (blocked) return { error: blocked };

    const { data: before } = factor ? await supabase.auth.getSession() : { data: { session: null } };
    const { error: wrongCurrent } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
      options: { captchaToken },
    });

    if (wrongCurrent) {
      return {
        error: wrongCurrent.code === "captcha_failed" ? authErrorMessage(wrongCurrent) : "Mật khẩu hiện tại không đúng.",
      };
    }

    if (factor) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: digits });
      if (error) {
        // Trả lại phiên cũ đã đủ hai lớp, không thì gõ sai một mã là bị đẩy ra màn
        // hình nhập mã.
        if (before.session) await supabase.auth.setSession(before.session);
        return { error: authErrorMessage(error) };
      }
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return { error: authErrorMessage(error) };
    }

    return { success: true, message: "Đã đổi mật khẩu." };
  });
}

// Đặt mật khẩu mới (chỉ chạy được khi đã có phiên đăng nhập từ link khôi phục)
export async function updatePassword(password: string) {
  return loggedAction("auth/đặt mật khẩu mới", async () => {
    if (password.length < 6) {
      return { error: "Mật khẩu phải có ít nhất 6 ký tự." };
    }

    const supabase = await createClient();

    // Phải kiểm tra có phiên đăng nhập: nếu không, bất kỳ ai mở /reset-password
    // cũng gọi được hàm này. Link trong email mới tạo ra phiên đó.
    const user = await getSignedInUser(supabase);
    if (!user) {
      return { error: "Link đặt lại mật khẩu đã hết hạn. Hãy yêu cầu link mới." };
    }

    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      return { error: authErrorMessage(error) };
    }

    revalidatePath("/", "layout");
    return { success: true };
  });
}

// Đăng xuất
export async function logout() {
  return loggedAction("auth/đăng xuất", async () => {
    const supabase = await createClient();
    await supabase.auth.signOut();
    revalidatePath("/", "layout");
    redirect("/login");
  });
}
