/**
 * Đổi lỗi xác thực của Supabase sang tiếng Việt.
 *
 * Trước tệp này, `login` và `signup` trả thẳng `error.message` và giao diện in
 * nguyên xi ra. Người dùng của một app hoàn toàn tiếng Việt nhận được "Invalid
 * login credentials", "User already registered", "Password should be at least
 * 6 characters" — ba câu tiếng Anh ở đúng lúc họ đang bối rối nhất.
 *
 * SO THEO `code`, KHÔNG SO THEO `message`. Supabase đổi câu chữ tiếng Anh của
 * họ lúc nào cũng được, còn mã lỗi là phần họ cam kết giữ ổn định. So chuỗi thì
 * bản dịch sẽ mục dần mà không ai biết — hỏng kiểu đó không làm gì đỏ cả, nó
 * chỉ lặng lẽ để tiếng Anh lọt trở lại ra màn hình.
 *
 * Danh sách mã lấy từ tài liệu Auth error codes của Supabase; chỉ liệt kê những
 * mã người dùng app này thật sự chạm tới. Mã lạ rơi vào câu chung chung, và câu
 * gốc được ghi log để còn chẩn đoán được.
 */

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Email hoặc mật khẩu không đúng.",
  email_not_confirmed:
    "Email chưa được xác nhận. Hãy mở link trong hộp thư để hoàn tất đăng ký.",
  email_exists: "Email này đã được đăng ký. Hãy đăng nhập thay vì tạo mới.",
  user_already_exists: "Email này đã được đăng ký. Hãy đăng nhập thay vì tạo mới.",
  weak_password: "Mật khẩu phải có ít nhất 6 ký tự.",
  same_password: "Mật khẩu mới phải khác mật khẩu cũ.",
  over_email_send_rate_limit:
    "Đã gửi quá nhiều email tới địa chỉ này. Hãy thử lại sau vài phút.",
  over_request_rate_limit: "Bạn thao tác hơi nhanh. Hãy thử lại sau ít phút.",
  otp_expired: "Link đã hết hạn. Hãy yêu cầu một link mới.",
  validation_failed: "Thông tin nhập vào chưa hợp lệ. Hãy kiểm tra lại email và mật khẩu.",
  user_not_found: "Không tìm thấy tài khoản nào với email này.",
  signup_disabled: "Hiện chưa mở đăng ký tài khoản mới.",
  mfa_verification_failed: "Mã không đúng. Hãy thử lại với mã mới nhất trong ứng dụng.",
  mfa_challenge_expired: "Mã đã hết hạn. Hãy nhập mã mới nhất trong ứng dụng.",
  mfa_factor_not_found: "Mã QR này không còn dùng được. Hãy bấm bật lại để lấy mã mới.",
  insufficient_aal: "Hãy nhập mã xác thực 2 lớp trước.",
  email_address_invalid: "Địa chỉ email không hợp lệ.",
  captcha_failed: "Chưa xác nhận được bạn là người thật. Hãy tải lại trang rồi thử lại.",
};

/**
 * Câu cuối cùng khi không nhận ra mã lỗi.
 *
 * CỐ Ý mơ hồ. Ở màn hình đăng nhập, một câu chính xác hơn thường cũng là một
 * câu nói cho người lạ biết email nào đã có tài khoản — cùng lý do mà
 * `requestPasswordReset` không phân biệt email tồn tại hay không.
 */
const FALLBACK = "Không thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại.";

export type SupabaseAuthLikeError = {
  code?: string | null;
  message?: string | null;
} | null | undefined;

export function authErrorMessage(error: SupabaseAuthLikeError): string {
  const code = error?.code ?? undefined;
  if (code && MESSAGES[code]) return MESSAGES[code];

  // Ghi log NGUYÊN VĂN: đây là thứ duy nhất còn lại để chẩn đoán sau khi câu
  // chung chung đã che mất chi tiết ở phía người dùng.
  console.error("Lỗi xác thực chưa có bản dịch:", { code, message: error?.message });
  return FALLBACK;
}

/**
 * Lý do một link đưa người dùng về trang đăng nhập (`/login?error=<mã>`).
 *
 * URL chỉ mang MÃ, câu chữ nằm ở đây. In thẳng chữ từ URL ra thì ai cũng gửi được
 * một link vào đúng trang đăng nhập thật kèm lời nhắn của họ.
 */
const LOGIN_LINK_ERRORS = {
  link: "Link này không dùng được, có thể đã hết hạn hoặc đã được mở trước đó. Nếu bạn vừa đăng ký, hãy thử đăng nhập. Nếu quên mật khẩu, hãy yêu cầu link mới.",
  oauth: "Đăng nhập bằng Google chưa hoàn tất. Hãy thử lại.",
  "too-many": "Bạn đã thử quá nhiều lần. Hãy đợi khoảng 15 phút rồi mở lại link.",
} as const;

export type LoginLinkError = keyof typeof LOGIN_LINK_ERRORS;

export function loginLinkErrorMessage(reason: string | null): string | null {
  return reason && Object.hasOwn(LOGIN_LINK_ERRORS, reason)
    ? LOGIN_LINK_ERRORS[reason as LoginLinkError]
    : null;
}
