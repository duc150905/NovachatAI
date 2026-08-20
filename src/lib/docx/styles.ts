import type { IStylesOptions } from "docx";

/**
 * Kiểu chữ và khoảng cách cho tệp .docx xuất ra.
 *
 * Vì sao cần khai hết ra đây thay vì để Word tự lo: một tệp docx sinh bằng thư
 * viện mà KHÔNG khai style thì không có lấy một thẻ `<w:spacing>` nào. Bản xuất
 * đầu tiên có 280 đoạn văn dính liền nhau, không cỡ chữ, và đọc rất tức mắt —
 * "hơi chật" là nguyên văn nhận xét của người dùng thật. Word không tự thêm
 * khoảng thở; nó chỉ hiện đúng những gì tệp nói.
 */

/** Đoạn văn code. Dùng `style` chứ không chỉ đặt font trên từng run — xem dưới. */
export const CODE_STYLE_ID = "NcCode";

/** Nhãn "Người dùng:" / "NovaChat:" mở đầu mỗi lượt nói. */
export const ROLE_STYLE_ID = "NcRole";

// Đơn vị của docx: cỡ chữ tính bằng NỬA điểm (22 = 11pt), khoảng cách tính bằng
// twip (240 twip = 12pt = 1 dòng). Ghi ra đây vì các con số bên dưới nhìn vô
// nghĩa nếu không biết quy ước này.
const PT = (points: number) => points * 20;

export const DOCX_STYLES: IStylesOptions = {
  default: {
    document: {
      run: {
        // Calibri 11pt là mặc định của chính Word, nên tệp mở ra trông như một
        // tài liệu người ta tự tạo chứ không như thứ máy sinh. Google Docs
        // không có Calibri nhưng thay thế êm, không vỡ chữ tiếng Việt.
        font: "Calibri",
        size: 22,
      },
      paragraph: {
        // 1.15 dòng và 8pt dưới mỗi đoạn — cũng là mặc định của Word. Đây là
        // thứ tạo ra toàn bộ khoảng thở mà bản xuất đầu tiên thiếu.
        spacing: { line: 276, after: PT(8) },
      },
    },
  },

  paragraphStyles: [
    {
      id: "Title",
      name: "Title",
      basedOn: "Normal",
      next: "Normal",
      quickFormat: true,
      run: { size: 40, bold: true },
      paragraph: { spacing: { after: PT(4) } },
    },
    {
      id: "Heading1",
      name: "Heading 1",
      basedOn: "Normal",
      next: "Normal",
      quickFormat: true,
      run: { size: 30, bold: true },
      paragraph: { spacing: { before: PT(16), after: PT(6) } },
    },
    {
      id: "Heading2",
      name: "Heading 2",
      basedOn: "Normal",
      next: "Normal",
      quickFormat: true,
      run: { size: 26, bold: true },
      paragraph: { spacing: { before: PT(14), after: PT(6) } },
    },
    {
      id: "Heading3",
      name: "Heading 3",
      basedOn: "Normal",
      next: "Normal",
      quickFormat: true,
      run: { size: 24, bold: true },
      paragraph: { spacing: { before: PT(12), after: PT(4) } },
    },
    {
      id: "Heading4",
      name: "Heading 4",
      basedOn: "Normal",
      next: "Normal",
      quickFormat: true,
      run: { size: 22, bold: true },
      paragraph: { spacing: { before: PT(10), after: PT(4) } },
    },
    {
      id: ROLE_STYLE_ID,
      name: "NovaChat role label",
      basedOn: "Normal",
      next: "Normal",
      run: { bold: true },
      // Khoảng trống PHÍA TRÊN mới là thứ tách hai lượt nói ra khỏi nhau. Đặt
      // ở dưới thì nhãn bị đẩy xa khỏi chính câu nói của nó.
      paragraph: { spacing: { before: PT(18), after: PT(4) } },
    },
    {
      id: CODE_STYLE_ID,
      name: "NovaChat code",
      basedOn: "Normal",
      next: "Normal",
      run: { font: "Courier New", size: 20 },
      // Khoảng cách dưới = 0 và dòng đơn: mỗi DÒNG mã là một đoạn văn riêng
      // (Word không có khái niệm khối code), nên nếu để 8pt mặc định thì cả
      // khối mã bị giãn đôi và không còn ra hình khối mã nữa.
      paragraph: { spacing: { line: 240, after: 0 } },
    },
  ],
};
