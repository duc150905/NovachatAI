/**
 * Trần độ dài chữ, dùng CHUNG cho client và server.
 *
 * Client chặn để người dùng không mất chữ vừa gõ; server chặn lại vì ai cũng gọi
 * thẳng `/api/chat` được mà không qua giao diện.
 *
 * 20.000 ký tự tiếng Việt khoảng 5.700 token, vẫn vừa ngữ cảnh 16.384 token của
 * model tự host. Văn bản dài hơn thì đính kèm dạng tệp.
 */
export const MAX_MESSAGE_CHARS = 20_000;

/** Câu báo khi tin nhắn quá dài, hoặc null nếu gửi được. */
export function messageTooLongNotice(text: string): string | null {
  const length = text.trim().length;
  if (length <= MAX_MESSAGE_CHARS) return null;
  const format = (n: number) => n.toLocaleString("vi-VN");
  return `Tin nhắn dài ${format(length)} ký tự, tối đa ${format(MAX_MESSAGE_CHARS)}. Hãy rút bớt hoặc gửi dạng tệp .txt.`;
}
