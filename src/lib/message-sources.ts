import type { UIMessage } from "ai";
import type { MessageSource } from "@/db/schema";

/**
 * Rút danh sách nguồn ra khỏi một tin nhắn của model.
 *
 * Tách thành hàm thuần thay vì viết thẳng trong route, cùng lý do với
 * `chat-retry.ts`: đây là chỗ quyết định người dùng CÓ THẤY nguồn hay không,
 * mà route thì không kiểm được bằng một bài test nhỏ.
 *
 * Trả NULL chứ không phải mảng rỗng khi không có nguồn — xem chú thích ở cột
 * `messages.sources`.
 */
export function messageSources(message: UIMessage): MessageSource[] | null {
  const out: MessageSource[] = [];
  const daThay = new Set<string>();

  for (const part of message.parts) {
    if (part.type !== "source-url") continue;

    // Google trả cùng một trang cho nhiều truy vấn khác nhau là chuyện thường:
    // hỏi "giá vàng hôm nay" sinh ba truy vấn và cả ba cùng dẫn về một tờ báo.
    if (daThay.has(part.url)) continue;
    daThay.add(part.url);

    // Google gần như luôn điền `title` bằng TÊN MIỀN. Thiếu thì tự suy từ URL —
    // để nguyên link chuyển tiếp làm nhãn thì người đọc chỉ thấy
    // "vertexaisearch.cloud.google.com", thứ không nói lên nguồn nào cả.
    let nhan = part.title?.trim();
    if (!nhan) {
      try {
        nhan = new URL(part.url).hostname.replace(/^www\./, "");
      } catch {
        nhan = part.url;
      }
    }

    out.push({ url: part.url, title: nhan });
  }

  return out.length > 0 ? out : null;
}
