import { describe, it, expect } from "vitest";
import { decideRetry } from "@/lib/chat-retry";

describe("decideRetry", () => {
  // Đây là ca quan trọng nhất, nhưng lý do KHÔNG phải vì hai chuỗi hiện tại
  // có quan hệ chứa-chuỗi-con — chúng không có: "ALL_MODELS_EXHAUSTED".includes("MODEL_EXHAUSTED")
  // là false (route.ts dùng số nhiều "MODELS_", không phải "MODEL_"). Thứ tự
  // kiểm ALL_MODELS_EXHAUSTED TRƯỚC MODEL_EXHAUSTED trong chat-retry.ts là
  // PHÒNG THỦ CHIỀU SÂU cho một lần đổi tên chuỗi sau này (ví dụ ai đó rút
  // gọn "ALL_MODELS_EXHAUSTED" thành thứ có chứa "MODEL_EXHAUSTED" làm chuỗi
  // con thật) — test này ghim đúng KẾT QUẢ mong muốn (không bao giờ gửi lại
  // khi cạn sạch), để một lần đổi thứ tự kiểm tra trong tương lai bị bắt ngay
  // ở đây, dù chuỗi hôm nay chưa tạo ra quan hệ substring đó.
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

  // LƯU Ý VỀ PHẠM VI: test này ghim hành vi của decideRetry() — một hàm
  // THUẦN, không có state ẩn nào để mà rò rỉ giữa các lượt gọi trong CHÍNH
  // file này. Nó KHÔNG che phủ (và không thể che phủ) cái Critical thật ở
  // vòng review trước: bug đó nằm trong `onFinish` của chat-client.tsx (một
  // component "use client", không render được trong môi trường test node ở
  // dự án này) reset NHẦM một ref bên ngoài hàm này. Interleave hai bộ tham
  // số trái ngược nhau (đã chạm trần / còn chỗ) để test còn có khả năng THẤT
  // BẠI thật nếu sau này ai đó lỡ thêm biến ghi nhớ ở module-level vào
  // decideRetry — ba lệnh gọi giống hệt nhau liên tiếp thì không hàm thuần
  // nào có thể làm sai, nên không đáng gọi là một bài test.
  it("là hàm thuần: kết quả của một lượt gọi không bị lượt gọi trước đó làm lệch", () => {
    const capped = { errorMessage: "MODEL_EXHAUSTED", attempts: 2, maxAttempts: 2 };
    const stillRoom = { errorMessage: "MODEL_EXHAUSTED", attempts: 0, maxAttempts: 2 };

    expect(decideRetry(stillRoom)).toEqual({ retry: true, reason: "retry" });
    expect(decideRetry(capped)).toEqual({ retry: false, reason: "capped" });
    // Gọi lại `stillRoom` NGAY SAU `capped`: nếu decideRetry có bất kỳ trạng
    // thái ẩn nào nhớ giữa các lượt gọi, lượt gọi `capped` ngay trước có thể
    // làm lệch kết quả này. Hàm thuần thật sự phải trả về đúng như lần đầu.
    expect(decideRetry(stillRoom)).toEqual({ retry: true, reason: "retry" });
    expect(decideRetry(capped)).toEqual({ retry: false, reason: "capped" });

    // Vượt trần cũng vẫn phải capped, không được coi là "còn chỗ" do phép so
    // sánh sai dấu (<= thay vì <).
    expect(decideRetry({ ...capped, attempts: 3 })).toEqual({ retry: false, reason: "capped" });
  });

  it("maxAttempts=0 nghĩa là không tự động gửi lại lần nào cả", () => {
    expect(decideRetry({ errorMessage: "MODEL_EXHAUSTED", attempts: 0, maxAttempts: 0 })).toEqual({
      retry: false,
      reason: "capped",
    });
  });
});
