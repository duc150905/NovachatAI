/**
 * Câu hỏi này là về CẢ tệp, hay về một chỗ nào đó trong tệp?
 *
 * Tìm đoạn vô dụng với "tóm tắt file này": không đoạn nào giống câu đó cả, và tám
 * đoạn rời rạc không tóm được một chương sách. Những câu như vậy giữ cách cũ: đọc
 * từ đầu tệp tới khi hết chỗ, kèm ghi chú đã đọc tới trang mấy.
 *
 * Đoán theo từ ngữ, cùng kiểu với `needs-web-search.ts`, nên sẽ có lúc sai. Sai
 * phía nào model cũng được dặn là nó chỉ thấy một phần của tệp.
 */
const word = (pattern: string) => new RegExp(`(?<![\\p{L}\\d])(?:${pattern})(?![\\p{L}\\d])`, "iu");

const FILE = "(?:tệp|file|tài liệu|văn bản|slide|bài|sách|tep|tai lieu|document|pdf)";
const WHOLE = [
  word("tóm tắt|tóm lược|tóm gọn|tom tat|tổng quan|khái quát|đại ý"),
  word("nội dung chính|noi dung chinh|(?:các |những )?ý chính|y chinh|điểm chính"),
  word(`${FILE}(?: \\p{L}+)? (?:nói|viết|noi|viet)(?: về| ve)? (?:gì|cái gì|gi|cai gi)`),
  word(`(?:cả|toàn bộ|hết|ca|toan bo) (?:cái )?${FILE}`),
  word("summari[sz]e|summary|overview|key points|main (?:points|ideas?)|tl;?dr"),
];

/** Nêu đích danh một phần: "tóm tắt chương 5" là hỏi về một chỗ, và chỗ đó hay nằm sau phần bị cắt. */
const ONE_PART = word(
  "(?:chương|điều|mục|phần|bài|trang|chuong|dieu|muc|phan|bai|chapter|section|page|part)\\s*(?:số\\s*)?(?:\\d+(?:\\.\\d+)*|[ivxlc]+)"
);

export function asksAboutWholeFile(question: string): boolean {
  // Gửi tệp mà không hỏi gì: không có câu nào để tìm theo.
  if (question.trim() === "") return true;
  const text = question.normalize("NFC");
  return !ONE_PART.test(text) && WHOLE.some((pattern) => pattern.test(text));
}

const READ_WHOLE = word(
  `(?:đọc|xem|doc)(?: lại| lai)? (?:cả|toàn bộ|hết|nguyên|ca|toan bo|het|nguyen) (?:cái |cai )?${FILE}`
);

/**
 * Người dùng đòi đọc cả tệp, kể cả khi câu còn nêu một chỗ cụ thể ("đọc cả tệp rồi
 * cho biết Điều 115"). Chỉ dùng cho Gemini: Nova mà nghe theo thì chỉ đọc được phần
 * đầu, và tìm đoạn cho câu đó vẫn tốt hơn.
 */
export function demandsWholeFile(question: string): boolean {
  return READ_WHOLE.test(question.normalize("NFC"));
}
