import path from "node:path";
import { Font } from "@react-pdf/renderer";

export const PDF_FONT_FAMILY = "BeVietnamPro";
export const PDF_MONO_FONT_FAMILY = "NotoSansMono";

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
 * Phải đủ bốn file cho font chữ thường, mỗi kiểu một file. Bản variable đã được
 * thử và KHÔNG dùng được: react-pdf vẽ ra instance mặc định thay vì đọc trục
 * weight, nên chữ đậm ra y hệt chữ thường. Đừng gộp lại cho gọn.
 *
 * VÌ SAO LÀ Be Vietnam Pro CHỨ KHÔNG PHẢI Noto Sans — đây là phần dễ bị "dọn
 * dẹp" nhất, nên đọc trước khi đổi:
 *
 * Noto Sans đã được dùng và phải bỏ. Với font đó, bảng ToUnicode trong PDF xuất
 * ra ánh xạ SAI: hiển thị đúng 100%, nhưng COPY chữ ra thì mọi ký tự mang dấu
 * nặng bị mất dấu — "chọn" → "chon", "Phú Thọ" → "Phú Tho", "Định" → "Đinh",
 * "trị" → "tri" — và ở chiều ngược lại có file thật cho ra "NovaChat" → "NọvaChat".
 * Ctrl+F trong PDF cũng hỏng theo. Đã đo bằng cách render rồi trích chữ ra so
 * với chuỗi nguồn.
 *
 * Đã loại trừ, đừng thử lại: bản unhinted (y hệt), chuẩn hoá NFD (nặng hơn),
 * làm phẳng toàn bộ glyph ghép bằng fontTools (y hệt — 1621 glyph, không đổi gì),
 * và nâng cấp thư viện (4.6.1 đã là mới nhất).
 *
 * Thứ CÓ tác dụng là đổi font. Cùng một phép thử, cùng một chuỗi:
 * Be Vietnam Pro và Noto Sans Mono đều copy ra khớp 100%, chỉ Noto Sans hỏng.
 * Nên đây là lỗi phụ thuộc từng font, không phải giới hạn của react-pdf.
 *
 * Hệ quả: nếu sau này đổi sang font khác, PHẢI kiểm lại vòng copy — render một
 * trang có "chọn / Phú Thọ / Nam Định / trị / sử dụng", trích chữ ra và so với
 * chuỗi nguồn. Nhìn bằng mắt KHÔNG phát hiện được lỗi này.
 */
export function registerPdfFonts() {
  if (registered) return;

  const dir = path.join(process.cwd(), "public", "fonts");

  Font.register({
    family: PDF_FONT_FAMILY,
    fonts: [
      { src: path.join(dir, "BeVietnamPro-Regular.ttf"), fontWeight: "normal", fontStyle: "normal" },
      { src: path.join(dir, "BeVietnamPro-Bold.ttf"), fontWeight: "bold", fontStyle: "normal" },
      { src: path.join(dir, "BeVietnamPro-Italic.ttf"), fontWeight: "normal", fontStyle: "italic" },
      { src: path.join(dir, "BeVietnamPro-BoldItalic.ttf"), fontWeight: "bold", fontStyle: "italic" },
    ],
  });

  // Font đơn cách riêng cho khối code và code nội dòng. KHÔNG dùng "Courier"
  // (một trong 14 font dựng sẵn của PDF) dù nó khỏi phải kèm file: Courier và
  // Helvetica không có ký tự tiếng Việt, mà comment trong code người dùng gửi
  // lên hầu hết là tiếng Việt. Đã thử và hỏng thấy rõ bằng mắt — dòng
  // "// Chọn phần tử cuối làm pivot" vẽ ra thành "// Chḥ phş tí cuǸ làm pivot".
  //
  // Đăng ký cả Bold: code nội dòng nằm trong một tiêu đề hoặc đoạn in đậm sẽ
  // xin fontWeight bold, và nếu họ font này không có bản đậm thì react-pdf lặng
  // lẽ rơi về Helvetica — tức quay lại đúng lỗi trên.
  Font.register({
    family: PDF_MONO_FONT_FAMILY,
    fonts: [
      { src: path.join(dir, "NotoSansMono-Regular.ttf"), fontWeight: "normal" },
      { src: path.join(dir, "NotoSansMono-Bold.ttf"), fontWeight: "bold" },
    ],
  });

  // Hyphenation. Mặc định (không đăng ký callback) react-pdf KHÔNG "không làm
  // gì" như dễ tưởng: @react-pdf/textkit dùng gói `hyphen` với mẫu tiếng Anh
  // để tách mọi "từ" thành âm tiết, rồi chèn dấu "-" THẬT vào chỗ ngắt dòng —
  // kể cả khi "từ" đó là một token JSON. Đó là lý do một khối JSON từng xuất ra
  // thành `{"-` rồi mới xuống dòng: copy ra là JSON sai cú pháp.
  //
  // Nhưng tắt hẳn (trả về nguyên từ, không tách) thì lại hỏng kiểu khác, đã đo:
  // một URL dài không có khoảng trắng trong văn xuôi không còn chỗ nào để ngắt,
  // nên nó chạy thẳng ra ngoài mép giấy và phần đuôi BỊ MẤT — x1 = 596.6pt trên
  // trang A4 rộng 595.3pt.
  //
  // Nên đây là chọn giữa hai cái dở, và mất chữ nặng hơn một ký tự thừa: chỉ
  // tách những "từ" dài quá mức, đủ để chúng luôn ngắt được, và để yên mọi từ
  // bình thường. Hệ quả phải biết: một URL rất dài khi copy ra sẽ dính thêm dấu
  // "-" ở chỗ ngắt dòng.
  //
  // Ngưỡng 40: bề ngang nội dung là 595.28 - 48*2 = 499.28pt (styles.ts), cỡ chữ
  // thân bài 11pt, Be Vietnam Pro là font tỷ lệ với bề rộng trung bình khoảng
  // nửa em, tức ~5.5pt mỗi ký tự → khoảng 90 ký tự mỗi dòng. Cắt ở 40 nên mỗi
  // mảnh vẫn thừa chỗ kể cả khi nó bắt đầu ở giữa dòng.
  //
  // Khối code KHÔNG bị ảnh hưởng: text của nó đã được bẻ sẵn thành dòng ngắn
  // hơn ngân sách (xem wrapCodeText trong markdown-to-pdf.tsx), nên không dòng
  // nào cần ngắt và callback này không được dùng tới — không có dấu "-" nào.
  const MAX_UNBREAKABLE_WORD = 40;
  Font.registerHyphenationCallback((word) =>
    word.length > MAX_UNBREAKABLE_WORD
      ? (word.match(new RegExp(`.{1,${MAX_UNBREAKABLE_WORD}}`, "g")) ?? [word])
      : [word]
  );

  registered = true;
}
