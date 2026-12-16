/**
 * Bàn giao tin nhắn đầu tiên từ màn hình chào /chat sang phòng chat vừa tạo.
 *
 * Trước đây nó đi qua `?prompt=` trên URL. Chữ tiếng Việt mã hoá trong URL phồng
 * lên nhiều lần, nên một tin vài nghìn ký tự đã vượt trần header 16 KB của Node và
 * nhận về lỗi 431. URL cũng nằm lại trong log của server.
 *
 * Khoá theo `chatId`, để một lần chuyển trang hỏng không làm câu hỏi cũ tự gửi
 * vào một đoạn chat khác.
 */
const keyFor = (chatId: string) => `pending_prompt:${chatId}`;

export function setPendingPrompt(chatId: string, text: string) {
  if (text.trim()) sessionStorage.setItem(keyFor(chatId), text);
}

/** Đọc rồi xoá luôn, để tải lại trang không gửi lần thứ hai. */
export function takePendingPrompt(chatId: string): string {
  const text = sessionStorage.getItem(keyFor(chatId)) ?? "";
  sessionStorage.removeItem(keyFor(chatId));
  return text;
}
