/**
 * Xếp hạng các đoạn. Mọi hàm ở đây làm việc trên CHỈ SỐ của đoạn, không biết gì
 * về database hay model.
 */

const words = (text: string) => text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];

/** Hai hằng số quen dùng của BM25: từ lặp lại bớt giá trị dần, đoạn dài bị trừ điểm. */
const K1 = 1.2;
const B = 0.75;

/**
 * Tìm theo từ khoá bằng BM25: đoạn chứa từ HIẾM của câu hỏi được điểm cao.
 *
 * Bù cho tìm theo nghĩa ở đúng chỗ nó yếu: mã, số điều, tên riêng. Không dùng tìm
 * kiếm có sẵn của Postgres vì nó không có cấu hình cho tiếng Việt.
 */
export function keywordRank(query: string, texts: string[]): number[] {
  const terms = new Set(words(query));
  const docs = texts.map((text) => {
    const counts = new Map<string, number>();
    const all = words(text);
    for (const word of all) if (terms.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
    return { counts, length: all.length };
  });
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / (docs.length || 1);

  const weight = new Map<string, number>();
  for (const term of terms) {
    const containing = docs.filter((doc) => doc.counts.has(term)).length;
    weight.set(term, Math.log(1 + (docs.length - containing + 0.5) / (containing + 0.5)));
  }

  return docs
    .map((doc, index) => {
      let score = 0;
      for (const [term, count] of doc.counts) {
        score += (weight.get(term)! * count * (K1 + 1)) / (count + K1 * (1 - B + (B * doc.length) / average));
      }
      return { index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.index);
}

/**
 * Gộp nhiều bảng xếp hạng (Reciprocal Rank Fusion). Chỉ dùng THỨ HẠNG chứ không
 * dùng điểm: điểm BM25 và khoảng cách vector ở hai thang đo khác nhau, cộng thẳng
 * thì bên nào số to hơn bên đó thắng. 60 là hằng số thông dụng của cách này.
 */
export function fuseRanks(rankings: number[][]): number[] {
  const scores = new Map<number, number>();
  for (const ranking of rankings) {
    ranking.forEach((index, rank) => scores.set(index, (scores.get(index) ?? 0) + 1 / (60 + rank)));
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([index]) => index);
}

/**
 * Chọn đoạn gửi cho model, trả về theo thứ tự trong tài liệu. `minimum` là số đoạn
 * tối thiểu của từng tệp, để câu "so sánh hai tệp" không mất hẳn một bên. Phần này
 * được giữ kể cả khi tổng của nó vượt `limit`.
 */
export function pickPassages(
  ranking: number[],
  documentOf: number[],
  options: { limit: number; minimum: number[] }
): number[] {
  const picked = new Set<number>();
  const taken = new Map<number, number>();
  for (const index of ranking) {
    const count = taken.get(documentOf[index]) ?? 0;
    if (count >= options.minimum[documentOf[index]]) continue;
    taken.set(documentOf[index], count + 1);
    picked.add(index);
  }
  for (const index of ranking) {
    if (picked.size >= options.limit) break;
    picked.add(index);
  }
  return [...picked].sort((a, b) => a - b);
}
