"use client";

import { useEffect } from "react";
import "./globals.css";
import { reportError } from "@/lib/report-error";

/**
 * Lớp bắt lỗi cuối cùng: dùng khi chính ROOT LAYOUT hỏng.
 *
 * `error.tsx` không cứu được ca này — nó bọc page và các layout nằm dưới, chứ
 * không bọc layout cùng cấp với nó. Root layout hỏng thì trước đây người dùng
 * nhận đúng một màn hình trắng.
 *
 * File này THAY THẾ root layout khi chạy, nên phải tự dựng `<html>` và `<body>`,
 * và phải tự import `globals.css` — không có gì từ layout gốc còn lại để thừa
 * hưởng.
 *
 * Màu GÁN CỨNG, không qua biến CSS và không đọc `localStorage`. Đây là lớp cuối
 * cùng còn đứng được khi mọi thứ khác đã sập, nên càng ít cơ chế càng tốt: biến
 * CSS phụ thuộc class `.dark` mà `chat-sidebar.tsx` gắn — component đó lúc này
 * chắc chắn không tồn tại — còn đọc `localStorage` thì thêm một effect nữa có
 * thể hỏng. Vỏ tối này giống trang chủ và trang đăng nhập, nên nó luôn khớp với
 * thứ người dùng vừa rời khỏi.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  /** Xem chú thích ở error.tsx — đổi tên ở đây thì đổi cả bên đó. */
  unstable_retry: () => void;
}) {
  useEffect(() => {
    reportError(
      "ranh giới lỗi/root layout",
      error,
      error.digest ? `digest=${error.digest}` : undefined
    );
  }, [error]);

  return (
    <html lang="vi">
      <body
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 24px",
          textAlign: "center",
          background: "radial-gradient(circle at 50% 0%, #1e1e38 0%, #0d0d15 45%, #050508 100%)",
          color: "#f1f5f9",
          fontFamily: '"Google Sans Text", "Google Sans", Arial, sans-serif',
          margin: 0,
        }}
      >
        {/* SVG viết thẳng ở đây chứ không dùng <NovaLogo>: file này là lớp cuối
            cùng còn đứng được khi mọi thứ khác đã sập, nên nó không nên phụ
            thuộc vào bất cứ component nào của app. Nếu chính component logo là
            thứ gây lỗi thì import nó vào đây là mất luôn cả trang lỗi. */}
        <svg width="56" height="56" viewBox="0 0 24 24" style={{ borderRadius: "25%" }}>
          <defs>
            <linearGradient id="nova-global-error-upper" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#3b82f6" />
            </linearGradient>
            <linearGradient id="nova-global-error-lower" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#c084fc" />
              <stop offset="100%" stopColor="#818cf8" />
            </linearGradient>
          </defs>
          <rect width="24" height="24" rx="6" fill="#000" />
          <path d="M15 3 L6 13.2 L15 13.2 Z" fill="url(#nova-global-error-upper)" />
          <path d="M9.5 21 L18 10.8 L9.5 10.8 Z" fill="url(#nova-global-error-lower)" />
        </svg>

        <h1 style={{ marginTop: 24, fontSize: 20, fontWeight: 500 }}>
          NovaChat đang gặp sự cố
        </h1>

        <p
          style={{
            marginTop: 8,
            maxWidth: 420,
            fontSize: 15,
            lineHeight: 1.6,
            color: "#94a3b8",
          }}
        >
          Ứng dụng không tải được. Thử lại giúp trong giây lát.
        </p>

        <button
          onClick={() => unstable_retry()}
          style={{
            marginTop: 28,
            borderRadius: 9999,
            border: "none",
            padding: "10px 20px",
            fontSize: 14,
            fontWeight: 500,
            color: "#fff",
            cursor: "pointer",
            backgroundImage: "linear-gradient(to top right, #a855f7, #3b82f6)",
          }}
        >
          Tải lại
        </button>

        {error.digest && (
          <p
            style={{
              marginTop: 24,
              fontFamily: "monospace",
              fontSize: 12,
              color: "#64748b",
            }}
          >
            Mã lỗi: {error.digest}
          </p>
        )}
      </body>
    </html>
  );
}
