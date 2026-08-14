/**
 * Vá một đoạn markdown bị cắt giữa chừng thành markdown hợp lệ.
 *
 * Vì sao cần: trong lúc stream, phần chữ đã hiện chỉ là TIỀN TỐ của câu trả
 * lời. Đưa thẳng tiền tố đó cho trình phân tích markdown thì cú pháp dở dang
 * hiện ra sai — `**bo` thành dấu sao trần, một dấu ``` chưa đóng nuốt trọn
 * phần còn lại vào khối code.
 *
 * Khối code chưa đóng thì được ĐÓNG TẠM (không phải giữ lại hẳn), để khung
 * code cùng phần tô màu cú pháp hiện ra ngay khi dòng mở fence gõ xong, và
 * chữ chảy dần vào bên trong. Chỉ dòng mở fence đang gõ dở (chưa xuống dòng)
 * là còn bị giữ lại, vì lúc đó chưa biết hết tên ngôn ngữ để dựng nhãn.
 *
 * Đây là heuristic có chủ ý, không phải trình phân tích đầy đủ: nó chỉ xử lý
 * phần ĐUÔI đang bị cắt, vì phần phía trước đã từng là markdown hoàn chỉnh ở
 * các khung hình trước.
 */

/** Đếm số lần `sub` xuất hiện trong `s`. */
function countOf(s: string, sub: string): number {
  return s.split(sub).length - 1;
}

interface FenceScan {
  /** Vị trí bắt đầu của khối code đang mở dở; -1 nếu không có khối nào đang mở. */
  unclosedAt: number;
  /** Vị trí ngay sau dòng fence ĐÓNG cuối cùng; 0 nếu chưa khối nào đóng. */
  lastClosedEnd: number;
  /** Dấu fence đang mở (``` hoặc ~~~~ ...), để đóng tạm cho khớp. */
  openMarker: string | null;
}

/**
 * Quét fence theo TỪNG DÒNG thay vì đếm chuỗi ```.
 *
 * Đếm chuỗi thì sai ở hai chỗ: fence bốn dấu (````js — model dùng khi trong ví
 * dụ có sẵn fence ba dấu) bị đếm thành nhiều lần, và dấu ``` nằm trong NỘI DUNG
 * khối code cũng bị tính là fence.
 */
function scanFences(text: string): FenceScan {
  let open: string | null = null;
  let unclosedAt = -1;
  let lastClosedEnd = 0;
  let pos = 0;

  for (const line of text.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (open === null) {
        open = marker;
        unclosedAt = pos;
      } else if (marker[0] === open[0] && marker.length >= open.length) {
        // Fence đóng phải cùng loại ký tự và dài ít nhất bằng fence mở.
        open = null;
        unclosedAt = -1;
        lastClosedEnd = pos + line.length;
      }
    }
    pos += line.length + 1;
  }

  return { unclosedAt, lastClosedEnd, openMarker: open };
}

/** Vá phần đuôi đang bị cắt: bảng, link, cặp nhấn mạnh. */
function repairTail(out: string, lastClosedEnd: number): string {
  // Chỉ vá phần sau khối code hoàn chỉnh cuối cùng: mọi thứ trước đó đã trọn
  // vẹn rồi, mà đụng vào thì lại đếm nhầm dấu ` của chính khối code.
  const head = out.slice(0, Math.min(lastClosedEnd, out.length));
  let tail = out.slice(head.length);

  // 2. Bảng: GFM chỉ dựng được bảng khi đã có dòng phân cách (|---|---|). Trước
  //    lúc đó dòng tiêu đề hiện ra thành một đoạn văn đầy dấu `|`, rồi nhảy phắt
  //    thành bảng có viền — giữ lại cả cụm cho tới khi đủ dòng phân cách.
  //
  //    Khi bảng đã hợp lệ rồi thì chỉ giữ lại dòng cuối đang gõ dở, để mỗi hàng
  //    hiện ra trọn vẹn thay vì mọc dần từng ô.
  const isDelimiterRow = (line: string) => line.includes("-") && /^[\s|:-]+$/.test(line);
  const tailLines = tail.split("\n");
  let runStart = tailLines.length;
  while (runStart > 0 && /^\s*\|/.test(tailLines[runStart - 1])) runStart--;
  if (runStart < tailLines.length) {
    if (!tailLines.slice(runStart).some(isDelimiterRow)) {
      tail = tailLines.slice(0, runStart).join("\n");
    } else if (!tail.endsWith("\n")) {
      tail = tailLines.slice(0, tailLines.length - 1).join("\n") + "\n";
    }
  }

  // 3. Link/ảnh viết dở thì cắt bỏ, vì `[chữ](http` hiện ra rất khó coi.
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

  // 4. Cặp nhấn mạnh chưa khép thì khép tạm, để chữ hiện ra đã có định dạng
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

export function completePartialMarkdown(text: string): string {
  const { unclosedAt, lastClosedEnd, openMarker } = scanFences(text);

  if (unclosedAt !== -1 && openMarker) {
    const openLineEnd = text.indexOf("\n", unclosedAt);

    // Dòng mở fence còn đang gõ dở (chưa xuống dòng) — chưa biết là ngôn ngữ gì,
    // mà dựng khung lúc này thì tên ngôn ngữ sẽ mọc dần ra trên nhãn. Giữ lại
    // đúng dòng đó, chỉ tới khi hết dòng mới dựng khung.
    if (openLineEnd === -1) return repairTail(text.slice(0, unclosedAt), lastClosedEnd);

    // Đóng tạm để khung code dựng lên NGAY và chữ chảy dần bên trong, thay vì
    // giấu sạch rồi quăng cả khối ra một lúc. Phần trước fence đã trọn vẹn rồi
    // (nó nằm trước một fence, không phải mép đang bị cắt) nên không cần vá thêm.
    return text + (text.endsWith("\n") ? "" : "\n") + openMarker;
  }

  return repairTail(text, lastClosedEnd);
}
