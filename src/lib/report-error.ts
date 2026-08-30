import { reportClientError } from "@/app/actions";
import { describeError } from "./error-message";

/**
 * Bản dùng cho TRÌNH DUYỆT của `logError`.
 *
 * Hai điểm khác biệt so với bản máy chủ, và cả hai đều bắt buộc:
 *
 *   - KHÔNG await. Chỗ gọi là một khối catch trong tay người dùng: bắt họ chờ
 *     một vòng mạng nữa chỉ để ghi log là biến một lỗi đã xử lý gọn thành một
 *     lần đơ giao diện.
 *   - Nuốt luôn lỗi của chính lời gọi đó. Mạng rớt hay server action trả 500
 *     mà để promise bị reject thoát ra thì trình duyệt báo unhandled rejection
 *     — công cụ theo dõi lỗi tự sinh thêm một lỗi mới, đúng thứ nó phải tránh.
 *
 * `describeError` dùng chung với bản máy chủ (`@/lib/error-message`) để cùng
 * một lỗi không có hai câu mô tả khác nhau tuỳ nó xảy ra ở đâu.
 */
export function reportError(context: string, error: unknown, detail?: string): void {
  // Giữ nguyên console.error: DevTools vẫn là chỗ đọc nhanh nhất khi đang ngồi
  // trước máy, và đây là bản sao duy nhất nếu lời gọi bên dưới hỏng.
  console.error(`[${context}]`, error);

  const stack = error instanceof Error && typeof error.stack === "string" ? error.stack : undefined;

  void reportClientError({ context, message: describeError(error), stack, detail }).catch(() => {
    // Không làm gì được nữa, và cũng không nên làm gì thêm.
  });
}
