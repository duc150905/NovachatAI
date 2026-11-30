import { MailCheck } from "lucide-react";
import CornerMarks from "@/components/ui/corner-marks";
import { AUTH_CARD, AUTH_LINK } from "./auth-backdrop";

/**
 * Màn hình sau khi bấm "Quên mật khẩu?": link đã gửi, việc còn lại nằm trong
 * hộp thư.
 *
 * Thay HẲN form thay vì chỉ hiện thêm một dòng chữ bên dưới nó: để nguyên form
 * thì nút "Đăng nhập" vẫn là thứ to và sáng nhất trên màn hình, trong khi việc
 * người dùng cần làm lúc này là mở email.
 *
 * Cố ý không nói chắc là đã gửi ("Nếu ... đã đăng ký") — xem ghi chú chống dò
 * email trong actions.ts. Câu chữ ở đây phải khớp với hành vi đó.
 */
export default function CheckInboxScreen({
  email,
  onBack,
}: {
  email: string;
  onBack: () => void;
}) {
  return (
    <div className={`${AUTH_CARD} text-center`}>
      <CornerMarks />
      <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/[0.04]">
        <MailCheck className="h-6 w-6 text-white" strokeWidth={1.5} />
      </div>

      <h1 className="text-2xl font-semibold tracking-[-0.03em] text-white">
        Kiểm tra hộp thư
      </h1>
      <p className="text-sm text-neutral-400 mt-2.5 leading-relaxed">
        Nếu <span className="text-neutral-100">{email}</span> đã đăng ký, chúng tôi vừa
        gửi link đặt lại mật khẩu. Mở link đó để chọn mật khẩu mới.
      </p>
      <p className="text-xs text-neutral-500 mt-4 leading-relaxed">
        Không thấy thư? Kiểm tra mục spam, hoặc thử gửi lại sau vài phút.
      </p>

      <button
        type="button"
        onClick={onBack}
        className={`mt-7 ${AUTH_LINK}`}
      >
        Quay lại đăng nhập
      </button>
    </div>
  );
}
