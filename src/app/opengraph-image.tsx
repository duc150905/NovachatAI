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
          backgroundColor: "#0d0d15",
          backgroundImage:
            "linear-gradient(135deg, #1e1e38 0%, #0d0d15 45%, #050508 100%)",
          fontFamily: "sans-serif",
        }}
      >
        {/* Logo + tên thương hiệu */}
        <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "88px",
              height: "88px",
              borderRadius: "22px",
              backgroundImage: "linear-gradient(135deg, #8B5CF6 0%, #3B82F6 100%)",
              fontSize: "52px",
              fontWeight: 800,
              color: "#ffffff",
            }}
          >
            {/* Chữ "N" chứ KHÔNG phải ký tự trang trí như ✦: Satori phải tải font
                theo từng ký tự, và với glyph ngoài bảng chữ thường thì lần tải đó
                thất bại (build in ra "Failed to load dynamic font") rồi ô logo
                hiện thành hình vuông rỗng. */}
            N
          </div>
          <div
            style={{
              display: "flex",
              fontSize: "44px",
              fontWeight: 700,
              color: "#e2e8f0",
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
            color: "#94a3b8",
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
            color: "#64748b",
          }}
        >
          <div
            style={{
              display: "flex",
              width: "6px",
              height: "36px",
              borderRadius: "3px",
              backgroundImage: "linear-gradient(180deg, #8B5CF6 0%, #3B82F6 100%)",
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
