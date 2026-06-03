import { redirect } from "next/navigation";

// Chuyển hướng người dùng về trang Đăng nhập/Đăng ký hợp nhất (/login)
export default function SignupPage() {
  redirect("/login");
}
