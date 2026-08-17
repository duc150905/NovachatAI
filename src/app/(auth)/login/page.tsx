"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParam } from "@/hooks/use-search-param";
import { login, signup, signInWithOAuthAction, requestPasswordReset } from "../actions";
import AuthStatusCard from "@/components/auth/auth-status-card";
import { Sparkles, ArrowRight, Loader2, CheckCircle2, X, ArrowLeft, MailCheck } from "lucide-react";

export default function LoginPage() {
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  // Khoá nút gửi trong lúc chờ xác nhận email sau khi ĐĂNG KÝ — bấm lại sẽ gọi
  // signup lần nữa với cùng email và nhận lỗi ngay dưới thông báo thành công.
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState(false);
  // Khác null nghĩa là vừa gửi link đặt lại mật khẩu tới địa chỉ này.
  const [sentResetTo, setSentResetTo] = useState<string | null>(null);
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPendingAction, startTransition] = useTransition();

  // TAB A: show "Đăng ký thành công!" modal after email verified in another tab
  const [showRegisteredModal, setShowRegisteredModal] = useState(false);

  // Trạng thái "đang xác thực link" suy thẳng ra từ query param, KHÔNG phải state:
  // nó chỉ phụ thuộc vào URL và không bao giờ đổi trong suốt đời component. Trước
  // đây nó là useState được set trong thân effect, mà setState đồng bộ trong effect
  // bắt React render lại lần hai ngay sau lần đầu — người dùng thấy form đăng nhập
  // nhoáng lên trước khi màn hình chờ thay thế.
  //
  // `verifiedType` cũ cũng bị bỏ: nó chỉ từng được gán đúng một giá trị "signup",
  // và chỉ được đọc bên trong nhánh mà điều kiện đó đã đúng — nên nhánh tiêu đề
  // "Đăng nhập thành công!" không bao giờ chạy tới được.
  const verified = useSearchParam("verified");
  const isVerifyingLink = verified === "signup";

  // Lắng nghe hoặc phát sự kiện xác thực email từ tab mới qua BroadcastChannel
  useEffect(() => {
    const isVerifiedTab = verified === "signup" || verified === "login" || verified === "true";
    const channel = new BroadcastChannel("auth_verification");

    if (isVerifiedTab) {
      if (verified === "login" || verified === "true") {
        channel.close();
        window.location.href = "/chat";
        return;
      }

      // TAB B (Tab mới xác thực): Báo cho TAB A biết rồi tự redirect sang chat
      channel.postMessage({ type: "EMAIL_VERIFIED", verifiedType: "signup" });

      const timer = setTimeout(() => {
        channel.close();
        window.location.href = "/chat";
      }, 1500);

      return () => {
        clearTimeout(timer);
        channel.close();
      };
    } else {
      // TAB A (Tab gốc): Lắng nghe sự kiện xác thực
      channel.onmessage = (event) => {
        if (event.data?.type === "EMAIL_VERIFIED") {
          // Hiện modal đăng ký thành công, rồi redirect sau 2s
          setShowRegisteredModal(true);
          setTimeout(() => {
            channel.close();
            window.location.href = "/chat";
          }, 2000);
        }

        // Người dùng vừa đổi xong mật khẩu ở tab mở từ link trong email. Tab này
        // đang đứng ở màn hình "kiểm tra hộp thư" — nội dung đã cũ, và phiên đăng
        // nhập cũng đã được tạo, nên cứ vào thẳng chat.
        if (event.data?.type === "PASSWORD_RESET_DONE") {
          channel.close();
          window.location.href = "/chat";
        }
      };

      return () => {
        channel.close();
      };
    }
  }, [verified]);

  // Xử lý khi nhấn nút Tiếp tục ở bước nhập Email
  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setError("Email không đúng định dạng.");
      return;
    }

    setError(null);
    setStep("password");
  };

  // Xử lý gửi Form đăng nhập hoặc đăng ký lên Server Actions
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password) {
      setError("Vui lòng nhập mật khẩu.");
      return;
    }

    const formData = new FormData();
    formData.append("email", email);
    formData.append("password", password);

    startTransition(async () => {
      if (isRegistering) {
        if (password !== confirmPassword) {
          setError("Mật khẩu xác nhận không khớp.");
          return;
        }
        formData.append("confirmPassword", confirmPassword);

        const res = await signup(formData);
        if (res?.error) {
          setError(res.error);
          setSuccessMessage(null);
        } else if (res?.success) {
          if (res.needsVerification) {
            // Cần xác nhận email — hiện thông báo inline, chờ người dùng check mail
            setError(null);
            setSuccessMessage(res.message);
            setAwaitingEmailVerification(true);
          } else {
            // Đăng ký thành công không cần verify → redirect thẳng
            window.location.href = "/chat";
          }
        }
      } else {
        const res = await login(formData);
        if (res?.error) {
          setError(res.error);
        } else if (res?.success) {
          // Đăng nhập thành công → redirect thẳng, không cần modal
          window.location.href = "/chat";
        }
      }
    });
  };

  // Gửi email đặt lại mật khẩu. Email đã nhập ở bước trước nên không hỏi lại.
  const handleForgotPassword = () => {
    setError(null);
    startTransition(async () => {
      await requestPasswordReset(email, window.location.origin);
      // Luôn coi như thành công — xem ghi chú chống dò email trong actions.ts.
      // Chuyển hẳn sang màn hình "kiểm tra hộp thư" thay vì chỉ hiện thêm một
      // dòng chữ: để nguyên form thì nút "Đăng nhập" vẫn là thứ to và sáng nhất,
      // trong khi việc cần làm lại là mở email.
      setSentResetTo(email);
    });
  };

  // Xử lý đăng nhập OAuth
  const handleOAuthLogin = async (provider: "google") => {
    try {
      await signInWithOAuthAction(provider, window.location.origin);
    } catch (err) {
      console.error(`Lỗi đăng ký/đăng nhập qua ${provider}:`, err);
    }
  };

  // Vừa gửi link đặt lại mật khẩu → thay hẳn form bằng màn hình hướng dẫn.
  if (sentResetTo) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100 font-sans relative overflow-hidden">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

        <div className="w-full max-w-[440px] bg-white/5 border border-white/10 backdrop-blur-xl rounded-[24px] p-10 shadow-2xl relative z-10 text-center">
          <div className="h-14 w-14 rounded-full bg-purple-500/10 border border-purple-500/25 flex items-center justify-center mx-auto mb-5">
            <MailCheck className="h-7 w-7 text-purple-400" />
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            Kiểm tra hộp thư
          </h1>
          <p className="text-sm text-slate-400 mt-2.5 leading-relaxed">
            Nếu <span className="text-slate-200">{sentResetTo}</span> đã đăng ký, chúng tôi vừa
            gửi link đặt lại mật khẩu. Mở link đó để chọn mật khẩu mới.
          </p>
          <p className="text-xs text-slate-500 mt-4 leading-relaxed">
            Không thấy thư? Kiểm tra mục spam, hoặc thử gửi lại sau vài phút.
          </p>

          <button
            type="button"
            onClick={() => {
              setSentResetTo(null);
              setPassword("");
            }}
            className="mt-7 text-xs text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 cursor-pointer"
          >
            Quay lại đăng nhập
          </button>
        </div>
      </div>
    );
  }

  // TAB B: Đang xử lý xác nhận email → loading screen
  if (isVerifyingLink) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100 font-sans relative overflow-hidden">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />
        <div className="relative z-10 w-full flex justify-center">
          <AuthStatusCard
            tone="dark"
            title="Đăng ký thành công!"
            description="Đang chuyển hướng bạn đến phòng chat..."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] p-4 text-slate-100 font-sans relative overflow-hidden">
      {/* Đốm sáng màu tím/xanh nhạt làm mờ phía sau */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-purple-600/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-600/10 rounded-full blur-[120px] pointer-events-none" />

      {/* Card đăng nhập Glassmorphism */}
      <div className="w-full max-w-[440px] bg-white/5 border border-white/10 backdrop-blur-xl rounded-[24px] p-10 shadow-2xl relative z-10">

        {/* Nút đóng (X) góc trên bên phải */}
        <Link href="/" className="absolute top-6 right-6 text-slate-400 hover:text-white transition duration-200">
          <X className="h-5 w-5" />
        </Link>

        {/* Khung giao diện bước nhập Email */}
        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${step === "email"
          ? "grid-rows-[1fr] opacity-100"
          : "grid-rows-[0fr] opacity-0 pointer-events-none"
          }`}>
          <div className="overflow-hidden">
            <div className="space-y-6">
              {/* Header */}
              <div className="flex flex-col items-center text-center">
                <div className="h-12 w-12 bg-gradient-to-tr from-purple-500 to-blue-500 rounded-xl flex items-center justify-center shadow-lg shadow-purple-500/20 mb-4 animate-pulse">
                  <Sparkles className="h-6 w-6 text-white" />
                </div>
                <h1 className="text-3xl font-extrabold tracking-tight text-white">
                  <span className="bg-gradient-to-r from-purple-400 to-blue-400 bg-clip-text text-transparent">NovaChat AI</span>
                </h1>
                <p className="text-sm text-slate-400 mt-2 max-w-[280px] leading-relaxed">
                  Đăng nhập để bắt đầu trò chuyện với AI
                </p>
              </div>

              {/* Đăng nhập bằng Google */}
              <div>
                <button
                  type="button"
                  onClick={() => handleOAuthLogin("google")}
                  className="w-full flex items-center justify-center gap-3 bg-slate-950/50 hover:bg-slate-900/50 text-white border border-white/10 rounded-full py-3.5 text-sm font-semibold cursor-pointer active:scale-[0.98] transition duration-200"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                  Continue with Google
                </button>
              </div>

              {/* Phân cách OR */}
              <div className="relative flex py-2 items-center justify-center">
                <div className="w-[120px] border-t border-white/10"></div>
                <span className="mx-4 text-xs font-semibold text-slate-500 uppercase tracking-widest bg-transparent">
                  OR
                </span>
                <div className="w-[120px] border-t border-white/10"></div>
              </div>

              {/* Form Email */}
              <form onSubmit={handleEmailSubmit} className="space-y-4">
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />

                {error && (
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-xs text-red-400 text-center">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-bold rounded-full py-4 text-sm cursor-pointer transition-all duration-200 shadow-lg shadow-purple-600/20 hover:shadow-purple-600/35 active:scale-[0.98] flex items-center justify-center gap-2"
                >
                  Tiếp tục
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Khung giao diện bước nhập Mật khẩu */}
        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${step === "password"
          ? "grid-rows-[1fr] opacity-100"
          : "grid-rows-[0fr] opacity-0 pointer-events-none"
          }`}>
          <div className="overflow-hidden">
            <div className="space-y-6 pt-1">
              {/* Nút quay lại */}
              <button
                onClick={() => {
                  setStep("email");
                  setError(null);
                }}
                className="flex items-center gap-2 text-xs font-semibold text-slate-400 hover:text-white transition duration-200 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" /> Quay lại
              </button>

              {/* Header */}
              <div className="space-y-1">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  {isRegistering ? "Tạo tài khoản mới" : "Nhập mật khẩu"}
                </h2>
                <p className="text-sm text-slate-400">{email}</p>
              </div>

              {/* Form Password */}
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                {/* Ô email ẩn, chỉ để trình duyệt nhìn thấy cặp email + mật khẩu
                    nằm trong CÙNG một form. Thiếu nó, trình quản lý mật khẩu của
                    Chrome không biết mật khẩu này thuộc tài khoản nào và sẽ gợi ý
                    lưu vào một email đã lưu từ trước. Email vẫn hiện dạng chữ ngay
                    phía trên nên ẩn ô này không làm mất thông tin gì.
                    Ẩn bằng cách thu nhỏ còn 1px + opacity 0 (KHÔNG dùng display:
                    none): bộ phân tích form-mật-khẩu của Chromium từng bỏ qua
                    hẳn các trường không render, nên phải để nó vẫn "hiện diện"
                    trong layout dù mắt thường không thấy được. */}
                <input
                  type="email"
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="username"
                  name="username"
                  value={email}
                  style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
                />

                <input
                  type="password"
                  required
                  autoComplete={isRegistering ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mật khẩu"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />

                {/* Chỉ hiện khi đăng nhập — lúc đăng ký thì chưa có mật khẩu nào để quên. */}
                {!isRegistering && (
                  <div className="text-right -mt-1">
                    <button
                      type="button"
                      onClick={handleForgotPassword}
                      disabled={isPendingAction || awaitingEmailVerification}
                      className="text-xs text-slate-400 hover:text-purple-300 underline underline-offset-4 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                )}

                <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${isRegistering
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0 pointer-events-none"
                  }`}>
                  <div className="overflow-hidden">
                    <div>
                      {/* Không chỉ thu gọn bằng grid-rows/opacity — khi đăng nhập, ô này
                          collapse nhưng vẫn còn trong DOM, nên form vẫn có cả
                          current-password lẫn new-password. Đó đúng là chữ ký mà
                          Chromium dùng để nhận diện form ĐỔI mật khẩu, khiến trình
                          duyệt hỏi "Cập nhật mật khẩu?" thay vì "Lưu mật khẩu?" lúc
                          đăng nhập bình thường. `disabled` khi không đăng ký khiến
                          cả submit lẫn bộ phân tích của Chromium bỏ qua hẳn trường
                          này; `required`/`pointer-events-none` vẫn giữ nguyên nên
                          không đổi gì khác. */}
                      <input
                        type="password"
                        required={isRegistering}
                        disabled={!isRegistering}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Xác nhận mật khẩu"
                        className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                      />
                    </div>
                  </div>
                </div>

                {error && (
                  <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-xs text-red-400 text-center">
                    {error}
                  </div>
                )}
                {successMessage && (
                  <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-3.5 text-xs text-emerald-400 font-medium text-center leading-relaxed animate-fade-in">
                    {successMessage}
                  </div>
                )}

                <button
                  type="submit"
                  // Khóa luôn sau khi đăng ký thành công (đang chờ xác nhận email).
                  // `isPendingAction` chỉ đúng trong lúc request đang chạy; xong là
                  // nút sáng lại, bấm tiếp sẽ gọi signup() lần nữa với cùng email và
                  // nhận lỗi từ Supabase — vừa báo thành công xong lại báo đỏ.
                  disabled={isPendingAction || awaitingEmailVerification}
                  className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-bold rounded-full py-4 text-sm cursor-pointer transition-all duration-200 shadow-lg shadow-purple-600/20 hover:shadow-purple-600/35 active:scale-[0.98] flex items-center justify-center gap-2 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500"
                >
                  {isPendingAction ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Đang xử lý...
                    </>
                  ) : awaitingEmailVerification ? (
                    // Nút đã khóa — nói rõ đang chờ gì, thay vì để chữ "Đăng ký"
                    // mờ đi trông như hỏng.
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Đang chờ xác nhận email
                    </>
                  ) : (
                    <>
                      {isRegistering ? "Đăng ký" : "Đăng nhập"}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>

              {/* Nút chuyển đổi giữa Đăng nhập / Đăng ký */}
              <div className="text-center pt-2">
                <button
                  onClick={() => {
                    setIsRegistering(!isRegistering);
                    setError(null);
                    // Phải xóa cả hai: nút gửi bị khóa theo awaitingEmailVerification,
                    // không xóa thì chuyển sang Đăng nhập sẽ không bấm được nữa.
                    setSuccessMessage(null);
                    setAwaitingEmailVerification(false);
                    setPassword("");
                    setConfirmPassword("");
                  }}
                  className="text-xs text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 cursor-pointer"
                >
                  {isRegistering
                    ? "Đã có tài khoản? Đăng nhập ngay"
                    : "Chưa có tài khoản? Đăng ký ngay"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal "Đăng ký thành công!" — hiện ở TAB A sau khi email được xác nhận ở TAB B */}
      {showRegisteredModal && (
        <div className="absolute inset-0 bg-[#0d0d15]/85 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in">
          <AuthStatusCard
            tone="dark"
            title="Đăng ký thành công!"
            description="Email đã xác nhận. Đang chuyển hướng bạn đến phòng chat..."
          />
        </div>
      )}
    </div>
  );
}

