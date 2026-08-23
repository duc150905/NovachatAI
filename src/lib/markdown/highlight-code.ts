/**
 * Tô màu cú pháp cho khối code — phần thuần, không JSX.
 *
 * Tách khỏi `markdown-content.tsx` để test được: Vitest ở dự án này chạy môi
 * trường `node`, không có DOM, nên logic nằm trong component là logic chỉ kiểm
 * được bằng cách đọc.
 *
 * ĐIỀU QUAN TRỌNG NHẤT VỀ THIẾT KẾ Ở ĐÂY: hàm này trả về một PHÂN HOẠCH ĐẦY ĐỦ
 * của chuỗi vào. Nối `text` của mọi mảnh lại phải ra đúng chuỗi ban đầu, không
 * thiếu một ký tự nào. Đó không phải chi tiết làm đẹp — nó là thứ chặn hẳn một
 * lớp lỗi.
 *
 * Bản cũ quét regex rồi bọc `<span>` quanh mỗi token khớp, còn phần KHÔNG khớp
 * thì đẩy ra ngoài dưới dạng văn bản trần. Mảnh trần đó không có màu nào cả nên
 * nó lấy màu mặc định của thẻ cha. Với code tiếng Anh thì phần không khớp chỉ là
 * dấu cách, nên chẳng ai thấy gì. Với tiếng Việt thì:
 *
 *     "chu"      ->  <ch u>                  một token, có màu
 *     "chủ"      ->  <ch> + trần:"ủ"         dấu rơi ra ngoài, thành trắng
 *     "tênBiến"  ->  <t> ê <nBi> ế <n>       băm thành năm mảnh
 *
 * vì mẫu nhận diện tên khi đó là `\b[a-zA-Z_]\w*\b` — `\w` chỉ là ASCII. Người
 * dùng thấy đúng những chữ có dấu bị trắng giữa dòng code có màu.
 *
 * Sửa mẫu cho hiểu Unicode là cần, nhưng chưa đủ: chừng nào còn khái niệm "phần
 * không khớp thì bỏ ra ngoài" thì ký tự lạ tiếp theo (chữ Nhật, emoji, ký hiệu
 * toán) lại tái diễn đúng lỗi này. Nên hàm trả về mọi mảnh, kể cả mảnh `plain`,
 * và chỗ gọi bọc span cho TẤT CẢ.
 */

export type TokenKind =
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "builtin"
  | "operator"
  | "function"
  | "variable"
  | "plain";

export type CodeToken = {
  text: string;
  kind: TokenKind;
};

const KEYWORDS = new Set([
  "async", "await", "break", "case", "catch", "class", "const", "continue",
  "default", "do", "else", "export", "extends", "finally", "for", "from",
  "function", "if", "import", "in", "instanceof", "interface", "let", "new",
  "private", "protected", "public", "return", "static", "switch", "this",
  "throw", "try", "type", "var", "void", "while", "int", "long", "float",
  "double", "char", "bool", "boolean",
]);

const BUILTINS = new Set([
  "string", "number", "true", "false", "null", "undefined",
]);

/**
 * `\p{L}` thay cho `a-zA-Z`, `\p{N}` thay cho phần số của `\w` — cần cờ `u`.
 *
 * KHÔNG dùng `\b` quanh phần tên nữa: ranh giới từ của JavaScript vẫn tính theo
 * ASCII, nên `\b` đặt cạnh một chữ có dấu lại cắt sai đúng chỗ vừa sửa. Bỏ `\b`
 * không mất gì, vì lớp ký tự đầu đã bắt buộc là chữ cái và phần đuôi đã ăn tham
 * hết chữ với số liền sau.
 */
const CODE_TOKEN_PATTERN = new RegExp(
  [
    "\\/\\/.*", // // bình luận
    "\\/\\*[\\s\\S]*?\\*\\/", // /* bình luận nhiều dòng */
    "#.*", // # bình luận (Python, shell)
    '"(?:\\\\.|[^"\\\\])*"', // "chuỗi"
    "'(?:\\\\.|[^'\\\\])*'", // 'chuỗi'
    "`(?:\\\\.|[^`\\\\])*`", // `chuỗi`
    "[\\p{L}_][\\p{L}\\p{N}_]*", // tên — hiểu Unicode
    "\\d+(?:\\.\\d+)?", // số
    "[+\\-*/%&|^!=<>:~;.,\\[\\]{}()]", // toán tử và dấu câu
  ].join("|"),
  "gu"
);

const IDENTIFIER_PATTERN = /^[\p{L}_][\p{L}\p{N}_]*$/u;

function classify(token: string, isFunctionCall: boolean): TokenKind {
  if (token.startsWith("//") || token.startsWith("/*") || token.startsWith("#")) {
    return "comment";
  }
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
    return "string";
  }
  if (/^\d/.test(token)) return "number";
  if (KEYWORDS.has(token)) return "keyword";
  if (BUILTINS.has(token)) return "builtin";
  if (/^[+\-*/%&|^!=<>:~;.,[\]{}()]$/.test(token)) return "operator";
  if (isFunctionCall) return "function";
  if (IDENTIFIER_PATTERN.test(token)) return "variable";
  return "plain";
}

/**
 * Cắt code thành các mảnh liền nhau, mỗi mảnh kèm loại của nó.
 *
 * Bất biến: `tokenizeCode(x).map(t => t.text).join("") === x` với MỌI x. Có test
 * riêng cho bất biến này, và đó là test quan trọng nhất của file — nó là thứ
 * bảo đảm không ký tự nào lọt ra ngoài mà không được tô màu.
 */
export function tokenizeCode(value: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let lastIndex = 0;

  for (const match of value.matchAll(CODE_TOKEN_PATTERN)) {
    const text = match[0];
    const index = match.index ?? 0;

    // Khoảng giữa hai token (dấu cách, xuống dòng, ký tự không thuộc mẫu nào)
    // vẫn là một mảnh có tên loại hẳn hoi, không phải thứ bị bỏ rơi.
    if (index > lastIndex) {
      tokens.push({ text: value.slice(lastIndex, index), kind: "plain" });
    }

    // Tên đứng ngay trước dấu "(" thì coi là lời gọi hàm.
    let isFunctionCall = false;
    if (IDENTIFIER_PATTERN.test(text) && !KEYWORDS.has(text) && !BUILTINS.has(text)) {
      isFunctionCall = /^\s*\(/.test(value.slice(index + text.length));
    }

    tokens.push({ text, kind: classify(text, isFunctionCall) });
    lastIndex = index + text.length;
  }

  if (lastIndex < value.length) {
    tokens.push({ text: value.slice(lastIndex), kind: "plain" });
  }

  return tokens;
}
