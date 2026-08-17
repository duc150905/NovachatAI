import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const SITE_NAME = "NovaChat AI";
const SITE_TITLE = "NovaChat AI — Trợ lý thông minh";
const SITE_DESCRIPTION =
  "Ứng dụng trò chuyện thế hệ mới tích hợp trí tuệ nhân tạo, xây dựng trên Next.js và Gemini.";

/**
 * Địa chỉ công khai của site, cần cho `metadataBase`: các thẻ Open Graph phải
 * mang URL tuyệt đối, và một đường dẫn tương đối mà không có metadataBase sẽ làm
 * build hỏng.
 *
 * Ưu tiên NEXT_PUBLIC_SITE_URL để còn dùng được domain riêng. Không đặt biến đó
 * thì lấy domain production mà Vercel tự cấp (VERCEL_PROJECT_PRODUCTION_URL —
 * không kèm scheme). Cuối cùng mới về localhost, để `npm run build` ở máy không
 * cần env nào cả.
 */
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: "Lê Phỉ Minh Đức", url: "https://github.com/duc150905" }],
  creator: "Lê Phỉ Minh Đức",
  // Ảnh OG không khai ở đây: file `opengraph-image.tsx` cạnh layout này được
  // Next tự gắn vào cả openGraph và twitter. Khai thêm bằng tay sẽ ghi đè nó.
  openGraph: {
    type: "website",
    locale: "vi_VN",
    url: siteUrl,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>{children}</body>
    </html>
  );
}
