import { describe, it, expect, vi, afterEach } from "vitest";
import { authErrorMessage } from "@/lib/auth-errors";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("authErrorMessage", () => {
  /**
   * So theo `code` chứ không theo `message` là điểm chính của tệp này.
   * Supabase đổi câu chữ tiếng Anh của họ lúc nào cũng được — và đã đổi vài lần
   * — trong khi mã lỗi là phần họ cam kết giữ. So chuỗi thì bản dịch sẽ mục dần
   * mà không ai biết, vì hỏng kiểu đó không làm gì đỏ cả.
   */
  it("dịch các mã lỗi thường gặp sang tiếng Việt", () => {
    expect(authErrorMessage({ code: "invalid_credentials" })).toContain("không đúng");
    expect(authErrorMessage({ code: "email_not_confirmed" })).toContain("xác nhận");
    expect(authErrorMessage({ code: "user_already_exists" })).toContain("đã được đăng ký");
    expect(authErrorMessage({ code: "weak_password" })).toContain("6 ký tự");
    expect(authErrorMessage({ code: "same_password" })).toContain("khác mật khẩu cũ");
    expect(authErrorMessage({ code: "over_email_send_rate_limit" })).toContain("thử lại sau");
  });

  it("không trả về chữ tiếng Anh của Supabase cho các mã đã biết", () => {
    const message = authErrorMessage({
      code: "invalid_credentials",
      message: "Invalid login credentials",
    });
    expect(message).not.toContain("Invalid");
    expect(message).not.toContain("credentials");
  });

  /**
   * Mã lỗi mới xuất hiện lúc nào cũng được. Khi đó thà nói một câu chung chung
   * bằng tiếng Việt còn hơn ném nguyên văn tiếng Anh vào mặt người dùng — nhưng
   * câu gốc phải được ghi log, nếu không thì không còn cách nào chẩn đoán.
   */
  it("mã lạ thì trả câu chung chung và ghi log câu gốc", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const message = authErrorMessage({
      code: "some_brand_new_code",
      message: "Something the docs never mentioned",
    });

    expect(message).not.toContain("Something");
    expect(message.length).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalled();
    // Duyệt cả payload đã serialize: `console.error` nhận một object, nên nối
    // các tham số bằng chuỗi sẽ chỉ ra "[object Object]" và bài test sẽ đo
    // nhầm thứ nó tưởng đang đo.
    expect(JSON.stringify(spy.mock.calls[0])).toContain("some_brand_new_code");
    expect(JSON.stringify(spy.mock.calls[0])).toContain("Something the docs never mentioned");
  });

  it("lỗi không có mã vẫn ra được câu tiếng Việt", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(authErrorMessage({ message: "Network request failed" })).not.toContain("Network");
    expect(authErrorMessage(null)).toBeTruthy();
  });

  /**
   * Mọi câu trả về đều phải là tiếng Việt. Kiểm bằng dấu thanh: một chuỗi lọt
   * qua mà không có dấu nào gần như chắc chắn là chữ tiếng Anh của Supabase.
   */
  it("mọi bản dịch đều là tiếng Việt có dấu", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const codes = [
      "invalid_credentials",
      "email_not_confirmed",
      "user_already_exists",
      "weak_password",
      "same_password",
      "over_email_send_rate_limit",
      "otp_expired",
      "validation_failed",
      "khong_ton_tai",
    ];
    for (const code of codes) {
      expect(authErrorMessage({ code })).toMatch(/[àáảãạăâđèéẻẽẹêìíỉĩịòóỏõọôơùúủũụưỳýỷỹỵ]/i);
    }
  });
});
