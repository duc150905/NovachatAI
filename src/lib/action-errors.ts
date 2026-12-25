/**
 * Những loại "lỗi" mà server action ném ra nhưng KHÔNG được ghi vào bảng lỗi.
 *
 * Đều là luồng điều khiển bình thường, không phải app hỏng, và đều do người ngoài kích được — server action là endpoint HTTP thật, gọi bằng
 * curl. Ghi chúng lại nghĩa là ai cũng bơm được rác vào bảng cho tới khi nó vô
 * dụng, mà bảng log vô dụng thì đúng bằng không có.
 *
 * KHÔNG so bằng `error.message` ở chỗ nào cả. Dự án đã trả giá đúng một lần
 * cho kiểu so đó ở phần dịch lỗi Supabase: chuỗi thông báo đổi lúc nào không
 * ai biết, và mã so chuỗi thì hỏng trong im lặng chứ không hề đỏ lên.
 */

/**
 * "Chưa đăng nhập" — một LỚP LỖI RIÊNG, không phải một chuỗi thông báo.
 *
 * Là lớp riêng vì `loggedAction` phải nhận ra nó để KHÔNG ghi vào bảng lỗi.
 * Hai lý do, và lý do thứ hai mới là lý do bắt buộc:
 *
 *   1. Chưa đăng nhập không phải lỗi của app. Nó xảy ra mỗi lần một phiên hết
 *      hạn, tức là đều đặn và với mọi người dùng.
 *   2. Server action là endpoint HTTP thật, gọi được bằng curl mà không cần
 *      cookie nào. Ghi log ở đây nghĩa là người lạ bơm được bao nhiêu hàng tuỳ
 *      thích vào bảng cho tới khi nó vô dụng — đúng lỗ đã bịt ở
 *      `reportClientError`.
 * */
export class NotSignedInError extends Error {
  constructor() {
    super("Chưa đăng nhập");
    this.name = "NotSignedInError";
  }
}

/**
 * "Không có quyền" — người đã đăng nhập gọi thứ chỉ chủ app được gọi.
 *
 * Cũng không ghi vào bảng, cùng lý do: bất kỳ ai có tài khoản đều kích được nó
 * bao nhiêu lần tuỳ thích. Nếu sau này muốn theo dõi việc dò tìm, đó là một
 * bảng khác với mục đích khác — đừng trộn vào bảng ghi app hỏng.
 */
export class ForbiddenError extends Error {
  constructor() {
    super("Forbidden");
    this.name = "ForbiddenError";
  }
}

/**
 * "Không có đoạn chat này" — mở lại link của một đoạn chat đã xoá, hoặc link của
 * người khác. Câu báo cố ý không nói là trường hợp nào.
 */
export class ChatNotFoundError extends Error {
  constructor() {
    super("Không tìm thấy cuộc trò chuyện hoặc không có quyền truy cập");
    this.name = "ChatNotFoundError";
  }
}
