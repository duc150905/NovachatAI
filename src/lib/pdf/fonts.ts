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
/**
 * LỖI ĐÃ BIẾT, KHÔNG SỬA: bảng ToUnicode của PDF xuất ra làm sai một số ký tự
 * tiếng Việt khi COPY chữ ra ngoài — ví dụ "Phú Thọ" copy ra "Phú Tho" (mất
 * dấu hỏi ở "Thọ"), và trong một file thật "NovaChat" copy ra "NọvaChat".
 * HIỂN THỊ VẪN ĐÚNG — glyph vẽ ra đúng 100%, chỉ bảng ánh xạ glyph-ID → Unicode
 * dùng khi copy bị lỗi với một số glyph ghép (composite).
 *
 * Đã điều tra và loại trừ trước khi dừng lại:
 *   - Đổi sang bản font KHÔNG hint (unhinted) → lỗi y hệt, không phải do hint.
 *   - Chuẩn hoá chuỗi về NFD trước khi render → lỗi NẶNG HƠN, không phải hướng đúng.
 *   - Mọi glyph tiếng Việt đều là composite, kể cả những glyph không hề bị
 *     lỗi — nên không có quy luật "composite thì lỗi" để mà tránh.
 *   - `@react-pdf/renderer@4.6.1` là bản mới nhất tại thời điểm điều tra.
 * Kết luận: đây là lỗi ở bước subset hoá font của bản thân thư viện, phụ
 * thuộc vào ĐÚNG những glyph nào một tài liệu cụ thể dùng tới — nên không
 * đoán trước được văn bản nào sẽ dính. ĐỪNG đổi font, đừng điều tra lại theo
 * các hướng đã loại trừ ở trên. Nếu sau này có thời gian, hướng chưa thử là tự
 * subset hoá font thủ công (bỏ qua bước subset của react-pdf), nhưng đó là
 * việc lớn, ngoài phạm vi một lần sửa lỗi.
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
