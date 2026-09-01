/**
 * Câu hỏi này có cần thông tin thay đổi theo thời gian không.
 *
 * Kết quả quyết định DÙNG MODEL NÀO, nên nó đứng ở một chỗ đắt:
 *
 * - Đoán "cần" → lượt đó dùng `gemini-2.5-flash`, model DUY NHẤT tra cứu web
 *   được, và ăn vào hạn mức 20 lượt/ngày của nó.
 * - Đoán "không cần" → câu hỏi đi tới model mới hơn (3.6 Flash), trả lời tốt
 *   hơn nhưng KHÔNG tra cứu được. Hỏi giá vàng mà rơi vào đây thì người dùng
 *   nhận một con số cũ và không có gì báo cho họ biết là cũ.
 *
 * Hai cái giá lệch hẳn nhau, nên hàm này CỐ Ý RỘNG TAY: nghi ngờ thì trả true.
 * Mất một lượt trong hạn mức nhẹ hơn nhiều so với một câu trả lời sai.
 *
 * Đây là phép đoán theo TỪ NGỮ, không phải hiểu ý. Nó sẽ sai, và chỗ nó sai
 * đã được ghi thành test. Lớp phòng thủ thứ hai nằm ở phía model: ngay cả khi
 * hàm này gửi một câu hỏi lập trình sang 2.5-flash, `SEARCH_GUIDANCE` trong
 * system-prompt vẫn dặn model đừng tra cứu — đo ngày 01/09/2026 thì nó nghe.
 *
 * Tách thành hàm thuần vì đây là logic đáng kiểm bằng test chứ không phải đọc
 * bằng mắt — cùng lý do với `chat-retry.ts`.
 */

/**
 * Biên từ HIỂU TIẾNG VIỆT.
 *
 * `\b` của JavaScript chỉ coi [A-Za-z0-9_] là ký tự từ, nên `\bbây giờ\b`
 * KHÔNG BAO GIỜ khớp: "ờ" không phải ký tự từ với nó, và biên sau "giờ" không
 * tồn tại. Cùng lý do làm chết `\btỉ giá\b`, `\bmấy giờ\b`, `\bgiá\b`.
 *
 * Đây là loại lỗi im lặng đúng nghĩa — mẫu vẫn hợp lệ, vẫn chạy, chỉ là không
 * bao giờ khớp. Bài test "Bây giờ là mấy giờ ở Nhật" là thứ duy nhất lộ ra nó.
 *
 * Cách đúng: tự dựng biên bằng lookaround trên lớp chữ cái Unicode `\p{L}`.
 */
function tu(cum: string, sau = ""): RegExp {
  return new RegExp(`(?<![\p{L}\d])${cum}${sau}(?![\p{L}\d])`, "u");
}

/**
 * Dấu hiệu "thông tin này đổi theo thời gian".
 *
 * Tiếng Việt không dấu cũng tính: người dùng gõ vội "gia vang hom nay" là
 * chuyện thường.
 */
const DAU_HIEU: RegExp[] = [
  // Mốc thời gian
  tu("hôm nay"), tu("hom nay"), tu("hôm qua"), tu("ngày mai"), tu("ngay mai"),
  tu("bây giờ"), tu("bay gio"), tu("hiện tại"), tu("hien tai"), tu("hiện nay"),
  tu("mới nhất"), tu("moi nhat"), tu("gần đây"), tu("gan day"),
  tu("tối qua"), tu("tuần này"), tu("tháng này"), tu("năm nay"),

  // Loại thông tin vốn luôn đổi.
  //
  // "giá" phải loại hai cụm hay gặp trong câu hỏi kỹ thuật: "giá trị" (giá trị
  // trả về của hàm) và "đánh giá" (đánh giá độ phức tạp). Không loại thì mọi
  // câu hỏi thuật toán đều bị đẩy sang nhánh tra cứu.
  /(?<![\p{L}\d])(?<!đánh\s)giá(?!\s*trị)(?![\p{L}\d])/u,
  tu("gia vang"), tu("tỉ giá"), tu("tỷ giá"), tu("ti gia"),
  tu("tin tức"), tu("tin tuc"), tu("thời tiết"), tu("thoi tiet"),
  tu("cổ phiếu"), tu("chứng khoán"), tu("tỷ số"), tu("kết quả trận"),
  tu("phiên bản"), tu("phien ban"), tu("lịch chiếu"), tu("mấy giờ"),

  // Tiếng Anh
  tu("latest"), tu("today"), tu("current"), tu("currently"), tu("news"),
  tu("weather"), tu("price"), tu("stock"), tu("recent"), tu("now"),

  // Câu hỏi về trạng thái hiện thời
  tu("ai đang"), tu("who is the current"), tu("who is current"),
];

/** Năm hiện tại trở đi: nhắc tới là gần như chắc chắn hỏi chuyện thời sự. */
const NAM_GAN_DAY = /(?<![\p{L}\d])20(2[6-9]|[3-9]\d)(?![\p{L}\d])/u;

export function needsWebSearch(question: string): boolean {
  const text = question.trim().toLowerCase();
  if (!text) return false;

  if (NAM_GAN_DAY.test(text)) return true;
  return DAU_HIEU.some((dau) => dau.test(text));
}
