import fs from "node:fs";
import path from "node:path";
import type { CharacterSet } from "docx";
import { logError } from "../error-log";

/**
 * Nhúng font thân bài vào chính tệp .docx.
 *
 * VÌ SAO CẦN: bản Word trước đây khai font "Calibri" và dừng ở đó. Docx chỉ ghi
 * TÊN font, không mang theo chữ — nên tệp trông ra sao là tuỳ máy người mở.
 * Máy có Calibri thì được một font thân chữ thấp, nhìn nhỏ hơn hẳn bản PDF ở
 * cùng cỡ điểm; máy không có Calibri (macOS, LibreOffice, phần lớn máy Linux)
 * thì Word thay bằng bất cứ thứ gì nó tìm được. Nhận xét của người dùng thật:
 * "trong word nhìn nhỏ với font chữ nhìn xấu quá".
 *
 * Nhúng font thì Word dựng đúng bộ chữ mà bản PDF đang dùng, trên mọi máy.
 *
 * CHỈ NHÚNG FONT THÂN BÀI, KHÔNG nhúng font mã. Bốn kiểu Be Vietnam Pro cộng
 * lại khoảng 548 KB; hai kiểu Noto Sans Mono là 1,2 MB — gấp đôi phần còn lại
 * của cả tệp, chỉ để đổi dáng những khối mã. Mã vẫn dùng một font đẳng khoảng
 * có sẵn ở mọi nơi.
 *
 * Google Docs BỎ QUA font nhúng và tự thay bằng font của nó. Không sửa được từ
 * phía tệp, và cũng không đáng đánh đổi: chỗ người dùng thật sự mở tệp là Word.
 */

/** Tên font ghi trong tệp. Phải khớp với tên khai trong styles.ts. */
export const DOCX_BODY_FONT = "Be Vietnam Pro";

/**
 * Font đẳng khoảng cho khối mã — KHÔNG nhúng, xem lý do dung lượng ở trên.
 *
 * Courier New thay vì một font đẹp hơn vì nó là thứ chắc chắn có mặt ở mọi nơi.
 * Một cái tên không tồn tại trên máy người mở thì Word thay bằng font thường,
 * và khối mã mất luôn tính đẳng khoảng — tức là mất đúng thứ khiến nó là khối mã.
 */
export const DOCX_MONO_FONT = "Courier New";

type EmbeddedFont = {
  name: string;
  data: Buffer;
  characterSet?: (typeof CharacterSet)[keyof typeof CharacterSet];
};

/**
 * Đọc từ `public/fonts` lúc chạy — CÙNG thư mục mà bản PDF dùng, cố ý không
 * nhân đôi tệp font.
 *
 * Đọc hỏng thì trả mảng RỖNG chứ không ném lỗi: mất font là tệp xấu đi, còn ném
 * lỗi là người dùng không tải được tệp nào cả. Word sẽ lui về font mặc định của
 * nó, đúng như hành vi trước khi có tệp này.
 */
export function loadDocxFonts(): EmbeddedFont[] {
  const dir = path.join(process.cwd(), "public", "fonts");
  const faces = [
    "BeVietnamPro-Regular.ttf",
    "BeVietnamPro-Bold.ttf",
    "BeVietnamPro-Italic.ttf",
    "BeVietnamPro-BoldItalic.ttf",
  ];

  try {
    return faces.map((file) => ({
      name: DOCX_BODY_FONT,
      data: fs.readFileSync(path.join(dir, file)),
    }));
  } catch (error) {
    // `void` chứ không `await`: hàm này đồng bộ và mọi chỗ gọi đều đang dựng
    // tài liệu. logError không bao giờ ném, nên promise thả nổi ở đây không tạo
    // ra unhandled rejection nào.
    void logError("docx/nạp font", error);
    return [];
  }
}
