/**
 * `npm run eval -- --config nova --set score [--limit 2]`
 *
 * Hỏi model THẬT từng câu, ghi kết quả sau mỗi câu; chạy lại thì bỏ qua câu đã
 * có. Muốn hỏi lại từ đầu thì xoá tệp trong `eval/results/`. Không đụng database
 * thật: cấu hình có RAG lưu vector vào database Docker ở máy.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { APICallError } from "ai";
import { wakeSelfHosted } from "@/lib/model-provider";
import { MODEL_TIERS } from "@/lib/models";
import { ask, CONFIGS, type Config, usesSearch } from "./ask";
import { readQuestions } from "./documents";
import { gradeAnswer, type Question } from "./grade";
import { readRows, writeRows } from "./results";
import { prepareDatabase } from "./search";

const GEMINI_GAP_MS = 8000;
const QUOTA_WAIT_MS = 60_000;
const MAX_TRIES = 3;

/**
 * Xen kẽ tài liệu, để một lượt chạy dở vẫn có câu của mọi tài liệu. KHÔNG tránh
 * được việc Ollama nhớ phần đã đọc: nó nhớ nhiều tài liệu cùng lúc (đo 23/12/2026),
 * nên report.ts tự bỏ những câu đó khi tính thời gian chờ.
 */
function interleave(questions: Question[]): Question[] {
  const byDoc = [...Map.groupBy(questions, (q) => q.doc).values()];
  const out: Question[] = [];
  for (let i = 0; out.length < questions.length; i++) {
    for (const group of byDoc) if (group[i]) out.push(group[i]);
  }
  return out;
}

async function main() {
  const { values } = parseArgs({
    options: { config: { type: "string" }, set: { type: "string", default: "score" }, limit: { type: "string" } },
  });
  const config = values.config as Config;
  if (!CONFIGS.includes(config) || !["score", "tune"].includes(values.set)) {
    throw new Error(`Cần --config ${CONFIGS.join(" | ")} và --set score | tune`);
  }

  const rows = readRows(config);
  const done = new Set(rows.map((row) => row.id));
  const todo = interleave(readQuestions().filter((q) => q.set === values.set))
    .filter((q) => !done.has(q.id))
    .slice(0, values.limit ? Number(values.limit) : undefined);
  if (todo.length === 0) return console.log("Không còn câu nào để hỏi.");

  if (usesSearch(config)) await prepareDatabase();
  // Đánh thức GPU TRƯỚC khi dựng prompt: với RAG, dựng prompt đã cần tới GPU.
  const isLocal = !config.startsWith("gemini");
  if (isLocal) {
    const link = MODEL_TIERS.local.chain[0];
    const wake = await wakeSelfHosted(link);
    if (wake.state !== "ready") throw new Error(`GPU không dậy: ${JSON.stringify(wake)}`);
  }

  for (const [index, q] of todo.entries()) {
    for (let attempt = 1; ; attempt++) {
      try {
        const row = await ask(config, q);
        if (row.finishReason !== "stop" && attempt < MAX_TRIES) {
          console.log(`${q.id} ngừng giữa chừng: ${row.finishReason}, ${row.outputTokens} token. Hỏi lại.`);
          await sleep(GEMINI_GAP_MS);
          continue;
        }
        rows.push(row);
        writeRows(config, rows);
        const mark = gradeAnswer(q, row.answer).correct ? "đúng" : "SAI ";
        console.log(`${index + 1}/${todo.length} ${q.id} ${mark} ${((row.prepareMs ?? 0) / 1000).toFixed(1)}+${(row.firstTextMs / 1000).toFixed(1)}s ${row.inputTokens} token, trang ${q.pages.every((page) => row.pagesSent.includes(page)) ? "có" : "KHÔNG"}`);
        break;
      } catch (error) {
        const status = APICallError.isInstance(error) ? error.statusCode : undefined;
        // Chỉ in mã lỗi và câu báo lỗi: đối tượng lỗi của SDK mang theo cả nội dung đã gửi.
        console.log(`${q.id} lỗi lần ${attempt}: ${status ?? ""} ${error instanceof Error ? error.message.slice(0, 200) : ""}`);
        if (attempt === MAX_TRIES) throw new Error("Dừng ở đây. Chạy lại lệnh này để tiếp tục.");
        await sleep(status === 429 ? QUOTA_WAIT_MS : 5000);
      }
    }
    if (!isLocal) await sleep(GEMINI_GAP_MS);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
