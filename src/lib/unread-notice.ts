import { wrapLanguageModel, type ModelMessage } from "ai";
import { readUpTo } from "./local-context";
import { type ChatModel, documentText } from "./model-provider";

/**
 * Dòng báo cho NGƯỜI DÙNG rằng model tự host chưa đọc hết tệp của họ.
 *
 * `cutNote` đã dặn model tự nói ra, nhưng thử trong app thật ngày 23/12/2026 nó
 * tóm tắt một bộ luật 94 trang từ 16 trang đầu mà không một lời nào. Nên app tự
 * chèn dòng này vào đầu câu trả lời. Nó nằm trong chữ của câu trả lời, nhờ vậy
 * trang chia sẻ, bản xuất PDF/Word và nút sao chép đều có mà không cần cột mới.
 */
export function unreadNotice(messages: ModelMessage[], modelLabel: string): string | null {
  // Chỉ tin có tệp gần nhất: tệp cũ hơn vốn chỉ được phần chỗ còn thừa, và câu
  // hỏi gần như chắc chắn không phải về nó.
  for (const message of messages.toReversed()) {
    if (message.role !== "user" || typeof message.content === "string") continue;
    const files = message.content.flatMap((part) => {
      const text = documentText(part);
      return part.type === "file" && text !== null ? [{ name: part.filename, upTo: readUpTo(text) }] : [];
    });
    if (files.length === 0) continue;

    const unread = files
      .filter((file) => file.upTo !== null)
      .map(({ name, upTo }) => `${upTo ? `tới ${upTo}` : "phần đầu"} của tệp ${name ? `"${name.replace(/\s+/g, " ")}"` : "này"}`);
    if (unread.length === 0) return null;
    return `> **Lưu ý:** ${modelLabel} mới đọc ${unread.join(", ")}; phần sau chưa được đọc. Muốn biết phần sau, bạn hãy hỏi về một chương hoặc một mục cụ thể.\n\n`;
  }
  return null;
}

const NOTICE = /^> \*\*Lưu ý:\*\* [^\n]* mới đọc [^\n]*phần sau chưa được đọc\.[^\n]*\n+/;

/** Bỏ dòng báo khỏi câu trả lời cũ trước khi gửi lại cho model: thấy nó thì model bắt chước. */
export function stripUnreadNotice(text: string): string {
  return text.replace(NOTICE, "");
}

/** Chèn dòng báo ngay trước chữ đầu tiên. Sớm hơn thì ba dấu chấm tắt trong khi model còn đang đọc. */
export function withUnreadNotice(model: ChatModel, notice: string) {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",
      wrapStream: async ({ doStream }) => {
        const { stream, ...rest } = await doStream();
        type Part = typeof stream extends ReadableStream<infer T> ? T : never;
        let sent = false;
        return {
          ...rest,
          stream: stream.pipeThrough(
            new TransformStream<Part, Part>({
              transform(part, controller) {
                if (!sent && part.type === "text-delta" && part.delta.trim()) {
                  sent = true;
                  controller.enqueue({ type: "text-delta", id: part.id, delta: notice });
                }
                controller.enqueue(part);
              },
            })
          ),
        };
      },
    },
  });
}
