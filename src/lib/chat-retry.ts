/**
 * Quyết định có nên tự động gửi lại request chat sau lỗi model hay không.
 *
 * Tách ra khỏi chat-client.tsx (component "use client") vì logic này CHỊU
 * TRÁCH NHIỆM chặn vòng lặp vô hạn giữa client và server khi cả chuỗi model
 * đã cạn — sai một dòng ở đây là spam request thật lên Gemini. Vitest ở dự án
 * này chạy `environment: "node"` (xem vitest.config.mts), không có jsdom, nên
 * chat-client.tsx không render được trong test; hàm thuần này thì render được
 * — đây là cách duy nhất để có bài test thật cho phần logic quan trọng nhất
 * của tính năng, thay vì chỉ đọc code bằng mắt.
 *
 * THỨ TỰ KIỂM TRA BẮT BUỘC: `ALL_MODELS_EXHAUSTED` phải được kiểm TRƯỚC
 * `MODEL_EXHAUSTED`. Với hai chuỗi hiện tại của server (route.ts), việc này
 * KHÔNG bắt buộc về mặt kỹ thuật — "ALL_MODELS_EXHAUSTED".includes("MODEL_EXHAUSTED")
 * là false, vì chuỗi thật là "ALL_MODELS_EXHAUSTED" (số nhiều "MODELS_", không
 * phải "MODEL_"). Thứ tự này là PHÒNG THỦ CHIỀU SÂU cho một lần đổi tên sau
 * này: nếu ai đó rút gọn chuỗi server thành "MODELS_EXHAUSTED" hay đổi
 * "ALL_MODELS_EXHAUSTED" theo hướng khác, một hàm kiểm theo thứ tự sai có thể
 * âm thầm nuốt mất nhánh cạn-sạch và tạo ra đúng vòng lặp vô hạn mà cái trần
 * `maxAttempts` tồn tại để chặn — trong khi hàm kiểm ĐÚNG thứ tự thì vẫn an
 * toàn dù tên chuỗi đổi thế nào, miễn "exhausted" của TOÀN BỘ chuỗi luôn dài
 * hơn (và chứa) "exhausted" của MỘT model.
 */

export type RetryReason = "retry" | "all-exhausted" | "capped" | "not-retryable";

export interface RetryDecision {
  /** true nghĩa là nên tự động gửi lại (regenerate) ngay. */
  retry: boolean;
  reason: RetryReason;
}

export interface DecideRetryInput {
  /** `error.message` mà `onError` của useChat nhận được. */
  errorMessage: string;
  /**
   * Số lần ĐÃ tự động gửi lại kể từ lượt THÀNH CÔNG gần nhất — KHÔNG phải
   * ngân sách riêng cho tin nhắn đang xét. Ở nơi gọi (chat-client.tsx), bộ
   * đếm này trải dài qua nhiều lượt gửi và chỉ được xoá về 0 khi một lượt
   * thực sự thành công; gửi một tin nhắn MỚI không tự mở lại ngân sách. Xem
   * chú thích cạnh `modelRetriesRef` trong chat-client.tsx để biết lý do.
   */
  attempts: number;
  /** Trần số lần tự động gửi lại. */
  maxAttempts: number;
}

/**
 * Hàm THUẦN: chỉ đọc tham số, không đọc/ghi ref hay state nào. Là hàm thuần
 * của `attempts` — gọi hai lần với cùng tham số phải ra cùng kết quả, không
 * có "reset ẩn" nào nằm ngoài tham số đầu vào. Đây chính là điều kiện làm cho
 * cái trần thật sự là trần: nơi gọi (chat-client.tsx) chịu trách nhiệm tăng
 * `attempts` và không được tự ý xoá nó, kể cả khi có một callback khác (như
 * `onFinish`, chạy từ `finally` nên bắn ra cả ở lượt lỗi) cám dỗ việc đó.
 */
export function decideRetry({ errorMessage, attempts, maxAttempts }: DecideRetryInput): RetryDecision {
  // Cạn sạch cả chuỗi: không có model nào để thử nữa, gửi lại chỉ tạo ra đúng
  // lỗi này lần nữa. Phải kiểm TRƯỚC nhánh MODEL_EXHAUSTED bên dưới — xem chú
  // thích ở đầu file.
  if (errorMessage.includes("ALL_MODELS_EXHAUSTED")) {
    return { retry: false, reason: "all-exhausted" };
  }

  // Một model chết, còn model khác trong chuỗi để thử — nhưng chỉ trong giới
  // hạn trần.
  if (errorMessage.includes("MODEL_EXHAUSTED")) {
    return attempts < maxAttempts
      ? { retry: true, reason: "retry" }
      : { retry: false, reason: "capped" };
  }

  // Lỗi không liên quan tới model (mạng, xác thực, tệp quá lớn, v.v.) — không
  // có lý do gì để tự động gửi lại.
  return { retry: false, reason: "not-retryable" };
}
