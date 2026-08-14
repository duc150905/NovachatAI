/**
 * Vá một đoạn markdown bị cắt giữa chừng thành markdown hợp lệ.
 *
 * Vì sao cần: trong lúc stream, phần chữ đã hiện chỉ là TIỀN TỐ của câu trả
 * lời. Đưa thẳng tiền tố đó cho trình phân tích markdown thì cú pháp dở dang
 * hiện ra sai — `**bo` thành dấu sao trần, một dấu ``` chưa đóng nuốt trọn
 * phần còn lại vào khối code.
 *
 * Đây là heuristic có chủ ý, không phải trình phân tích đầy đủ: nó chỉ xử lý
 * phần ĐUÔI đang bị cắt, vì phần phía trước đã từng là markdown hoàn chỉnh ở
 * các khung hình trước.
 */

/** Đếm số lần `sub` xuất hiện trong `s`. */
function countOf(s: string, sub: string): number {
  return s.split(sub).length - 1;
}

export function completePartialMarkdown(text: string): string {
  // 1. Khối code chưa đóng thì giữ lại HẲN, không hiện dở.
  //
  // Vừa tránh được lỗi nuốt phần còn lại, vừa là điều người dùng muốn: code
  // bật ra nguyên khối lúc đã đủ, chứ không gõ ra từng ký tự như văn xuôi.
  const fenceCount = countOf(text, "```");
  const out = fenceCount % 2 === 1 ? text.slice(0, text.lastIndexOf("```")) : text;

  // Chỉ vá phần sau khối code hoàn chỉnh cuối cùng: mọi thứ trước đó đã trọn
  // vẹn rồi, mà đụng vào thì lại đếm nhầm dấu ``` của chính khối code.
  const lastFence = out.lastIndexOf("```");
  const head = lastFence === -1 ? "" : out.slice(0, lastFence + 3);
  let tail = lastFence === -1 ? out : out.slice(lastFence + 3);

  // 2. Link/ảnh viết dở thì cắt bỏ, vì `[chữ](http` hiện ra rất khó coi.
  //
  // Chỉ cắt khi đoạn từ `[` cuối cùng CHẠY TỚI HẾT chuỗi và đúng là một link
  // đang viết dở: hoặc chưa đóng `]`, hoặc đã mở `(` mà chưa đóng `)`. Ngoặc
  // vuông bình thường trong văn xuôi (`a[0]`, `- [ ]`, chú thích trong ngoặc)
  // không phải link, và trước đây bị cắt mất sạch phần phía sau.
  const linkOpen = tail.lastIndexOf("[");
  if (linkOpen !== -1 && /^!?\[[^\]]*(\]\([^)]*)?$/.test(tail.slice(linkOpen))) {
    const from = linkOpen > 0 && tail[linkOpen - 1] === "!" ? linkOpen - 1 : linkOpen;
    tail = tail.slice(0, from);
  }

  // 3. Cặp nhấn mạnh chưa khép thì khép tạm, để chữ hiện ra đã có định dạng
  //    thay vì lòi dấu câu. Thứ tự quan trọng: xử lý `**` trước `*`.
  //
  // Dấu `*` đầu dòng là gạch đầu dòng, `_` nằm giữa chữ (user_id) thì GFM không
  // coi là nhấn mạnh — đếm cả hai vào sẽ thừa ra một dấu lạc lõng ở cuối câu.
  const forCount = tail
    .replace(/^[ \t]*[*+-][ \t]+/gm, "")
    .replace(/(?<=\w)_(?=\w)/g, "");
  const closers: string[] = [];
  if (countOf(tail, "`") % 2 === 1) closers.push("`");
  if (countOf(forCount, "**") % 2 === 1) closers.push("**");
  if (countOf(forCount.replace(/\*\*/g, ""), "*") % 2 === 1) closers.push("*");
  if (countOf(forCount, "__") % 2 === 1) closers.push("__");
  if (countOf(forCount.replace(/__/g, ""), "_") % 2 === 1) closers.push("_");

  return head + tail + closers.reverse().join("");
}
