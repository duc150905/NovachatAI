import { StyleSheet } from "@react-pdf/renderer";
import { PDF_FONT_FAMILY, PDF_MONO_FONT_FAMILY } from "./fonts";

/**
 * Một bảng style duy nhất cho cả khung tài liệu lẫn phần dựng markdown. Để hai
 * bên tự khai style riêng thì cỡ chữ và khoảng cách sẽ lệch nhau dần mà không ai
 * nhận ra, vì chúng nằm ở hai file khác nhau.
 */
export const pdfStyles = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 11,
    lineHeight: 1.5,
    paddingTop: 48,
    paddingBottom: 56,
    paddingHorizontal: 48,
    color: "#1f1f1f",
  },
  // marginBottom được đo thực nghiệm: bản cũ (4) khiến ngày bắt đầu TRƯỚC khi
  // tiêu đề kết thúc — chồng lên 9.5pt (đo bằng bbox thật trong PDF xuất ra,
  // không đoán). 22 cho khoảng hở ~8.5pt giữa đáy tiêu đề và đỉnh dòng ngày.
  docTitle: { fontSize: 22, fontWeight: "bold", marginBottom: 22 },
  docDate: { fontSize: 10, color: "#666666", marginBottom: 20 },
  turn: { marginBottom: 14 },
  roleLabel: { fontSize: 10, fontWeight: "bold", color: "#555555", marginBottom: 4 },
  rule: { borderBottomWidth: 1, borderBottomColor: "#dddddd", marginTop: 14, marginBottom: 4 },
  paragraph: { marginBottom: 8 },
  heading1: { fontSize: 17, fontWeight: "bold", marginTop: 10, marginBottom: 6 },
  heading2: { fontSize: 14, fontWeight: "bold", marginTop: 10, marginBottom: 5 },
  heading3: { fontSize: 12, fontWeight: "bold", marginTop: 8, marginBottom: 4 },
  listItem: { flexDirection: "row", marginBottom: 3 },
  listBullet: { width: 16 },
  listContent: { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
  codeBlock: {
    backgroundColor: "#f4f4f5",
    padding: 8,
    marginBottom: 8,
    fontSize: 9.5,
    lineHeight: 1.4,
    // Màn hình dùng font-mono cho code (chat-message.tsx); không đặt gì ở đây
    // thì code kế thừa PDF_FONT_FAMILY vốn là font chữ thường.
    // KHÔNG dùng "Courier" dù nó dựng sẵn trong PDF và khỏi kèm file: Courier
    // không có ký tự tiếng Việt, mà comment trong code hầu hết là tiếng Việt —
    // đã thử và ra rác thấy rõ bằng mắt. Xem fonts.ts.
    fontFamily: PDF_MONO_FONT_FAMILY,
    // Cùng lý do với code nội dòng (markdown-to-pdf.tsx): họ font này không có
    // bản nghiêng, và react-pdf ném lỗi làm hỏng cả bản xuất thay vì rơi về bản
    // thường. Khối code không nằm trong cụm nghiêng được như code nội dòng, nên
    // đây là rào chắn phòng xa — nhưng nó rẻ, còn cái giá của việc thiếu nó là
    // không xuất được PDF.
    fontStyle: "normal",
  },
  blockquote: {
    borderLeftWidth: 3,
    borderLeftColor: "#cccccc",
    paddingLeft: 10,
    marginBottom: 8,
    color: "#444444",
  },
  table: { marginBottom: 8, borderTopWidth: 1, borderTopColor: "#dddddd" },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#dddddd" },
  tableCell: { flexGrow: 1, flexShrink: 1, flexBasis: 0, padding: 5, fontSize: 10 },
  tableHeaderCell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    padding: 5,
    fontSize: 10,
    fontWeight: "bold",
    backgroundColor: "#f4f4f5",
  },
  image: { marginBottom: 8, maxWidth: 420 },
  placeholder: { fontSize: 9.5, fontStyle: "italic", color: "#777777", marginBottom: 8 },
});
