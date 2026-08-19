import path from "node:path";
import { Font } from "@react-pdf/renderer";

export const PDF_FONT_FAMILY = "NotoSans";

let registered = false;

/**
 * Nạp font cho bản PDF. Gọi được nhiều lần — cờ `registered` chặn việc đăng ký
 * lại, vì route handler chạy lại ở mỗi request nhưng module thì được dùng lại
 * giữa các request trong cùng một tiến trình.
 *
 * Font đặt trong `public/` chứ không phải cạnh file này: thư mục public luôn
 * được deploy, còn file đọc bằng `fs` từ chỗ khác thì phụ thuộc vào cơ chế lần
 * vết tệp của Next — chạy tốt ở máy rồi 404 trên Vercel là lỗi kinh điển.
 *
 * Phải đủ bốn file, mỗi kiểu chữ một file. Bản variable của Noto Sans đã được thử
 * và KHÔNG dùng được: react-pdf vẽ ra instance mặc định thay vì đọc trục weight,
 * nên chữ đậm ra y hệt chữ thường. Đừng gộp lại thành hai file để tiết kiệm.
 */
export function registerPdfFonts() {
  if (registered) return;

  const dir = path.join(process.cwd(), "public", "fonts");

  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: path.join(dir, "NotoSans-Regular.ttf"), fontWeight: "normal", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Bold.ttf"), fontWeight: "bold", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Italic.ttf"), fontWeight: "normal", fontStyle: "italic" },
      { src: path.join(dir, "NotoSans-BoldItalic.ttf"), fontWeight: "bold", fontStyle: "italic" },
    ],
  });

  registered = true;
}
