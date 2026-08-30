import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
// CSS của KaTeX. Nạp toàn cục vì chỗ hiển thị công thức nằm trong danh sách tin
// nhắn được dựng lại liên tục lúc stream — nạp theo component thì mỗi lần dựng
// lại là một lần chèn style.
import "katex/dist/katex.min.css";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import Script from "next/script";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import GlobalErrorReporter from "@/components/global-error-reporter";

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
        {/* Gắn class giao diện TRƯỚC khung hình đầu tiên. Next đặt script
            `beforeInteractive` vào <head>, nên nó chạy xong trước khi trình
            duyệt dựng tới phần thân — không có khoảnh khắc nào trang được vẽ
            bằng bảng màu sai. Làm việc này trong một effect thì luôn muộn: mọi
            effect đều chạy sau khung hình đầu tiên.

            Dùng <Script> của Next chứ không phải thẻ <script> trần. Thẻ trần
            cũng chạy đúng, nhưng React 19 cảnh báo "Encountered a script tag
            while rendering React component" ở mọi lần tải trang trong dev —
            đúng về mặt kỹ thuật (React không chạy script khi render ở client)
            nhưng vô hại ở đây, vì thứ cần chạy là HTML server gửi xuống. Đổi
            sang <Script> vừa hết cảnh báo vừa được đưa lên <head>, tức còn
            sớm hơn.

            `suppressHydrationWarning` trên <html> ở trên là BẮT BUỘC vì chỗ
            này: script sửa class của <html> trước khi React kịp hydrate, nên
            HTML server gửi xuống và DOM lúc hydrate cố tình khác nhau. */}
        <Script id="theme-init" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* Bắt lỗi ném ra ngoài mọi khối catch và promise bị từ chối không ai
            bắt. Chúng KHÔNG đi qua ranh giới lỗi của React — React chỉ bắt lỗi
            trong lúc render — nên nếu không có dòng này, một lỗi trong event
            handler chỉ tồn tại trong console của đúng người gặp phải. */}
        <GlobalErrorReporter />
        {children}
      </body>
    </html>
  );
}
