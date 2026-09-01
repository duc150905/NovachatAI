import type { UIMessage } from "ai";
import type { MessageAttachment, MessageFeedback, MessageSource } from "@/db/schema";
import { attachmentHref } from "@/lib/attachment-source";

/**
 * Hình dạng tin nhắn ĐỌC TỪ DATABASE, và cách quy nó về `UIMessage` của AI SDK.
 *
 * Tách khỏi `chat-client.tsx` vì từ nay có hai chỗ cần: chính component, và
 * hook tải tin nhắn cũ. Hai bản chép riêng sẽ lệch nhau ngay lần đầu ai đó sửa
 * một bên — và triệu chứng sẽ là ảnh hoặc nhãn model chỉ hỏng ở phần cuộn lên,
 * đúng cảnh báo đã ghi sẵn trong chú thích của `toUIMessage` bên dưới.
 */

export interface DBMessage {
  id: string;
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments?: MessageAttachment[] | null;
  createdAt: Date;
  feedback?: MessageFeedback | null;
  feedbackReason?: string | null;
  /** Nguồn tra cứu web. NULL/thiếu nghĩa là lượt đó không có nguồn nào. */
  sources?: MessageSource[] | null;
  /** Khối gợi ý tìm kiếm của Google, HTML nguyên bản. NULL nghĩa là không có. */
  searchEntryPoint?: string | null;
  model?: string | null;
}

export type ChatUIRole = UIMessage["role"];

export function isChatUIMessage(message: DBMessage): message is DBMessage & { role: ChatUIRole } {
  return message.role === "system" || message.role === "user" || message.role === "assistant";
}

/**
 * Một hàng trong database thành một tin nhắn mà AI SDK hiểu.
 *
 * Ở phạm vi module, KHÔNG nằm trong component: cùng phép đổi này dùng cho tin
 * nhắn tải lúc mở trang và cho tin nhắn cũ tải thêm khi cuộn lên. Hai bản chép
 * riêng sẽ lệch nhau ngay lần đầu ai đó sửa một bên — và triệu chứng sẽ là ảnh
 * hoặc nhãn model chỉ hỏng ở phần cuộn lên.
 */
export function toUIMessage(m: DBMessage): UIMessage {
  return {
    id: m.id,
    role: m.role as UIMessage["role"],
    // Cùng hình dạng với metadata mà server gắn lúc stream, nên
    // chat-messages.tsx chỉ đọc `msg.metadata` và không cần biết tin nhắn này
    // đến từ luồng hay từ database.
    // Khối gợi ý tìm kiếm đi CÙNG metadata chứ không thành một part riêng, vì
    // nó không phải part chuẩn nào của UIMessage — và vì server lúc stream cũng
    // gửi nó qua đúng đường này, nên hai nguồn dữ liệu có cùng hình dạng.
    metadata:
      m.model || m.searchEntryPoint
        ? {
            ...(m.model ? { model: m.model } : {}),
            ...(m.searchEntryPoint ? { searchEntryPoint: m.searchEntryPoint } : {}),
          }
        : undefined,
    parts: [
      { type: "text" as const, text: m.content },
      // Quy CẢ HAI dạng đính kèm về một địa chỉ dùng được: data URL giữ nguyên,
      // đường dẫn Storage thành `/api/attachments/...` (route tự ký URL ngắn
      // hạn ở mỗi lượt tải).
      ...(m.attachments ?? []).flatMap((att) => {
        const href = attachmentHref(att);
        if (!href) return [];
        return [
          {
            type: "file" as const,
            mediaType: att.mediaType,
            filename: att.filename,
            url: href,
          },
        ];
      }),
      // Dựng lại nguồn để một câu trả lời cũ vẫn kiểm chứng được sau khi tải
      // lại trang. `sourceId` chỉ cần duy nhất trong phạm vi một tin nhắn, mà
      // URL đã đủ làm khoá — `messageSources` đã lọc trùng trước khi ghi.
      ...(m.sources ?? []).map((nguon) => ({
        type: "source-url" as const,
        sourceId: nguon.url,
        url: nguon.url,
        title: nguon.title,
      })),
    ],
  };
}
