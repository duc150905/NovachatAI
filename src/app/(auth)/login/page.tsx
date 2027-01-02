"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { login, signup, signInWithOAuthAction, requestPasswordReset } from "../actions";
import Captcha, { type CaptchaHandle } from "@/components/auth/captcha";
import AuthStatusCard from "@/components/auth/auth-status-card";
import AuthBackdrop, { AUTH_CARD } from "@/components/auth/auth-backdrop";
import CornerMarks from "@/components/ui/corner-marks";
import CheckInboxScreen from "@/components/auth/check-inbox-screen";
import EmailStep from "@/components/auth/email-step";
import PasswordStep from "@/components/auth/password-step";
import { useSearchParam } from "@/hooks/use-search-param";
import { useVerificationChannel } from "@/hooks/use-verification-channel";
import { loginLinkErrorMessage } from "@/lib/auth-errors";
import { X } from "lucide-react";
import { reportError } from "@/lib/report-error";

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
  const captchaRef = useRef<CaptchaHandle>(null);
  // Bị đưa về đây vì một link hỏng: nói lý do ở bước đầu, tới khi có lỗi mới hơn.
  const linkError = loginLinkErrorMessage(useSearchParam("error"));

  // TAB A: show "Đăng ký thành công!" modal after email verified in another tab
  const [showRegisteredModal, setShowRegisteredModal] = useState(false);

  // Toàn bộ chuyện hai tab nói với nhau nằm trong hook này — nó không vẽ gì,
  // chỉ điều hướng, và chạm vào trang này đúng một điểm là dòng dưới đây.
  const { isVerifyingLink } = useVerificationChannel(() => setShowRegisteredModal(true));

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

    if (isRegistering && password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }
    const captcha = captchaRef.current?.check();
    if (captcha?.problem) {
      setError(captcha.problem);
      return;
    }

    const formData = new FormData();
    formData.append("email", email);
    formData.append("password", password);
    if (captcha?.token) formData.append("captchaToken", captcha.token);

    startTransition(async () => {
      if (isRegistering) {
        formData.append("confirmPassword", confirmPassword);

        const res = await signup(formData);
        captchaRef.current?.reset();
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
        captchaRef.current?.reset();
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
    const captcha = captchaRef.current?.check();
    if (captcha?.problem) {
      setError(captcha.problem);
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await requestPasswordReset(email, window.location.origin, captcha?.token);
      captchaRef.current?.reset();
      // Server chỉ báo lỗi khi thử quá nhiều lần hoặc không qua CAPTCHA. Còn lại luôn
      // coi như thành công — xem ghi chú chống dò email trong actions.ts.
      if (res.error) {
        setError(res.error);
        return;
      }
      setSentResetTo(email);
    });
  };

  // Xử lý đăng nhập OAuth
  const handleOAuthLogin = async (provider: "google") => {
    try {
      await signInWithOAuthAction(provider, window.location.origin);
    } catch (err) {
      // Lúc này người dùng gần như chắc chắn CHƯA đăng nhập, nên server action
      // sẽ bỏ qua bản báo cáo (xem src/app/actions.ts) và chỉ còn console.error.
      // Vẫn gọi qua đây để chỉ có một đường ghi lỗi phía client, và để chỗ này
      // tự hoạt động nếu sau này có trần theo IP cho người ẩn danh.
      reportError("đăng nhập/OAuth", err, `provider=${provider}`);
    }
  };

  // Vừa gửi link đặt lại mật khẩu → thay hẳn form bằng màn hình hướng dẫn.
  if (sentResetTo) {
    return (
      <AuthBackdrop>
        <CheckInboxScreen
          email={sentResetTo}
          onBack={() => {
            setSentResetTo(null);
            setPassword("");
          }}
        />
      </AuthBackdrop>
    );
  }

  // TAB B: Đang xử lý xác nhận email → loading screen
  if (isVerifyingLink) {
    return (
      <AuthBackdrop>
        <div className="relative z-10 w-full flex justify-center">
          <AuthStatusCard
            tone="dark"
            title="Đăng ký thành công!"
            description="Đang chuyển hướng bạn đến phòng chat..."
          />
        </div>
      </AuthBackdrop>
    );
  }

  return (
    <AuthBackdrop>
      {/* Thẻ đăng nhập: khung kẻ mảnh có dấu + ở góc, như trang giới thiệu */}
      <div className={AUTH_CARD}>
        <CornerMarks />

        {/* Nút đóng (X) góc trên bên phải */}
        <Link href="/" aria-label="Về trang chủ" className="absolute right-5 top-5 text-neutral-500 transition duration-200 hover:text-white">
          <X className="h-5 w-5" />
        </Link>

        {/* Hai bước CÙNG nằm trong DOM và trượt qua nhau bằng grid-template-rows.
            Hai lớp bọc này ở lại đây chứ không đi theo từng bước: hiệu ứng là
            chuyện GIỮA hai bước, đọc được cả hai vế cạnh nhau thì mới sửa đúng. */}
        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${step === "email"
          ? "grid-rows-[1fr] opacity-100"
          : "grid-rows-[0fr] opacity-0 pointer-events-none"
          }`}>
          <div className="overflow-hidden">
            <EmailStep
              email={email}
              onEmailChange={setEmail}
              onSubmit={handleEmailSubmit}
              error={error ?? linkError}
              onGoogleLogin={() => handleOAuthLogin("google")}
            />
          </div>
        </div>

        <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${step === "password"
          ? "grid-rows-[1fr] opacity-100"
          : "grid-rows-[0fr] opacity-0 pointer-events-none"
          }`}>
          <div className="overflow-hidden">
            <PasswordStep
              email={email}
              password={password}
              confirmPassword={confirmPassword}
              isRegistering={isRegistering}
              error={error}
              successMessage={successMessage}
              isPending={isPendingAction}
              awaitingEmailVerification={awaitingEmailVerification}
              // Bước này luôn có trong DOM, nên phải đợi tới lượt nó mới tải CAPTCHA.
              captcha={step === "password" && <Captcha ref={captchaRef} theme="dark" />}
              onPasswordChange={setPassword}
              onConfirmPasswordChange={setConfirmPassword}
              onSubmit={handlePasswordSubmit}
              onBack={() => {
                setStep("email");
                setError(null);
              }}
              onForgotPassword={handleForgotPassword}
              onToggleMode={() => {
                setIsRegistering(!isRegistering);
                setError(null);
                // Phải xóa cả hai: nút gửi bị khóa theo awaitingEmailVerification,
                // không xóa thì chuyển sang Đăng nhập sẽ không bấm được nữa.
                setSuccessMessage(null);
                setAwaitingEmailVerification(false);
                setPassword("");
                setConfirmPassword("");
              }}
            />
          </div>
        </div>
      </div>

      {/* Modal "Đăng ký thành công!" — hiện ở TAB A sau khi email được xác nhận ở TAB B */}
      {showRegisteredModal && (
        <div className="absolute inset-0 bg-[#050505]/85 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-fade-in">
          <AuthStatusCard
            tone="dark"
            title="Đăng ký thành công!"
            description="Email đã xác nhận. Đang chuyển hướng bạn đến phòng chat..."
          />
        </div>
      )}
    </AuthBackdrop>
  );
}
