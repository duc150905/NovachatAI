"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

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
  redirect("/chat");
}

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

  const { error, data } = await supabase.auth.signUp({
    email,
    password,
    options: {
      // Chuyển hướng người dùng về trang chat sau khi xác nhận email (nếu bật email confirmation)
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/callback`,
    },
  });

  if (error) {
    return { error: error.message };
  }

  // Nếu Supabase tự động đăng nhập khi đăng ký thành công (không bật email confirmation)
  if (data.session) {
    revalidatePath("/", "layout");
    redirect("/chat");
  }

  return { success: "Đăng ký thành công! Vui lòng kiểm tra email của bạn để xác nhận tài khoản (nếu Supabase của bạn yêu cầu)." };
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
