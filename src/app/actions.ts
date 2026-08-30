"use server";

import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/error-log";

/**
 * Cửa duy nhất để lỗi phía trình duyệt đi được vào bảng `error_log`.
 *
 * Client không có kết nối database và không được phép có — nên nếu không có
 * hàm này thì một nửa số lỗi của app (mọi thứ xảy ra sau khi trang đã tải:
 * hook gọi sai, fetch hỏng, một biến chưa import) chỉ tồn tại trong console
 * của đúng người gặp phải, và không ai khác nhìn thấy bao giờ. Đó không phải
 * giả thuyết: lỗi `useRef is not defined` từng sống trên bản production và chỉ
 * lộ ra khi có người mở DevTools.
 *
 * ĐÂY LÀ MỘT CỬA MỞ RA INTERNET. Server action nào cũng là một endpoint HTTP
 * thật, gọi được bằng curl, nên mọi thứ đi vào đây đều là dữ liệu của người
 * lạ. Ba lớp chắn, theo đúng thứ tự đó:
 *
 *   1. PHẢI đăng nhập. Không có lớp này thì ai cũng bơm được rác vào bảng log
 *      cho tới khi nó vô dụng — mà bảng log vô dụng thì đúng bằng không có.
 *   2. Nhãn ngữ cảnh LUÔN bị đóng dấu `client/`. Không đóng dấu thì một
 *      request tự ghép tay rải được hàng mang nhãn "api/chat", và bảng log
 *      không còn phân biệt nổi lỗi máy chủ thật với lỗi bịa.
 *   3. Nhãn bị cắt ngắn và bỏ xuống dòng: nó hiện thành một cột trên trang xem
 *      lỗi, và một chuỗi 10.000 ký tự ở đó làm cả bảng không đọc nổi.
 *
 * Cái giá của lớp 1: lỗi xảy ra lúc CHƯA đăng nhập (trang login, lỗi OAuth)
 * không vào được bảng, vẫn chỉ có console.error như trước. Đó là đánh đổi có
 * chủ ý — mở cửa cho người ẩn danh ghi vào database là cái giá đắt hơn. Nếu
 * sau này lỗi đăng nhập trở thành điểm mù thật sự, hướng đúng là một trần
 * theo IP dựng trên `usage_counters`, không phải bỏ lớp này đi.
 */

/** Trần độ dài nhãn ngữ cảnh do client gửi. Đủ mô tả, không đủ phá bảng. */
const MAX_CLIENT_CONTEXT_CHARS = 48;

export type ClientErrorReport = {
  /** Chỗ xảy ra, theo cách gọi của client: "thanh bên", "xuất tài liệu"... */
  context: string;
  message: string;
  stack?: string;
  /**
   * Mẩu ngữ cảnh giúp lần ra hiện trường — quan trọng nhất là `digest` của
   * Next: ở production Next cắt `message` trước khi gửi xuống trình duyệt và
   * chỉ để lại digest, nên nếu không mang nó theo thì hàng log của ranh giới
   * lỗi không nối được với lỗi máy chủ đã sinh ra nó.
   */
  detail?: string;
};

export async function reportClientError({
  context,
  message,
  stack,
  detail,
}: ClientErrorReport): Promise<void> {
  try {
    const trimmed = message?.trim();
    // Báo cáo rỗng không nói lên điều gì, chỉ chiếm một dòng trong bảng.
    if (!trimmed) return;

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const label = (context ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_CLIENT_CONTEXT_CHARS);

    // Dựng lại thành Error để `logError` xử lý y hệt lỗi phía máy chủ — cùng
    // một đường cắt, một đường lọc bí mật, một cách tính fingerprint.
    const error = new Error(trimmed);
    if (stack) {
      error.stack = stack;
    } else {
      // Không có stack từ trình duyệt thì đừng ghi stack CỦA SERVER: nó chỉ
      // trỏ về đúng file này và làm người đọc tưởng lỗi xảy ra ở máy chủ.
      delete error.stack;
    }

    await logError(`client/${label || "không rõ"}`, error, { userId: user.id, detail });
  } catch {
    // Không bao giờ ném: chỗ gọi là một khối catch trong trình duyệt, và một
    // promise bị reject ở đó biến lỗi đã xử lý thành lỗi chưa xử lý.
  }
}
