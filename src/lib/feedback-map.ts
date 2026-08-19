import type { MessageAttachment, MessageFeedback } from "@/db/schema";

/**
 * Hình dạng một hàng tin nhắn đọc từ DB, ở mức mà phần dựng map cần biết.
 *
 * Khai ở đây thay vì trong `chat-client.tsx` vì cả component lẫn test đều dùng —
 * để mỗi bên tự khai một bản là con đường chắc chắn dẫn tới lệch nhau.
 */
export type FeedbackSourceMessage = {
  id: string;
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments?: MessageAttachment[] | null;
  createdAt: Date;
  feedback?: MessageFeedback | null;
  feedbackReason?: string | null;
};

export type FeedbackMap = Record<string, { value: MessageFeedback; reason: string | null }>;

/**
 * Dựng map phản hồi (thích/không thích) từ danh sách tin nhắn của MỘT đoạn chat.
 *
 * Tách khỏi `chat-client.tsx` để test được: nó là hàm thuần nắn dữ liệu, không
 * dính React, và nó là thứ DUY NHẤT chặn giữa một giá trị lạ nằm sẵn trong DB và
 * giao diện. Bộ lọc dưới đây phải giữ nguyên: chỉ nhận đúng "up" và "down", vì
 * kiểu TypeScript của cột không phải là ràng buộc lúc chạy.
 */
export function buildFeedbackMap(messages: FeedbackSourceMessage[]): FeedbackMap {
  return Object.fromEntries(
    messages
      .filter((message) => message.feedback === "up" || message.feedback === "down")
      .map((message) => [
        message.id,
        { value: message.feedback as MessageFeedback, reason: message.feedbackReason ?? null },
      ])
  );
}
