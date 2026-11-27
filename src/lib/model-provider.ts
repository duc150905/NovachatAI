import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel, ModelMessage } from "ai";
import type { ModelChainLink } from "./models";

/**
 * Địa chỉ Ollama mặc định khi chạy trên chính máy của chủ app.
 *
 * Đường `/v1` là endpoint chuẩn OpenAI mà Ollama dựng sẵn. Đi qua nó thay vì
 * API riêng `/api/chat` để dùng được provider chính thức của AI SDK
 * (`@ai-sdk/openai-compatible`), không phải một gói cộng đồng.
 */
const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434/v1";

/**
 * Tạo provider lúc GỌI chứ không phải lúc nạp module: đọc biến môi trường ở
 * thời điểm import thì test không đổi được địa chỉ, và một lần đổi `.env.local`
 * sẽ bị bỏ qua cho tới khi tiến trình khởi động lại.
 */
function ollama() {
  return createOpenAICompatible({
    name: "ollama",
    baseURL: process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_BASE_URL,
    // Ollama chạy trên máy nhà thì không cần khoá. Khi đưa ra ngoài qua tunnel
    // thì đặt OLLAMA_API_KEY để gửi kèm header `Authorization: Bearer ...`.
    apiKey: process.env.OLLAMA_API_KEY || undefined,
    // Ollama gửi số token đã dùng ở cuối luồng chỉ khi được hỏi.
    includeUsage: true,
  });
}

/**
 * Chỗ DUY NHẤT biến một mắt xích trong `models.ts` thành model thật.
 *
 * Route và phần đặt tiêu đề đều đi qua đây, nên thêm một nhà cung cấp mới chỉ
 * phải sửa đúng hàm này cùng kiểu `ModelProvider`.
 */
export function languageModelFor(link: ModelChainLink): LanguageModel {
  switch (link.provider) {
    case "google":
      return google(link.id);
    case "ollama":
      return ollama()(link.id);
  }
}

/**
 * Model tự host hiện chỉ đọc chữ, nên ảnh và PDF được thay bằng một dòng ghi
 * chú TRƯỚC khi gửi đi.
 *
 * Vì sao không lặng lẽ bỏ: model không thấy tệp thì sẽ trả lời như thể người
 * dùng chưa đính kèm gì — đúng cái lỗi đã gặp với Gemini khi PDF biến mất giữa
 * đường. Một dòng ghi chú cho model biết có tệp và nó không đọc được, để nó nói
 * thật với người dùng.
 *
 * Vì sao không để nguyên cho provider xử lý: `@ai-sdk/openai-compatible` biến
 * ảnh thành `image_url` và PDF thành part `file`, model chỉ đọc chữ của Ollama
 * hoặc báo lỗi, hoặc bỏ qua chúng trong im lặng.
 *
 * Tệp `text/*` (gồm cả .docx đã được trích thành chữ ở `inlineStoredFileParts`)
 * được giữ nguyên: provider tự giải mã chúng thành chữ.
 */
export function textOnlyMessages(messages: ModelMessage[]): ModelMessage[] {
  return messages.map((message) => {
    if (message.role !== "user" || typeof message.content === "string") return message;

    return {
      ...message,
      content: message.content.map((part) => {
        if (part.type === "image") {
          return { type: "text" as const, text: unreadableNote(undefined, "ảnh") };
        }
        if (part.type === "file" && !part.mediaType.startsWith("text/")) {
          return { type: "text" as const, text: unreadableNote(part.filename, part.mediaType) };
        }
        return part;
      }),
    };
  });
}

function unreadableNote(filename: string | undefined, kind: string): string {
  const name = filename ? `"${filename}" ` : "";
  return `[Người dùng có đính kèm tệp ${name}(${kind}), nhưng model hiện tại chỉ đọc được chữ nên không xem được nội dung tệp này. Hãy nói rõ điều đó nếu câu hỏi cần tới tệp.]`;
}
