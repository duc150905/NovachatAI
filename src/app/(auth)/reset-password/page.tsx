"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { updatePassword } from "../actions";
import { Sparkles, Loader2, ArrowRight, KeyRound } from "lucide-react";

/**
 * Trang đặt mật khẩu mới, mở từ link trong email khôi phục.
 *
 * Link đó tự tạo một phiên đăng nhập tạm cho người dùng — đó là lý do
 * `updatePassword` chạy được mà không cần nhập mật khẩu cũ. Server action vẫn
 * kiểm tra lại phiên này, nên vào thẳng địa chỉ /reset-password mà không có link
 * hợp lệ sẽ bị từ chối.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    startTransition(async () => {
      const res = await updatePassword(password);
      if (res?.error) {
        setError(res.error);
        return;
      }
      setDone(true);

      // Báo cho tab đăng nhập ban đầu biết, để nó đừng nằm lại ở màn hình
      // "kiểm tra hộp thư" đã cũ. Trình duyệt không cho tự đóng tab hay chuyển
      // tiêu điểm sang tab khác, nên cách khả thi là để tab kia tự vào chat —
      // dù người dùng nhìn tab nào cũng thấy đúng trạng thái.
      const channel = new BroadcastChannel("auth_verification");
      channel.postMessage({ type: "PASSWORD_RESET_DONE" });
      channel.close();

      // Đổi mật khẩu xong là đã đăng nhập sẵn, vào thẳng phòng chat.
      setTimeout(() => router.push("/chat"), 1200);
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100 font-sans relative overflow-hidden">
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-[440px] bg-white/5 border border-white/10 backdrop-blur-xl rounded-[24px] p-8 shadow-2xl relative z-10">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="h-12 w-12 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-xl flex items-center justify-center shadow-lg shadow-purple-500/20 mb-4">
            {done ? (
              <Sparkles className="h-6 w-6 text-white" />
            ) : (
              <KeyRound className="h-6 w-6 text-white" />
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            {done ? "Đã đổi mật khẩu" : "Đặt mật khẩu mới"}
          </h1>
          <p className="text-sm text-slate-400 mt-2 max-w-[300px] leading-relaxed">
            {done
              ? "Đang đưa bạn vào phòng chat..."
              : "Nhập mật khẩu mới cho tài khoản của bạn."}
          </p>
        </div>

        {!done && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mật khẩu mới"
              autoFocus
              required
              minLength={6}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none focus:border-purple-500/60 transition-colors"
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              required
              minLength={6}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-sm text-white placeholder-slate-500 outline-none focus:border-purple-500/60 transition-colors"
            />

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3.5 text-xs text-red-400 font-medium text-center leading-relaxed">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isPending}
              className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-bold rounded-full py-4 text-sm cursor-pointer transition-all duration-200 shadow-lg shadow-purple-600/20 active:scale-[0.98] flex items-center justify-center gap-2 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500"
            >
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang lưu...
                </>
              ) : (
                <>
                  Đổi mật khẩu
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>

            <div className="text-center pt-1">
              <Link
                href="/login"
                className="text-xs text-slate-400 hover:text-slate-300 underline underline-offset-4"
              >
                Quay lại đăng nhập
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
