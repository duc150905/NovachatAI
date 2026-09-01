/**
 * Khi nào hiện ba dấu chấm "đang gõ".
 *
 * Tách ra khỏi component để test được: Vitest ở dự án này chạy môi trường
 * `node`, không có DOM, nên không render `chat-messages.tsx` được. Logic nào
 * nằm trong component là logic chỉ kiểm được bằng cách đọc.
 *
 * ĐIỀU KIỆN CŨ DỰA VÀO SAI THỨ. Nó là:
 *
 *     isLoading && (status === "submitted" || lastMsg.role === "user")
 *
 * Vấn đề: AI SDK tạo tin nhắn assistant RỖNG ngay khi luồng HTTP mở ra, tức
 * trước khi model kịp sinh chữ nào. Lúc đó `status` chuyển sang "streaming" và
 * `lastMsg.role` thành "assistant", nên dấu chấm TẮT — trong khi màn hình vẫn
 * chưa có chữ nào để đọc. Người dùng nhìn thấy một khoảng chết.
 *
 * Khoảng chết đó luôn tồn tại, chỉ là trước đây ngắn nên không ai để ý. Đo ngày
 * 22/08/2026: bậc Nhanh mất 727ms tới chữ đầu tiên, còn bậc Thông minh mất
 * 4.852ms vì dòng Flash nghĩ thầm ~591 token trước khi viết. Năm giây màn hình
 * đứng im trông y hệt app hỏng.
 *
 * Nên điều kiện đúng không hỏi "kết nối đang ở trạng thái nào" mà hỏi "đã có gì
 * để đọc chưa": giữ dấu chấm cho tới đúng lúc nội dung đầu tiên xuất hiện, rồi
 * mới nhường chỗ cho chữ. Không còn khoảng nào ở giữa.
 */

/** Đúng phần hình dạng của UIMessage mà hàm này cần — không hơn. */
export type IndicatorMessage = {
  role: string;
  parts: ReadonlyArray<{ type: string; text?: string }>;
};

/** Tin nhắn đã có gì đó để hiển thị chưa. */
function hasVisibleContent(message: IndicatorMessage): boolean {
  return message.parts.some((part) =>
    part.type === "text" ? (part.text ?? "").length > 0 : true
  );
}

/**
 * Tin nhắn assistant đã tồn tại nhưng chưa có gì để hiển thị.
 *
 * Những tin nhắn này KHÔNG được vẽ ra: chúng chỉ là chỗ trống mà AI SDK dựng
 * sẵn khi luồng mở. Vẽ ra thì màn hình có một hàng avatar trống, rồi ba dấu
 * chấm nằm ở hàng thứ hai bên dưới — hai khối cho cùng một câu trả lời chưa
 * tồn tại. Khối dấu chấm đứng thay chỗ cho nó, và khi chữ về thì tin nhắn thật
 * thế chỗ tại đúng vị trí đó.
 */
export function isPendingAssistantMessage(message: IndicatorMessage): boolean {
  return message.role === "assistant" && !hasVisibleContent(message);
}

export function shouldShowTypingDots(
  messages: ReadonlyArray<IndicatorMessage>,
  isLoading: boolean
): boolean {
  if (!isLoading) return false;

  const last = messages[messages.length - 1];

  // Chưa có tin nhắn assistant nào (vừa bấm gửi, hoặc tin cuối là của người
  // dùng) — chắc chắn chưa có gì để đọc.
  if (!last || last.role !== "assistant") return true;

  // Có tin nhắn assistant rồi, nhưng nó rỗng thì model vẫn đang nghĩ.
  return !hasVisibleContent(last);
}

/**
 * Chờ bao lâu chưa thấy chữ thì coi là model đang đi tra cứu web.
 *
 * Đây là một phép SUY ĐOÁN, không phải một tín hiệu, và điều đó cần nói thẳng:
 * luồng KHÔNG phát ra phần nào báo "bắt đầu tìm". Đo ngày 01/09/2026 trên
 * gemini-2.5-flash, thời gian tới chữ ĐẦU TIÊN:
 *
 *     có tool, câu CẦN tra cứu        4245ms
 *     có tool, câu không cần tra cứu  1486ms
 *     không tool                       976ms
 *
 * Ngưỡng đặt giữa hai con số đầu. Cái giá phải chấp nhận: một câu trả lời chậm
 * bất thường mà không hề tra cứu vẫn sẽ hiện nhãn này. Đổi lại là người dùng
 * hiểu vì sao lần này phải chờ lâu hơn hẳn, thay vì nhìn ba dấu chấm năm giây
 * và nghĩ app treo.
 */
export const SEARCH_LABEL_DELAY_MS = 2500;

/**
 * Có đổi ba dấu chấm thành "Đang tìm kiếm trên web" hay không.
 *
 * `canSearch` phải hỏi từ `tierCanSearch` chứ không gõ tay tên bậc: hiện nhãn ở
 * một bậc không có model tra cứu được là nói dối trắng trợn, vì ở đó không có
 * lượt tìm nào xảy ra cả.
 */
export function shouldShowSearchingLabel({
  showingDots,
  canSearch,
  msWaited,
}: {
  showingDots: boolean;
  canSearch: boolean;
  msWaited: number;
}): boolean {
  return showingDots && canSearch && msWaited >= SEARCH_LABEL_DELAY_MS;
}
