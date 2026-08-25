import { MailCheck } from "lucide-react";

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
    <div className="w-full max-w-[440px] bg-white/5 border border-white/10 backdrop-blur-xl rounded-[24px] p-10 shadow-2xl relative z-10 text-center">
      <div className="h-14 w-14 rounded-full bg-purple-500/10 border border-purple-500/25 flex items-center justify-center mx-auto mb-5">
        <MailCheck className="h-7 w-7 text-purple-400" />
      </div>

      <h1 className="text-2xl font-extrabold tracking-tight text-white">
        Kiểm tra hộp thư
      </h1>
      <p className="text-sm text-slate-400 mt-2.5 leading-relaxed">
        Nếu <span className="text-slate-200">{email}</span> đã đăng ký, chúng tôi vừa
        gửi link đặt lại mật khẩu. Mở link đó để chọn mật khẩu mới.
      </p>
      <p className="text-xs text-slate-500 mt-4 leading-relaxed">
        Không thấy thư? Kiểm tra mục spam, hoặc thử gửi lại sau vài phút.
      </p>

      <button
        type="button"
        onClick={onBack}
        className="mt-7 text-xs text-purple-400 hover:text-purple-300 font-semibold underline underline-offset-4 cursor-pointer"
      >
        Quay lại đăng nhập
      </button>
    </div>
  );
}
