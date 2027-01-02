import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
// CSS của KaTeX. Nạp toàn cục vì chỗ hiển thị công thức nằm trong danh sách tin
// nhắn được dựng lại liên tục lúc stream — nạp theo component thì mỗi lần dựng
// lại là một lần chèn style.
import "katex/dist/katex.min.css";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import { headers } from "next/headers";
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

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Đọc header còn có một việc nữa: nó buộc mọi trang dựng theo từng request. Trang
  // dựng sẵn lúc build không có nonce, nên CSP chặn hết script của nó. Xem `@/lib/csp`.
  const nonce = (await headers()).get("content-security-policy")?.match(/'nonce-([^']+)'/)?.[1];

  return (
    <html
      lang="vi"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {/* Gắn class giao diện TRƯỚC khung hình đầu tiên: trình duyệt chạy script này
            xong mới dựng tiếp phần thân. Làm trong một effect thì luôn muộn, trang sẽ
            nháy một lần bằng bảng màu sai.

            KHÔNG dùng <Script> của Next: nó không cho đặt `suppressHydrationWarning`.
            Trình duyệt giấu `nonce` khỏi DOM, nên thiếu thuộc tính đó thì React cảnh báo
            lệch HTML ở mọi lần tải trang lúc dev.

            `suppressHydrationWarning` trên <html> cũng BẮT BUỘC: script sửa class của
            <html> trước khi React kịp hydrate. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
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
