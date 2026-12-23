/** `npm run eval:report [-- --wrong]`: bảng điểm; `--wrong` in cả những câu bị chấm sai để đọc lại. */
import { CONFIGS, type Row } from "./ask";
import { DOCUMENTS, readQuestions } from "./documents";
import { citesRightPage, gradeAnswer, type Question, type QuestionKind } from "./grade";
import { readReviews, readRows } from "./results";

const KINDS: QuestionKind[] = ["detail", "lookup", "multi", "none", "short"];
const questions = new Map(readQuestions().map((q) => [q.id, q]));
const reviews = readReviews();

const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const isCorrect = (q: Question, row: Row) =>
  reviews[`${row.config}/${row.id}`]?.correct ?? gradeAnswer(q, row.answer).correct;

const lines = [
  `| Cách trả lời | ${KINDS.join(" | ")} | Tổng | Gửi đúng trang | Nêu đúng trang | Chờ chữ đầu (giữa) | Token vào (giữa) |`,
  `|---|${"---|".repeat(KINDS.length + 5)}`,
];
for (const config of CONFIGS) {
  const graded = readRows(config).flatMap((row) => {
    const q = questions.get(row.id);
    return q?.set === "score" ? [{ q, row, correct: isCorrect(q, row) }] : [];
  });
  if (graded.length === 0) continue;
  const score = (items: typeof graded) => `${items.filter((item) => item.correct).length}/${items.length}`;

  // Chỉ biết được khi model nhận chữ có đánh dấu trang; Gemini nhận nguyên tệp thì không.
  const paged = graded.filter(({ q }) => q.pages.length > 0);
  const sent = paged.filter(({ q, row }) => q.pages.every((page) => row.pagesSent.includes(page)));
  const seesPages = graded.some(({ row }) => row.pagesSent.length > 0);
  // Trích trang chỉ đáng đếm ở câu trả lời đúng: trang của một câu bịa không nói lên gì.
  const cited = graded
    .filter((item) => item.correct)
    .map(({ q, row }) => citesRightPage(q, row.answer, DOCUMENTS[q.doc].printedOffset))
    .filter((value) => value !== null);
  // Chỉ tài liệu dài: câu hỏi tệp ngắn lúc nào cũng nhanh, trộn vào thì số giữa vô nghĩa.
  const fresh = graded.filter(({ q, row }) => q.kind !== "short" && row.cachedTokens < row.inputTokens / 2);
  lines.push(
    `| ${config} (${graded[0].row.model}) | ${KINDS.map((kind) => score(graded.filter(({ q }) => q.kind === kind))).join(" | ")} | ` +
      `**${score(graded)}** | ${seesPages ? `${sent.length}/${paged.length}` : "–"} | ${cited.filter(Boolean).length}/${cited.length} | ` +
      `${fresh.length > 0 ? `${(median(fresh.map(({ row }) => (row.prepareMs ?? 0) + row.firstTextMs)) / 1000).toFixed(1)}s (${fresh.length} câu)` : "–"} | ` +
      `${median(graded.map(({ row }) => row.inputTokens))} |`
  );

  if (process.argv.includes("--wrong")) {
    for (const { q, row, correct } of graded) {
      if (correct && q.kind !== "none") continue;
      const { missing } = gradeAnswer(q, row.answer);
      console.log(
        `\n### ${config}/${q.id} [${q.kind}] ${correct ? "đúng" : "SAI"} — ${q.question}\n` +
          `thiếu: ${JSON.stringify(missing)}; trang ${q.pages} ${q.pages.every((page) => row.pagesSent.includes(page)) ? "có" : "KHÔNG"} được gửi\n${row.answer}`
      );
    }
  }
}
console.log("\n" + lines.join("\n"));
