import type { UIMessage } from "ai";

/**
 * Báo cho server biết phải bỏ những tin nào trước khi ghi lượt mới — dùng khi
 * sửa tin nhắn hoặc tạo lại câu trả lời. Suy ra từ chính mảng `messages` (đã
 * được useChat cắt sẵn ở phía client), KHÔNG đoán theo vị trí cố định.
 *
 * Gửi tường minh thay vì để server tự suy ra (ví dụ: xoá mọi tin mà body lần
 * này không gửi kèm): một tab cũ đang giữ danh sách ngắn hơn sẽ xoá sạch những
 * tin mà tab khác vừa ghi thêm.
 */
export function truncateTarget(
  trigger: "submit-message" | "regenerate-message",
  messageId: string | undefined,
  messages: UIMessage[]
): { truncateAfterMessageId?: string; truncateFromMessageId?: string } {
  if (trigger === "regenerate-message") {
    // `regenerate()` của AI SDK đã tự cắt mảng tới ngay TRƯỚC tin bị tạo lại, nên
    // tin cuối còn lại chính là tin cần giữ.
    const last = messages.at(-1);
    return last ? { truncateAfterMessageId: last.id } : {};
  }

  // Gửi bình thường: không có gì để xoá.
  if (messageId == null) return {};

  // Sửa tin: tin đó vẫn nằm trong mảng (đã thay nội dung), mốc là tin ngay trước.
  const index = messages.findIndex((message) => message.id === messageId);
  if (index > 0) return { truncateAfterMessageId: messages[index - 1].id };

  // Tin đầu trong mảng thì không có tin nào trước nó để làm mốc, nên gửi chính
  // nó. KHÔNG phải "xoá cả đoạn chat": đoạn dài chỉ tải trang mới nhất, phía
  // trước có thể còn tin cũ chưa tải.
  return index === 0 ? { truncateFromMessageId: messageId } : {};
}
