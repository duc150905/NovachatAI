"use client";

import { useEffect } from "react";
import Link from "next/link";
import NovaLogo from "@/components/nova-logo";
import { reportError } from "@/lib/report-error";

/**
 * Bắt lỗi lúc chạy của mọi route, thay cho màn hình trắng mặc định của Next.
 *
 * Bắt buộc là client component — React error boundary chỉ chạy ở client.
 *
 * KHÔNG bắt được lỗi của chính root layout: `error.tsx` bọc `page.tsx`, `loading.tsx`
 * và các layout NẰM DƯỚI nó, chứ không bọc layout cùng cấp. Trường hợp đó là việc
 * của `global-error.tsx` bên cạnh.
 *
 * Màu gán cứng theo lớp vỏ tối của trang chủ và trang đăng nhập — xem chú thích
 * cùng chuyện này trong not-found.tsx.
 */
export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  /**
   * Tên có tiền tố `unstable_` là do Next, không phải do dự án đặt — prop này
   * thêm ở v16.2.0 (dự án đang chạy 16.2.6) và tài liệu khuyên dùng nó thay cho
   * `reset` cũ.
   *
   * Khác biệt đáng kể: `reset()` chỉ xoá trạng thái lỗi rồi render lại, KHÔNG
   * tải lại dữ liệu — nên với một lỗi tải dữ liệu thì bấm xong vẫn hỏng y như
   * cũ. `unstable_retry()` tải lại rồi mới render.
   *
   * Nếu Next đổi tên prop này ở bản sau, đổi ở đây và ở global-error.tsx.
   */
  unstable_retry: () => void;
}) {
  useEffect(() => {
    // Chỗ duy nhất còn nhìn thấy lỗi thật: ở production Next cắt `message` trước
    // khi gửi xuống client để không rò rỉ chi tiết nhạy cảm, chỉ còn `digest`.
    // digest là thứ DUY NHẤT nối hàng log này với lỗi máy chủ đã sinh ra nó,
    // vì message đã bị cắt trước khi xuống tới đây.
    reportError("ranh giới lỗi/trang", error, error.digest ? `digest=${error.digest}` : undefined);
  }, [error]);

  return (
    <main className="min-h-screen bg-radial from-[#1e1e38] via-[#0d0d15] to-[#050508] text-slate-100 font-sans flex flex-col items-center justify-center px-6 text-center">
      <NovaLogo size={56} className="rounded-[25%]" />

      <h1 className="mt-6 text-xl font-medium text-slate-100">
        Có gì đó không ổn
      </h1>

      <p className="mt-2 max-w-md text-[15px] leading-relaxed text-slate-400">
        Trang này gặp lỗi khi đang tải. Thử lại thường là đủ.
      </p>

      <div className="mt-7 flex items-center gap-3">
        <button
          onClick={() => unstable_retry()}
          className="rounded-full px-5 py-2.5 text-sm font-medium text-white transition cursor-pointer hover:opacity-90"
          style={{ backgroundImage: "linear-gradient(to top right, #a855f7, #3b82f6)" }}
        >
          Thử lại
        </button>
        <Link
          href="/chat"
          className="rounded-full border border-white/15 px-5 py-2.5 text-sm font-medium text-slate-300 transition hover:opacity-80"
        >
          Về trang trò chuyện
        </Link>
      </div>

      {/* `digest` là mã Next gán cho lỗi ở phía server. Hiện nó ra vì đó là thứ
          DUY NHẤT nối được màn hình người dùng đang nhìn với dòng log ở server —
          không có nó thì "trang bị lỗi" là tất cả những gì ta biết. */}
      {error.digest && (
        <p className="mt-6 font-mono text-xs text-slate-500">
          Mã lỗi: {error.digest}
        </p>
      )}
    </main>
  );
}
