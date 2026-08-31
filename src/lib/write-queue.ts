/**
 * Xếp hàng các lệnh ghi theo KHOÁ, để hai lệnh của cùng một thứ không đua nhau.
 *
 * Sinh ra từ một lỗi có thật trong phần phản hồi: một lần bấm 👎 tạo HAI lệnh
 * ghi — lệnh đầu "down, chưa có lý do" gửi đi ngay lúc bấm, lệnh sau "down +
 * lý do" gửi khi người dùng chọn xong trong hộp thoại. Nếu lệnh đầu về đích
 * SAU lệnh sau, nó ghi đè `feedback_reason` về NULL: người dùng gõ lý do, bấm
 * gửi, thấy mọi thứ bình thường, và cái họ viết biến mất. Không lỗi, không
 * thông báo, không dấu vết.
 *
 * Xếp hàng theo khoá chứ không phải một hàng chung: phản hồi cho tin nhắn A
 * không có lý do gì phải chờ tin nhắn B.
 */

type Task<T> = () => Promise<T>;

export type WriteQueue = {
  run<T>(key: string, task: Task<T>): Promise<T>;
  /** Số khoá đang có lệnh chạy dở. Dùng để test việc dọn dẹp. */
  size(): number;
};

export function createWriteQueue(): WriteQueue {
  const tails = new Map<string, Promise<unknown>>();

  return {
    run<T>(key: string, task: Task<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve();

      // Nối vào ĐUÔI, mà đuôi là bản đã nuốt lỗi ở dưới — chính chỗ đó là thứ
      // giữ cho hàng đợi sống sót khi một lệnh hỏng. Nối vào `result` (bản còn
      // mang lỗi) thì đúng một lỗi mạng làm kẹt cứng mọi lượt bấm sau đó của
      // chính tin nhắn ấy, cho tới khi người dùng tải lại trang.
      //
      // Bản đầu viết `previous.then(task, task)` để phòng trường hợp đuôi bị
      // từ chối. Phá nhánh đó đi thì không test nào đỏ, vì đuôi không bao giờ
      // bị từ chối — code chết, đã bỏ.
      const result = previous.then(task);

      // Đuôi hàng đợi nuốt lỗi, còn `result` thì không: lỗi phải tới được đúng
      // người gọi lệnh đó — chỗ đó mới biết phải hoàn tác cái gì trên giao diện
      // — nhưng nếu đuôi cũng mang lỗi thì mọi lệnh nối sau đều thấy một
      // promise bị từ chối mà không ai bắt.
      const tail = result.then(
        () => {},
        () => {}
      );
      tails.set(key, tail);

      // Dọn khi đây là lệnh CUỐI của khoá này. So sánh trước khi xoá: nếu đã có
      // lệnh khác nối vào sau, đuôi đã đổi và xoá đi sẽ phá luôn thứ tự.
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });

      return result;
    },

    size() {
      return tails.size;
    },
  };
}
