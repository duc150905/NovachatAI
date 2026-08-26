/**
 * Cắt một đoạn chữ quanh chỗ khớp, để kết quả tìm kiếm cho thấy NGỮ CẢNH thay
 * vì chỉ mấy chữ đầu tin nhắn.
 *
 * Tách khỏi `chat/actions.ts` vì file đó khai `"use server"` — mà file
 * "use server" chỉ được export hàm async, nên một hàm thuần nằm trong đó thì
 * không cách nào test được.
 */

/** Số ký tự lấy mỗi bên chỗ khớp. Đủ để đọc ra câu, đủ ngắn để vừa một dòng. */
const PADDING = 60;

export function snippetAround(content: string, query: string): string {
  const at = content.toLowerCase().indexOf(query.toLowerCase());

  // Không tìm thấy thì lấy phần đầu — vẫn hơn là trả về chuỗi rỗng. Xảy ra khi
  // Postgres và JavaScript so chữ hoa/thường khác nhau ở vài ký tự hiếm.
  if (at < 0) return collapse(content.slice(0, PADDING * 2));

  const start = Math.max(0, at - PADDING);
  const end = Math.min(content.length, at + query.length + PADDING);

  return (
    (start > 0 ? "…" : "") +
    collapse(content.slice(start, end)) +
    (end < content.length ? "…" : "")
  );
}

/**
 * Gộp mọi khoảng trắng thành một dấu cách.
 *
 * Tin nhắn là markdown nhiều dòng; giữ nguyên xuống dòng thì một kết quả tìm
 * kiếm cao ba dòng và cả danh sách nhảy loạn.
 */
function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
