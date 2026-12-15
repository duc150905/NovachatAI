/**
 * Câu hỏi này có cần thông tin thay đổi theo thời gian không.
 *
 * - Đoán "cần" → tốn một lượt tìm Tavily (1.000 lượt/tháng cho cả app) và chậm
 *   thêm ~1 giây.
 * - Đoán "không cần" → hỏi giá vàng mà rơi vào đây thì người dùng nhận một con
 *   số cũ.
 *
 * Hai cái giá lệch hẳn nhau, nên hàm này CỐ Ý RỘNG TAY: nghi ngờ thì trả true.
 *
 * Đây là phép đoán theo TỪ NGỮ, không phải hiểu ý. Nó sẽ sai, và chỗ nó sai đã
 * được ghi thành test. Đoán nhầm một câu lập trình thì model vẫn được dặn bỏ
 * qua kết quả không liên quan (system-prompt.ts).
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
 *
 * HAI gạch chéo trong chuỗi bên dưới là bắt buộc. Với một gạch, JavaScript nuốt
 * mất nó và `[\p{L}]` thành "một trong các ký tự p { L }": biên gần như không còn,
 * nên "now" khớp cả trong "know" và câu nào có "I know" cũng bị đem đi tìm web.
 */
function tu(cum: string, sau = ""): RegExp {
  return new RegExp(`(?<![\\p{L}\\d])${cum}${sau}(?![\\p{L}\\d])`, "u");
}

/**
 * "giá" phải loại hai cụm hay gặp trong câu hỏi kỹ thuật: "giá trị" (giá trị trả
 * về của hàm) và "đánh giá" (đánh giá độ phức tạp). Không loại thì mọi câu hỏi
 * thuật toán đều bị đem đi tìm web.
 */
const GIA_CA = /(?<![\p{L}\d])(?<!đánh\s)giá(?!\s*trị)(?![\p{L}\d])/u;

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

  // Loại thông tin vốn luôn đổi
  GIA_CA, tu("gia vang"), tu("tỉ giá"), tu("tỷ giá"), tu("ti gia"),
  tu("tin tức"), tu("tin tuc"), tu("thời tiết"), tu("thoi tiet"),
  tu("cổ phiếu"), tu("chứng khoán"), tu("tỷ số"), tu("kết quả trận"),
  tu("phiên bản"), tu("phien ban"), tu("lịch chiếu"), tu("mấy giờ"),

  // Tiếng Anh
  tu("latest"), tu("today"), tu("current"), tu("currently"), tu("news"),
  tu("weather"), tu("price"), tu("stock"), tu("recent"), tu("now"),

  // Câu hỏi về trạng thái hiện thời
  tu("ai đang"), tu("who is the current"), tu("who is current"),
];

/**
 * Câu hỏi về thứ đổi TỪNG NGÀY, nên chỉ bài vài ngày gần đây mới dùng được.
 *
 * Thời tiết cố ý KHÔNG có ở đây: trang dự báo là trang cố định, không ghi ngày
 * đăng, nên lọc theo ngày sẽ loại mất đúng những trang trả lời được.
 */
const THEO_NGAY: RegExp[] = [
  GIA_CA, tu("hôm nay"), tu("hom nay"), tu("hôm qua"), tu("tối qua"),
  tu("gia vang"), tu("tỉ giá"), tu("tỷ giá"), tu("ti gia"), tu("tin tức"), tu("tin tuc"),
  tu("cổ phiếu"), tu("chứng khoán"), tu("tỷ số"), tu("kết quả trận"),
  tu("today"), tu("news"), tu("price"), tu("stock"),
];
const THOI_TIET: RegExp[] = [tu("thời tiết"), tu("thoi tiet"), tu("weather")];

export function needsLatestDays(question: string): boolean {
  const text = question.trim().toLowerCase();
  return THEO_NGAY.some((dau) => dau.test(text)) && !THOI_TIET.some((dau) => dau.test(text));
}

/** Năm hiện tại trở đi: nhắc tới là gần như chắc chắn hỏi chuyện thời sự. */
const NAM_GAN_DAY = /(?<![\p{L}\d])20(2[6-9]|[3-9]\d)(?![\p{L}\d])/u;

/**
 * Dài hơn chừng này thì không phải câu hỏi tra cứu mà là văn bản dán vào để tóm
 * tắt hay sửa. Văn bản dài gần như luôn chứa chữ "hiện nay" hay "giá" ở đâu đó,
 * và đem nó đi tìm web vừa vô ích vừa gửi chữ của người dùng cho bên thứ ba.
 */
export const MAX_SEARCH_QUESTION_CHARS = 300;

export function needsWebSearch(question: string): boolean {
  const text = question.trim().toLowerCase();
  if (!text || text.length > MAX_SEARCH_QUESTION_CHARS) return false;

  if (NAM_GAN_DAY.test(text)) return true;
  return DAU_HIEU.some((dau) => dau.test(text));
}
