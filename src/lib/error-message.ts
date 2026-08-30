/**
 * Rút một câu mô tả từ THỨ ĐÃ ĐƯỢC NÉM RA, chứ không phải từ một Error.
 *
 * Ở riêng một file, không nằm trong `error-log.ts`, vì phía trình duyệt cũng
 * cần đúng hàm này — mà `error-log.ts` import `@/db`, thứ không bao giờ được
 * đi vào bundle client. Hai bản sao của logic này sẽ lệch nhau, và khi đó cùng
 * một lỗi sẽ có hai câu mô tả khác nhau tuỳ nó xảy ra ở đâu, tức là hai
 * fingerprint khác nhau, tức là việc gom nhóm hỏng đúng chỗ khó nhận ra nhất.
 *
 * JavaScript cho ném bất cứ thứ gì, và trong app này chuyện đó có thật: chuỗi
 * ném từ code cũ, object lỗi trần của `postgres`, `undefined` từ một promise bị
 * reject không tham số. `String(object)` cho ra "[object Object]" — vô dụng
 * đúng lúc cần nhất — nên object được JSON hoá.
 *
 * Hàm này KHÔNG BAO GIỜ được ném: cả hai chỗ gọi đều đang xử lý một lỗi khác.
 */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message.trim() || error.name || "Error";
  }
  if (typeof error === "string") {
    return error.trim() || "Lỗi không rõ (chuỗi rỗng)";
  }
  if (error === null || error === undefined) {
    return `Lỗi không rõ (${String(error)})`;
  }
  if (typeof error === "object") {
    try {
      return JSON.stringify(error) ?? String(error);
    } catch {
      // Object có vòng lặp tham chiếu, hoặc một getter tự ném.
      return String(error);
    }
  }
  return String(error);
}
