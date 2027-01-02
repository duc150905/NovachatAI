import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSignedInUser, verifiedFactor } from "@/lib/two-factor";
import AccountSettings from "@/components/account/account-settings";
import { getCustomInstructions } from "@/app/chat/settings-actions";
import { getNovaUsage } from "@/app/chat/nova-usage-actions";

/**
 * Trang tài khoản.
 *
 * Nằm dưới `/chat` chứ không phải `/account` là có chủ ý: guard chuyển hướng
 * người chưa đăng nhập chỉ áp cho `/chat/*` (xem lib/supabase/session.ts), nên
 * đặt ở đây là dùng lại đúng lớp bảo vệ đã có thay vì dựng lớp thứ hai và để nó
 * lệch đi sau này. Đổi lại, trang thừa hưởng thanh bên của khu vực chat — cũng
 * là điều mong muốn, vì người dùng không bị rơi ra khỏi app.
 *
 * `ChatMenu` trong layout tự trả về null khi không xác định được đoạn chat nào,
 * nên trang này không dính nút "⋮" ở góc.
 *
 * Đoạn tĩnh `account` được Next ưu tiên hơn đoạn động `[chatId]`, nên đường dẫn
 * này không bao giờ bị hiểu thành một đoạn chat có id là "account".
 */
export default async function AccountPage() {
  const supabase = await createClient();
  const user = await getSignedInUser(supabase);

  // Guard ở session.ts đã chặn rồi; nhánh này là lưới đỡ cho trường hợp phiên
  // hết hạn đúng giữa lúc tải trang, và để TypeScript biết user khác null.
  if (!user?.email) redirect("/login");

  /**
   * Có mật khẩu hay không đọc từ danh sách identity, KHÔNG từ
   * `app_metadata.provider`: trường đó chỉ ghi nhà cung cấp ĐẦU TIÊN, nên một
   * tài khoản đăng ký bằng email rồi nối thêm Google vẫn có mật khẩu mà trường
   * kia đã đổi.
   */
  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");

  // Đọc ở server thay vì để client gọi sau khi mount: ô nhập có sẵn nội dung
  // ngay từ lần vẽ đầu, không nhấp nháy từ rỗng sang có chữ.
  const [customInstructions, novaUsage] = await Promise.all([getCustomInstructions(), getNovaUsage()]);

  return (
    <AccountSettings
      email={user.email}
      hasPassword={hasPassword}
      twoFactorEnabled={verifiedFactor(user) !== null}
      initialCustomInstructions={customInstructions}
      novaUsage={novaUsage}
    />
  );
}
