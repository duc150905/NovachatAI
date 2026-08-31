/**
 * Chạy một lệnh, hỏng thì chờ một nhịp rồi thử lại ĐÚNG MỘT lần nữa.
 *
 * Sinh ra cho một cuộc đua có thật: thanh phản hồi hiện ra khi luồng trả lời
 * đóng lại, mà hàng tin nhắn của trợ lý cũng được ghi vào đúng khoảnh khắc đó
 * (`onFinish` trong api/chat/route.ts). Với một câu trả lời rất ngắn, cú bấm
 * 👍 có thể tới server trước — và người dùng nhận thông báo "không lưu được"
 * cho một thao tác hoàn toàn hợp lệ.
 *
 * MỘT lần, không phải ba: khoảng trống cần vượt qua chỉ dài đúng một lệnh ghi
 * database. Hỏng tới lần thứ hai thì gần như chắc chắn là lỗi thật, và lúc đó
 * người dùng cần biết ngay chứ không cần chờ thêm hai vòng nữa.
 *
 * CHỈ dùng cho lệnh làm lại được mà không đổi kết quả. `setMessageFeedback` là
 * một lệnh UPDATE với đúng những giá trị đó, nên gọi hai lần cũng như một.
 * Đừng bọc hàm này quanh một lệnh INSERT hay một lệnh tính tiền.
 *
 * Tách khỏi chat-client.tsx cùng lý do với `chat-retry.ts`: vitest ở dự án này
 * chạy `environment: "node"`, không có jsdom, nên component không render được
 * trong test còn hàm thuần thì có.
 */

type RetryOptions = {
  /** Chờ bao lâu trước khi thử lại. */
  delayMs: number;
  /** Cách chờ. Tham số để test không phải ngồi đợi thật. */
  wait?: (ms: number) => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function retryOnce<T>(
  task: () => Promise<T>,
  { delayMs, wait = sleep }: RetryOptions
): Promise<T> {
  try {
    return await task();
  } catch {
    // Lỗi lần đầu bị bỏ qua CÓ CHỦ Ý: nếu lần hai cũng hỏng thì lỗi của lần
    // hai mới là tình trạng mới nhất, và đó là thứ đáng báo cho người dùng.
    await wait(delayMs);
    return task();
  }
}
