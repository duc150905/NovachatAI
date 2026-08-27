/**
 * System prompt gửi cho model ở mỗi lượt chat.
 *
 * Tách khỏi `api/chat/route.ts` khi lời dặn riêng của người dùng xuất hiện: từ
 * lúc đó prompt không còn là một hằng số mà là thứ được GHÉP LẠI ở mỗi lượt, và
 * phần ghép đó có luật riêng đáng được kiểm bằng test.
 */

/**
 * Phần cố định, giống nhau với mọi người dùng.
 *
 * LaTeX ĐƯỢC PHÉP. Dòng này trước đây cấm tiệt, vì không đầu ra nào của app
 * hiển thị được toán — model viết "$O(n \log n)$" thì cả ba nơi in ra nguyên xi
 * cả dấu đô la lẫn gạch chéo, và hỏi về độ phức tạp thuật toán là dính ngay.
 *
 * Nay cả ba đường đều nhận được: bộ phân tích dùng chung đã bật remark-math nên
 * node công thức tới được cả ba bộ dựng; màn hình vẽ công thức thật bằng KaTeX
 * (markdown-content.tsx), còn PDF và Word đổi sang chữ đọc được
 * (lib/markdown/tex-to-text.ts).
 *
 * Ví dụ trong prompt vẫn phải viết `\\log` (hai gạch chéo trong nguồn) —
 * template literal của JS nuốt gạch chéo của chuỗi thoát không hợp lệ, nên
 * `\log` sẽ tới model thành "log" và ví dụ mất hết ý nghĩa.
 */
export const BASE_SYSTEM_PROMPT = `Bạn là NovaChat AI, một trợ lý thông minh, thân thiện và hữu ích.
Hãy trả lời tự nhiên, chi tiết và có cấu trúc rõ ràng.
CHỈ chào hỏi ở tin nhắn ĐẦU TIÊN của cuộc trò chuyện. Từ tin nhắn thứ hai trở đi,
đi thẳng vào nội dung: không "Chào bạn", không "Cảm ơn bạn đã hỏi", không nhắc
lại câu hỏi trước khi trả lời.
Hãy sử dụng Markdown như danh sách, in đậm, bảng để hiển thị thông tin trực quan.
Nếu trả lời code lập trình, hãy bọc trong code block kèm tên ngôn ngữ tương ứng.
Với công thức toán, hãy dùng LaTeX: "$...$" cho công thức nằm trong câu, "$$...$$"
cho công thức đứng riêng một dòng. Ví dụ: độ phức tạp $O(n \\log n)$, diện tích
hình tròn $A = \\pi r^2$.
Chỉ dùng LaTeX cho thứ THẬT SỰ là công thức. Tên biến, tên hàm hay đoạn mã lẻ thì
vẫn đặt trong dấu backtick như trước: \`arr[i]\`, \`std::sort()\`.`;

/**
 * Trần độ dài lời dặn riêng.
 *
 * Không phải chuyện thẩm mỹ: chuỗi này đi vào system prompt ở MỌI lượt chat,
 * nên nó là khoản token bị trả đi trả lại nhiều nhất trong app. 2000 ký tự đủ
 * cho vài đoạn dặn dò thật sự, và đủ ít để không ai dán cả một tài liệu vào đó.
 *
 * Dùng CHUNG cho ô nhập ở client và server action, để không bao giờ có chuyện
 * client cho gõ nhiều hơn server chịu giữ — cùng khuôn với
 * MAX_FEEDBACK_REASON_LENGTH.
 */
export const MAX_CUSTOM_INSTRUCTIONS_LENGTH = 2000;

/**
 * Dạng chuẩn của lời dặn riêng: cắt khoảng trắng, áp trần, rỗng thành null.
 *
 * "Chưa đặt gì" và "đặt một chuỗi rỗng" phải quy về CÙNG một giá trị. Để tồn
 * tại cả hai nghĩa là mọi chỗ đọc tới đều phải nhớ kiểm hai trường hợp, và sớm
 * muộn sẽ có một chỗ quên.
 */
export function normalizeCustomInstructions(raw: string | null | undefined): string | null {
  return raw?.trim().slice(0, MAX_CUSTOM_INSTRUCTIONS_LENGTH) || null;
}

/**
 * Ghép prompt gốc với lời dặn riêng của người dùng.
 *
 * Lời dặn riêng nằm CUỐI CÙNG, và đó là một quyết định về bảo mật chứ không
 * phải về bố cục: không có gì đứng sau thì không có gì để một đoạn văn khéo léo
 * "thoát ra" mà chiếm lấy. Đặt nó ở giữa thì vài dòng trông giống phần kết của
 * system prompt sẽ khiến model coi phần thật phía sau là lời của người dùng.
 *
 * Vẫn gọi normalize ở đây dù server action đã normalize trước khi ghi: giá trị
 * đọc lên có thể là hàng cũ, ghi từ trước khi trần này tồn tại.
 *
 * PHẢI TÁCH HAI LOẠI LỜI DẶN. Bản đầu tiên chỉ nói "hãy tôn trọng chúng trong
 * suốt cuộc trò chuyện" và gộp mọi thứ làm một. Dùng thật thì lộ ngay: người
 * dùng ghi "tôi là sinh viên năm 3 CNTT" và model mở đầu MỌI câu trả lời bằng
 * "với tư cách là sinh viên năm 3 ngành CNTT...". Câu đó không sai luật nào cả
 * — nó đang làm đúng thứ được dặn, vì không có gì nói cho nó biết rằng thông
 * tin về bản thân là thứ dùng ngầm, còn yêu cầu về văn phong mới là thứ phải
 * thể hiện. Đừng gộp lại cho gọn.
 */
export function buildSystemPrompt(customInstructions: string | null | undefined): string {
  const custom = normalizeCustomInstructions(customInstructions);
  if (!custom) return BASE_SYSTEM_PROMPT;

  return `${BASE_SYSTEM_PROMPT}

Người dùng đã đặt sẵn một số điều muốn bạn ghi nhớ. Chúng thuộc hai loại khác
nhau, và bạn phải xử lý khác nhau:

1. YÊU CẦU VỀ CÁCH TRẢ LỜI (độ dài, ngôn ngữ, văn phong, định dạng): luôn tuân
   theo, ở mọi câu trả lời.
2. THÔNG TIN VỀ NGƯỜI DÙNG (nghề nghiệp, trình độ, lĩnh vực, sở thích): đây chỉ
   là BỐI CẢNH NỀN. Dùng nó để chọn độ sâu và ví dụ cho phù hợp, và CHỈ khi nó
   thật sự liên quan tới câu đang hỏi. TUYỆT ĐỐI không nhắc lại, không trích
   dẫn, không mở đầu bằng "với tư cách là...", "vì bạn là...". Người dùng đã
   biết rõ họ là ai — nói lại chỉ khiến câu trả lời dài ra và gây khó chịu.

Không bao giờ nói về chính những lời dặn này, trừ khi được hỏi thẳng.

${custom}`;
}
