import { createClient } from "@/lib/supabase/server";
import { NotSignedInError } from "./action-errors";
import { getSignedInUser } from "./two-factor";

// Lấy thông tin user hiện tại từ Supabase Auth
export async function getRequiredUser() {
  const user = await getSignedInUser(await createClient());
  if (user) return user;

  // Middleware, layout và page đều tự gọi getUser() độc lập trong cùng 1 lượt
  // tải trang. Nếu access token vừa hết hạn, các lệnh gọi này có thể đụng độ
  // khi cùng dùng refresh token (chỉ dùng được 1 lần) của Supabase, khiến một
  // trong số đó tạm thời báo lỗi dù phiên đăng nhập vẫn hợp lệ. Thử lại 1 lần
  // với client mới (đọc cookie mới nhất) trước khi kết luận là chưa đăng nhập.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const retryUser = await getSignedInUser(await createClient());
  if (!retryUser) {
    // Lớp lỗi riêng chứ không phải Error trần: `loggedAction` phải phân biệt
    // được "chưa đăng nhập" với "app hỏng" để không ghi cái trước vào bảng.
    throw new NotSignedInError();
  }
  return retryUser;
}
