import type { ProviderMetadata } from "ai";

/**
 * Rút khối "Google Search Suggestions" ra khỏi metadata của provider.
 *
 * Đây là thứ KHÁC với danh sách nguồn. Nguồn (`groundingChunks` → các part
 * `source-url` → `messageSources`) nói model đã ĐỌC trang nào. Khối này nói model
 * đã TÌM bằng câu gì, và Google gửi nó về dưới dạng một đoạn HTML dựng sẵn, kèm
 * `<style>` của chính họ, để hiển thị nguyên bản.
 *
 * Vì sao phải hiện: điều khoản Grounding của Google đòi hiển thị khối này mỗi khi
 * hiện một câu trả lời có tra web — đó là phần ghi công cho họ, đổi lại việc được
 * dùng kết quả Google Search trong hạn mức.
 *
 * Tách thành hàm thuần thay vì viết thẳng trong route, cùng lý do với
 * `messageSources`: đây là chỗ quyết định người dùng CÓ THẤY khối đó hay không,
 * mà route thì không kiểm được bằng một bài test nhỏ.
 *
 * Kiểm từng tầng LÚC CHẠY thay vì tin vào kiểu khai báo. Metadata đi qua mạng và
 * do một provider bên ngoài dựng, nên mọi tầng đều có thể vắng mặt hoặc đổi hình
 * dạng — mà một `TypeError` ném ra từ đây sẽ nổ bên trong `onFinish`, tức là đúng
 * lúc đang lưu tin nhắn xuống database.
 *
 * Trả NULL chứ không phải chuỗi rỗng khi không có gì — xem chú thích ở cột
 * `messages.search_entry_point`.
 */
export function searchEntryPointFrom(meta: ProviderMetadata | undefined): string | null {
  const google = meta?.google;
  if (!google || typeof google !== "object") return null;

  const grounding = (google as Record<string, unknown>).groundingMetadata;
  if (!grounding || typeof grounding !== "object") return null;

  const entry = (grounding as Record<string, unknown>).searchEntryPoint;
  if (!entry || typeof entry !== "object") return null;

  const html = (entry as Record<string, unknown>).renderedContent;
  if (typeof html !== "string") return null;

  // Chuỗi chỉ có khoảng trắng cũng là "không có gì để hiện".
  return html.trim() ? html : null;
}
