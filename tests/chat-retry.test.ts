import { describe, it, expect } from "vitest";
import { decideRetry } from "@/lib/chat-retry";

describe("decideRetry", () => {
  // Đây là ca quan trọng nhất: nếu thứ tự kiểm tra bị đảo (MODEL_EXHAUSTED
  // trước ALL_MODELS_EXHAUSTED), attempts=0 sẽ trả về retry:true cho cả lỗi
  // cạn-sạch — đúng cái bẫy mà toàn bộ hàm này tồn tại để chặn.
  it("ALL_MODELS_EXHAUSTED không bao giờ gửi lại, kể cả ở lượt đầu tiên (attempts=0)", () => {
    const decision = decideRetry({
      errorMessage: "ALL_MODELS_EXHAUSTED",
      attempts: 0,
      maxAttempts: 2,
    });
    expect(decision).toEqual({ retry: false, reason: "all-exhausted" });
  });

  it("MODEL_EXHAUSTED thì gửi lại khi còn dưới trần", () => {
    expect(decideRetry({ errorMessage: "MODEL_EXHAUSTED", attempts: 0, maxAttempts: 2 })).toEqual({
      retry: true,
      reason: "retry",
    });
    expect(decideRetry({ errorMessage: "MODEL_EXHAUSTED", attempts: 1, maxAttempts: 2 })).toEqual({
      retry: true,
      reason: "retry",
    });
  });

  it("MODEL_EXHAUSTED KHÔNG gửi lại khi đã chạm trần", () => {
    const decision = decideRetry({ errorMessage: "MODEL_EXHAUSTED", attempts: 2, maxAttempts: 2 });
    expect(decision).toEqual({ retry: false, reason: "capped" });
  });

  it("lỗi không liên quan tới model thì không bao giờ gửi lại", () => {
    expect(
      decideRetry({ errorMessage: "ATTACHMENTS_TOO_LARGE", attempts: 0, maxAttempts: 2 })
    ).toEqual({ retry: false, reason: "not-retryable" });
    expect(decideRetry({ errorMessage: "Unauthorized", attempts: 0, maxAttempts: 2 })).toEqual({
      retry: false,
      reason: "not-retryable",
    });
  });

  // Ca này mới thật sự bắt được Critical đã lọt qua vòng review đầu: hàm phải
  // là hàm THUẦN của `attempts` — không có "reset ẩn" nào nằm ngoài tham số.
  // Gọi lại nhiều lần với đúng attempts=maxAttempts phải LUÔN LUÔN ra "capped",
  // không phải chỉ đúng ở lần gọi đầu rồi lại "mở khoá" ở lần sau — nếu nơi
  // gọi (chat-client.tsx) lỡ reset ref về 0 trong một callback chạy cả ở
  // nhánh lỗi (như onFinish trước bản fix), hàm này vẫn phải phản ánh đúng
  // "còn chỗ hay hết chỗ" dựa trên giá trị attempts được truyền vào, và việc
  // gọi lặp lại không tự ý đổi kết quả.
  it("chạm trần thì ở lại chạm trần — không có reset ẩn giữa các lượt gọi", () => {
    const atCap = { errorMessage: "MODEL_EXHAUSTED", attempts: 2, maxAttempts: 2 };
    expect(decideRetry(atCap)).toEqual({ retry: false, reason: "capped" });
    // Gọi lại lần hai, lần ba với NGUYÊN attempts đó: vẫn phải ra capped.
    expect(decideRetry(atCap)).toEqual({ retry: false, reason: "capped" });
    expect(decideRetry(atCap)).toEqual({ retry: false, reason: "capped" });
    // Vượt trần cũng vẫn phải capped, không được coi là "còn chỗ" do phép so
    // sánh sai dấu (<=  thay vì <).
    expect(decideRetry({ ...atCap, attempts: 3 })).toEqual({ retry: false, reason: "capped" });
  });

  it("maxAttempts=0 nghĩa là không tự động gửi lại lần nào cả", () => {
    expect(decideRetry({ errorMessage: "MODEL_EXHAUSTED", attempts: 0, maxAttempts: 0 })).toEqual({
      retry: false,
      reason: "capped",
    });
  });
});
