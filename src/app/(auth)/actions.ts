"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

// Đăng nhập bằng Email/Password
export async function login(prevState: any, formData: FormData) {
  const supabase = await createClient();

  const email = formData.get("email") as string;
  const password = formData.get("password") as string;

  if (!email || !password) {
    return { error: "Vui lòng nhập đầy đủ email và mật khẩu." };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/", "layout");
  
  // Không gọi redirect("/chat") ở đây nữa để phía Client có thể hiển thị Modal thành công trước khi chuyển trang
  return { success: true };
}

// Đăng ký bằng Email/Password
export async function signup(prevState: any, formData: FormData) {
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

  const origin = (await headers()).get("origin") || "http://localhost:3000";

  const { error, data } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // Chuyển hướng người dùng về trang callback của ứng dụng Next.js để xử lý session
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath("/", "layout");

  // Nếu Supabase cấu hình tự động đăng nhập sau khi đăng ký (không cần xác nhận email)
  if (data.session) {
    return { success: true };
  }

  // Nếu cần xác nhận email
  return { 
    success: true, 
    needsVerification: true,
    message: "Đăng ký thành công! Vui lòng kiểm tra hộp thư email của bạn để xác nhận tài khoản." 
  };
}

// Đăng nhập bằng mạng xã hội (Google, GitHub, Apple)
export async function signInWithOAuthAction(provider: "google" | "github" | "apple", origin: string) {
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      // Điểm trả về sau khi đăng nhập thành công ở cổng OAuth
      redirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  if (data.url) {
    // Chuyển hướng trình duyệt đến trang đăng nhập của Provider (Google, GitHub, Apple)
    redirect(data.url);
  }
}

// Đăng xuất
export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
