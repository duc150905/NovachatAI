"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { updatePassword } from "../actions";
import AuthBackdrop, { AUTH_CARD, AUTH_INPUT, AUTH_PRIMARY_BUTTON } from "@/components/auth/auth-backdrop";
import CornerMarks from "@/components/ui/corner-marks";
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
    <AuthBackdrop>
      <div className={AUTH_CARD}>
        <CornerMarks />
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.04]">
            {done ? (
              <Sparkles className="h-5 w-5 text-white" strokeWidth={1.5} />
            ) : (
              <KeyRound className="h-5 w-5 text-white" strokeWidth={1.5} />
            )}
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-white">
            {done ? "Đã đổi mật khẩu" : "Đặt mật khẩu mới"}
          </h1>
          <p className="text-sm text-neutral-400 mt-2 max-w-[300px] leading-relaxed">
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
              className={AUTH_INPUT}
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới"
              required
              minLength={6}
              className={AUTH_INPUT}
            />

            {error && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3.5 text-xs text-red-400 font-medium text-center leading-relaxed">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isPending}
              className={AUTH_PRIMARY_BUTTON}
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
                className="text-xs text-neutral-400 underline decoration-white/20 underline-offset-4 transition-colors hover:text-white"
              >
                Quay lại đăng nhập
              </Link>
            </div>
          </form>
        )}
      </div>
    </AuthBackdrop>
  );
}
