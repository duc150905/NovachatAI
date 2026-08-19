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
 * Cùng một file được đăng ký hai lần với fontWeight khác nhau: Noto Sans chỉ còn
 * bản variable, nên chữ đậm phải lấy từ trục weight bên trong file đứng thẳng chứ
 * không có file đậm riêng. File nghiêng thì vẫn tách riêng nên chắc chắn chạy.
 *
 * CHƯA kiểm chứng: react-pdf có thật sự chọn được instance đậm trong variable font
 * hay không. Bước kiểm ở cuối task này tồn tại để trả lời đúng câu đó.
 */
export function registerPdfFonts() {
  if (registered) return;

  const dir = path.join(process.cwd(), "public", "fonts");

  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: path.join(dir, "NotoSans-Variable.ttf"), fontWeight: "normal", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Variable.ttf"), fontWeight: "bold", fontStyle: "normal" },
      { src: path.join(dir, "NotoSans-Italic-Variable.ttf"), fontWeight: "normal", fontStyle: "italic" },
      { src: path.join(dir, "NotoSans-Italic-Variable.ttf"), fontWeight: "bold", fontStyle: "italic" },
    ],
  });

  registered = true;
}
