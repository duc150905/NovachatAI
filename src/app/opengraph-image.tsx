import { ImageResponse } from "next/og";

/**
 * Ảnh xem trước khi dán link vào LinkedIn, Facebook, Zalo, Slack...
 *
 * Sinh bằng `ImageResponse` thay vì nhét một file .png vào repo: màu và chữ ở
 * đây lấy đúng bảng màu của trang chủ, nên sửa một chỗ là hai chỗ khớp nhau,
 * không phải mở Figma xuất ảnh lại.
 *
 * Ảnh này được Next tự gắn vào cả `og:image` lẫn `twitter:image` — layout.tsx
 * CỐ TÌNH không khai `openGraph.images`, vì khai tay sẽ ghi đè file này.
 *
 * Lưu ý khi sửa: `ImageResponse` chạy trên Satori, không phải trình duyệt. Chỉ
 * có flexbox, mọi thẻ có nhiều con PHẢI đặt `display: "flex"` tường minh, và
 * không dùng được Tailwind hay biến CSS của project.
 */

export const alt = "NovaChat AI — Trợ lý AI trò chuyện, xây trên Next.js và Gemini";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          backgroundColor: "#050505",
          backgroundImage:
            "radial-gradient(circle at 80% 20%, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0) 55%)",
          fontFamily: "sans-serif",
        }}
      >
        {/* Logo + tên thương hiệu */}
        <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
          {/* SVG dựng bằng path, KHÔNG phải chữ hay ký tự. Trước đây ô này là
              chữ "N" vì Satori tải font theo từng ký tự và một glyph trang trí
              như ✦ làm build in ra "Failed to load dynamic font" rồi ô logo hiện
              thành hình vuông rỗng. Path thì không cần font nào cả, nên vấn đề
              đó biến mất — và ảnh xem trước dùng đúng dấu hiệu nhận diện thật
              thay vì một chữ cái đứng thay. */}
          <svg width="88" height="88" viewBox="0 0 24 24">
            <defs>
              <linearGradient id="og-upper" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#6b6b6b" />
                <stop offset="100%" stopColor="#f5f5f5" />
              </linearGradient>
              <linearGradient id="og-lower" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#cfcfcf" />
                <stop offset="100%" stopColor="#ffffff" />
              </linearGradient>
            </defs>
            <rect width="24" height="24" rx="6" fill="#000" />
            <rect x="0.25" y="0.25" width="23.5" height="23.5" rx="5.75" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="0.5" />
            <path d="M15 3 L6 13.2 L15 13.2 Z" fill="url(#og-upper)" />
            <path d="M9.5 21 L18 10.8 L9.5 10.8 Z" fill="url(#og-lower)" />
          </svg>
          <div
            style={{
              display: "flex",
              fontSize: "44px",
              fontWeight: 700,
              color: "#e5e5e5",
              letterSpacing: "-0.5px",
            }}
          >
            NovaChat AI
          </div>
        </div>

        {/* Câu giới thiệu chính */}
        <div
          style={{
            display: "flex",
            marginTop: "56px",
            fontSize: "76px",
            fontWeight: 800,
            color: "#ffffff",
            lineHeight: 1.15,
            letterSpacing: "-2px",
          }}
        >
          Trò chuyện thông minh
        </div>

        <div
          style={{
            display: "flex",
            marginTop: "28px",
            fontSize: "34px",
            color: "#a3a3a3",
            lineHeight: 1.4,
          }}
        >
          Streaming tức thì · Gemini · Next.js · Supabase
        </div>

        {/* Ghi công tác giả, đúng như footer trang chủ */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "18px",
            marginTop: "auto",
            fontSize: "28px",
            color: "#737373",
          }}
        >
          <div
            style={{
              display: "flex",
              width: "6px",
              height: "36px",
              borderRadius: "3px",
              backgroundColor: "#ffffff",
            }}
          />
          <div style={{ display: "flex" }}>
            Lê Phỉ Minh Đức · github.com/duc150905
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
