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
 * Có đổi ba dấu chấm thành "Đang tìm kiếm trên web" hay không.
 *
 * BẢN ĐẦU ĐOÁN THEO THỜI GIAN — chờ quá 2,5 giây chưa thấy chữ thì coi là đang
 * tra cứu. Nó SAI trong thực tế: chủ dự án hỏi "viết quicksort bằng C++" và
 * thấy nhãn hiện, dù database chứng minh lượt đó không hề tra cứu (cột
 * `sources` rỗng). Model nghĩ lâu trước khi viết, mà thời gian nghĩ và thời
 * gian tìm trộn vào nhau — đo được quicksort 1785ms KHÔNG tìm, closure JS
 * 3257ms CÓ tìm. Không con số nào tách được hai thứ đó.
 *
 * Nay server quyết định có tra cứu hay không TRƯỚC khi gọi model
 * (`needsWebSearch` + model có `supportsSearch`), rồi báo xuống trong
 * `messageMetadata` của phần mở đầu luồng. Nhãn dựa trên điều đã biết.
 *
 * `undefined` nghĩa là metadata chưa về: im lặng, đừng đoán.
 */
export function shouldShowSearchingLabel({
  showingDots,
  serverSaysSearching,
}: {
  showingDots: boolean;
  serverSaysSearching: boolean | undefined;
}): boolean {
  return showingDots && serverSaysSearching === true;
}
