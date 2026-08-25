import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";

/**
 * Bước hai của trang đăng nhập: nhập mật khẩu, và nếu đang đăng ký thì nhập
 * thêm ô xác nhận.
 *
 * Danh sách prop dài vì bước này thật sự phụ thuộc vào ngần ấy thứ — nó là một
 * form có bốn trạng thái chồng lên nhau (đăng nhập / đăng ký / đang gửi / đang
 * chờ xác nhận email). Gom chúng vào một object cho "gọn" chỉ giấu mối phụ
 * thuộc đi chứ không bớt được cái nào.
 *
 * Ba chi tiết trong đây tồn tại vì hành vi của trình quản lý mật khẩu Chromium
 * chứ không phải vì thẩm mỹ. Đọc ghi chú tại chỗ trước khi dọn: bỏ đi thì trình
 * duyệt sẽ hỏi sai câu, hoặc lưu mật khẩu vào nhầm tài khoản.
 */
interface PasswordStepProps {
  email: string;
  password: string;
  confirmPassword: string;
  isRegistering: boolean;
  error: string | null;
  successMessage: string | null;
  isPending: boolean;
  /** Vừa đăng ký xong và đang chờ người dùng bấm link trong email. */
  awaitingEmailVerification: boolean;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onBack: () => void;
  onForgotPassword: () => void;
  onToggleMode: () => void;
}

export default function PasswordStep({
  email,
  password,
  confirmPassword,
  isRegistering,
  error,
  successMessage,
  isPending,
  awaitingEmailVerification,
  onPasswordChange,
  onConfirmPasswordChange,
  onSubmit,
  onBack,
  onForgotPassword,
  onToggleMode,
}: PasswordStepProps) {
  return (
    <div className="space-y-6 pt-1">
      {/* Nút quay lại */}
      <button
        onClick={onBack}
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
      <form onSubmit={onSubmit} className="space-y-4">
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
          onChange={(e) => onPasswordChange(e.target.value)}
          placeholder="Mật khẩu"
          className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
        />

        {/* Chỉ hiện khi đăng nhập — lúc đăng ký thì chưa có mật khẩu nào để quên. */}
        {!isRegistering && (
          <div className="text-right -mt-1">
            <button
              type="button"
              onClick={onForgotPassword}
              disabled={isPending || awaitingEmailVerification}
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
                onChange={(e) => onConfirmPasswordChange(e.target.value)}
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
          // `isPending` chỉ đúng trong lúc request đang chạy; xong là nút sáng
          // lại, bấm tiếp sẽ gọi signup() lần nữa với cùng email và nhận lỗi từ
          // Supabase — vừa báo thành công xong lại báo đỏ.
          disabled={isPending || awaitingEmailVerification}
          className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-bold rounded-full py-4 text-sm cursor-pointer transition-all duration-200 shadow-lg shadow-purple-600/20 hover:shadow-purple-600/35 active:scale-[0.98] flex items-center justify-center gap-2 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang xử lý...
            </>
          ) : awaitingEmailVerification ? (
            // Nút đã khóa — nói rõ đang chờ gì, thay vì để chữ "Đăng ký" mờ đi
            // trông như hỏng.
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
          onClick={onToggleMode}
          className="text-xs text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 cursor-pointer"
        >
          {isRegistering
            ? "Đã có tài khoản? Đăng nhập ngay"
            : "Chưa có tài khoản? Đăng ký ngay"}
        </button>
      </div>
    </div>
  );
}
