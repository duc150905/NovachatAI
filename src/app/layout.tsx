import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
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
    url: SITE_URL,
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
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {/* Gắn class giao diện TRƯỚC khung hình đầu tiên. Phải nằm ngay đầu
            <body> và phải là script nội tuyến: trình duyệt chạy nó xong mới
            dựng tiếp phần còn lại, nên không có khoảnh khắc nào trang được vẽ
            bằng bảng màu sai. Đặt trong một component React thay vào đó thì
            luôn muộn — mọi effect đều chạy sau khung hình đầu tiên.

            `suppressHydrationWarning` trên <html> ở trên là BẮT BUỘC vì chỗ
            này: script sửa class của <html> trước khi React kịp hydrate, nên
            HTML server gửi xuống và DOM lúc hydrate cố tình khác nhau. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
