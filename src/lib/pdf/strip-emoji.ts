/**
 * Bỏ emoji/pictograph khỏi chữ trước khi đưa vào PDF.
 *
 * Noto Sans (font duy nhất được nhúng, xem `fonts.ts`) không có glyph emoji.
 * Khi gặp một codepoint nó không phủ, react-pdf âm thầm rơi về Helvetica —
 * font đó cũng không có glyph emoji, nên kết quả là ô vuông/ký tự rác kiểu
 * `1. =Í Miền Bắc` thay vì `1. 🇻🇳 Miền Bắc`. Đây là lựa chọn ít tệ nhất trong
 * ba hướng đã cân nhắc:
 *   1. Giữ nguyên → ra chữ rác như trên, tệ hơn bỏ hẳn.
 *   2. Dùng `Font.registerEmojiSource` của react-pdf → tải ảnh emoji qua mạng
 *      NGAY LÚC RENDER PDF (mỗi request một lần tải), thêm một phụ thuộc mạng
 *      và độ trễ vào một route vốn đã tốn thời gian dựng buffer trong bộ nhớ.
 *   3. Bỏ hẳn emoji → mất phần trang trí, nhưng câu trả lời của Gemini không
 *      bao giờ dùng emoji để mang nghĩa (không phải kiểu "✅ = đạt, ❌ = trượt"
 *      không có chữ đi kèm) — luôn có chữ tiếng Việt song song, nên bỏ emoji
 *      không làm mất thông tin, chỉ mất phần trang trí.
 * Chọn (3).
 *
 * Dải mã: pictograph chính (U+1F300–U+1FAFF), khối biểu tượng/mạt chược/domino
 * (U+1F000–U+1F2FF — dải này đã bao trùm luôn cờ quốc gia U+1F1E6–U+1F1FF nên
 * không cần liệt kê riêng), ký hiệu linh tinh & dingbats (U+2600–U+27BF), bộ
 * chọn kiểu hiển thị U+FE0F (variation selector, ép icon hiện dạng màu thay vì
 * chữ) và zero-width joiner U+200D (ghép nhiều emoji, ví dụ cờ ghép gia đình).
 */
const EMOJI_PATTERN = /[\u{1F300}-\u{1FAFF}\u{1F000}-\u{1F2FF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu;

export function stripEmoji(text: string): string {
  // Xoá emoji trước rồi mới dồn khoảng trắng: một emoji đứng giữa hai khoảng
  // trắng (`... 🇻🇳 Miền ...`) sau khi xoá sẽ để lại hai dấu cách liền nhau
  // (`...  Miền...`), lộ ra ngay giữa câu nếu không dồn lại.
  return text.replace(EMOJI_PATTERN, "").replace(/ {2,}/g, " ");
}
