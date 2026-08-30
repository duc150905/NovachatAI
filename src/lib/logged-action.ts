import { unstable_rethrow } from "next/navigation";
import { logError } from "./error-log";
import { ForbiddenError, NotSignedInError } from "./action-errors";

/**
 * Bọc thân một server action để lý do THẬT của lỗi được ghi lại ở phía máy chủ.
 *
 * Vì sao phải có: khi một server action ném lỗi, Next CẮT `message` trước khi
 * gửi xuống trình duyệt — cố ý, vì message có thể chứa chi tiết nội bộ. Client
 * chỉ nhận được một `digest`. Nên nếu không ghi ở đây thì bảng log biết đúng
 * một điều: "có gì đó hỏng khi xoá đoạn chat". Không bao giờ biết hỏng vì gì.
 *
 * LUÔN NÉM TIẾP. Nuốt lỗi ở đây thì giao diện tưởng thao tác đã thành công —
 * đoạn chat biến mất khỏi màn hình rồi hiện lại sau khi tải trang, và người
 * dùng không hiểu chuyện gì xảy ra.
 */

/**
 * Chỗ để thân hàm ghi lại những gì nó biết mà người bọc ngoài không biết.
 *
 * Có nó vì phần lớn action chỉ biết mình đang phục vụ AI sau khi đã gọi
 * `getRequiredUser()` — tức là sau khi vào trong thân hàm. Bắt người gọi
 * truyền userId từ ngoài thì hoặc phải xác thực hai lần, hoặc phải đổi hình
 * dạng của cả hai chục action.
 */
export type ActionErrorContext = {
  userId?: string | null;
  detail?: string;
};

export async function loggedAction<T>(
  context: string,
  run: (ctx: ActionErrorContext) => Promise<T>
): Promise<T> {
  const ctx: ActionErrorContext = {};

  try {
    return await run(ctx);
  } catch (error) {
    // BẮT BUỘC phải là dòng đầu tiên trong catch. `redirect()` và `notFound()`
    // hoạt động BẰNG CÁCH ném ra một lỗi nội bộ của Next, nên không phân biệt
    // thì mỗi lần chuyển hướng bình thường lại đẻ một hàng "lỗi" — bảng đầy
    // rác đúng thứ không phải lỗi, và lỗi thật chìm nghỉm giữa chúng.
    // `unstable_rethrow` ném lại ngay nếu đó là luồng điều khiển của Next, và
    // trả về bình thường nếu không phải.
    unstable_rethrow(error);

    // Chưa đăng nhập và không có quyền đều là luồng điều khiển bình thường, và
    // cả hai đều do người ngoài kích được bằng curl. Xem `action-errors.ts`.
    if (error instanceof NotSignedInError || error instanceof ForbiddenError) throw error;

    await logError(context, error, { userId: ctx.userId, detail: ctx.detail });
    throw error;
  }
}
