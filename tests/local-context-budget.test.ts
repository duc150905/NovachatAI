import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import { ANSWER_RESERVE_TOKENS, LOCAL_CONTEXT_TOKENS, MAX_LOCAL_DOCS_TOKENS, textTokens } from "@/lib/local-context";
import { localModelMessages } from "@/lib/model-provider";

/**
 * Ollama tràn ngữ cảnh thì cắt phần ĐẦU prompt mà không báo gì, nên chữ trong
 * tệp phải có trần chung cho cả lượt chat, không phải trần riêng từng tệp.
 */
const file = (filename: string, text: string, mediaType = "text/plain") => ({
  type: "file" as const,
  mediaType,
  filename,
  data: `data:${mediaType};base64,${Buffer.from(text, "utf8").toString("base64")}`,
});
const ask = (...parts: object[]) =>
  ({ role: "user", content: [...parts, { type: "text", text: "tóm tắt" }] }) as ModelMessage;

type Part = { type: string; text?: string; filename?: string; data?: string };
const partsOf = (message: ModelMessage) => message.content as unknown as Part[];
const read = (part: Part) =>
  part.type === "text" ? part.text! : Buffer.from(part.data!.slice(part.data!.indexOf(",") + 1), "base64").toString("utf8");
const total = (messages: ModelMessage[]) =>
  messages.flatMap(partsOf).reduce((sum, part) => sum + textTokens(read(part)), 0);
const run = (...messages: ModelMessage[]) => localModelMessages(messages, { keepImages: false });

const PROSE = "Doanh thu quý ba tăng trưởng ổn định. ";
const LONG = PROSE.repeat(650); // ~24.700 ký tự
const CSV = Array.from({ length: 1000 }, (_, i) => `2026-11-03,${1000 + i},${i * 7919},50`).join("\n");

describe("textTokens — khớp số đo thật trên GPU", () => {
  it("chữ thường ~3,5 ký tự một token, bảng số ~1", () => {
    expect(LONG.length / textTokens(LONG)).toBeCloseTo(3.5, 1);
    expect(CSV.length / textTokens(CSV)).toBeLessThan(1.1);
  });
});

describe("localModelMessages — ngân sách chữ trong tệp", () => {
  it("tệp vừa trần thì giữ nguyên", () => {
    const message = ask(file("a.txt", PROSE.repeat(100)));
    expect(run(message)).toEqual([message]);
  });

  it.each([
    ["ba tài liệu dài", [file("a.txt", LONG), file("b.txt", LONG), file("c.txt", LONG)]],
    ["một CSV toàn số", [file("so.csv", CSV, "text/csv")]],
    ["một tệp chữ rất lớn", [file("to.md", PROSE.repeat(20_000), "text/markdown")]],
  ])("%s: nằm trong trần, tệp nào cũng còn và ghi rõ đã cắt", (_name, files) => {
    const [out] = run(ask(...files));
    expect(total([out])).toBeLessThanOrEqual(MAX_LOCAL_DOCS_TOKENS + 50);
    const kept = partsOf(out).filter((part) => part.type === "file");
    expect(kept.map((part) => part.filename)).toEqual(files.map((f) => f.filename));
    for (const part of kept) expect(read(part)).toContain("CẮT BỚT");
  });

  it("tệp ngắn đi cùng tệp dài thì giữ trọn tệp ngắn", () => {
    const [out] = run(ask(file("dai.txt", LONG.repeat(2)), file("ngan.txt", PROSE)));
    expect(read(partsOf(out)[1])).toBe(PROSE);
  });

  it("hết chỗ: ưu tiên tệp của tin mới, tệp cũ thành ghi chú có tên", () => {
    const out = run(ask(file("cu.txt", LONG)), { role: "assistant", content: "ok" }, ask(file("moi.txt", LONG.repeat(2))));
    expect(partsOf(out[2])[0].type).toBe("file");
    expect(partsOf(out[0])[0]).toMatchObject({ type: "text" });
    expect(read(partsOf(out[0])[0])).toContain('"cu.txt"');
  });

  it("chữ trò chuyện đã nhiều thì phần của tệp co lại, cả lượt vẫn vừa ngữ cảnh", () => {
    const chat = ask({ type: "text", text: PROSE.repeat(1000) });
    const out = run(chat, { role: "assistant", content: "ok" }, ask(file("a.txt", LONG)));
    expect(total([out[0], out[2]])).toBeLessThanOrEqual(LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS);
  });
});

/**
 * Tài liệu của tin vừa gửi được ưu tiên hơn lịch sử cũ: gửi tệp thì gần như
 * chắc câu hỏi là về tệp đó. Nhưng lượt ngay trước luôn được giữ — "so tệp này
 * với cái lúc nãy" cần nó — và lịch sử chỉ nhường chỗ khi tệp thật sự cần.
 */
describe("localModelMessages — lịch sử cũ nhường chỗ cho tài liệu mới", () => {
  const reply = (text: string) => ({ role: "assistant", content: text }) as ModelMessage;
  const say = (text: string) => ask({ type: "text", text });
  // Bốn lượt cũ, mỗi lượt ~1.400 token: cộng lại gần đủ trần lịch sử của Nova.
  const OLD_TURNS = Array.from({ length: 4 }, (_, i) => [say(`lượt ${i}: ${PROSE.repeat(70)}`), reply(PROSE.repeat(60))]).flat();
  const HUGE = PROSE.repeat(1500); // ~57.000 ký tự, dài hơn hẳn trần tài liệu
  const all = (messages: ModelMessage[]) =>
    messages.reduce(
      (sum, message) => sum + (typeof message.content === "string" ? textTokens(message.content) : total([message])),
      0
    );
  const fileTokens = (message: ModelMessage) =>
    partsOf(message).filter((part) => part.type === "file").reduce((sum, part) => sum + textTokens(read(part)), 0);

  it("tệp mới dài: bỏ lượt cũ nhất, tệp được gần đủ trần, lượt ngay trước còn nguyên", () => {
    const out = run(...OLD_TURNS, ask(file("dai.txt", HUGE)));
    const newest = out[out.length - 1];

    expect(fileTokens(newest)).toBeGreaterThan(MAX_LOCAL_DOCS_TOKENS - 300);
    expect(out.length).toBeLessThan(OLD_TURNS.length + 1);
    // Lượt ngay trước (user + assistant) luôn còn.
    expect(out.slice(-3, -1)).toEqual(OLD_TURNS.slice(-2));
    expect(all(out)).toBeLessThanOrEqual(LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS);
  });

  it("tệp mới ngắn: lịch sử giữ nguyên", () => {
    const newest = ask(file("ngan.txt", PROSE.repeat(100)));
    expect(run(...OLD_TURNS, newest)).toEqual([...OLD_TURNS, newest]);
  });

  it("tin mới không có tệp: lịch sử giữ nguyên", () => {
    const newest = say("còn gì nữa không?");
    expect(run(...OLD_TURNS, newest)).toEqual([...OLD_TURNS, newest]);
  });

  it("chỉ bỏ đúng phần cần: còn chỗ thì giữ lượt cũ hơn", () => {
    // Tệp ~9.400 token + lịch sử ~5.600 vượt ngữ cảnh một chút: chỉ cần bỏ
    // một lượt cũ, không phải tất cả.
    const out = run(...OLD_TURNS, ask(file("vua.txt", PROSE.repeat(870))));
    expect(out.length).toBeGreaterThan(3);
    expect(out.length).toBeLessThan(OLD_TURNS.length + 1);
  });

  it("lượt ngay trước rất dài vẫn được giữ, tệp co lại cho vừa", () => {
    const out = run(say(PROSE.repeat(900)), reply("ok"), ask(file("dai.txt", HUGE)));
    expect(out).toHaveLength(3);
    expect(all(out)).toBeLessThanOrEqual(LOCAL_CONTEXT_TOKENS - ANSWER_RESERVE_TOKENS);
  });
});

describe("localModelMessages — ghi chú cắt bớt nói đọc tới trang nào", () => {
  it("tệp có đánh dấu trang: ghi chú nêu trang cuối đã đọc và tổng số trang", () => {
    const pages = Array.from({ length: 60 }, (_, i) => `--- Trang ${i + 1} ---\n${PROSE.repeat(30)}`).join("\n\n");
    const [out] = run(ask(file("slide.pdf.txt", `[Nội dung trích từ tệp "slide.pdf" (60 trang).]\n\n${pages}`)));
    const text = read(partsOf(out)[0]);
    const lastPage = Math.max(...[...text.matchAll(/--- Trang (\d+) ---/g)].map((m) => Number(m[1])));

    expect(lastPage).toBeLessThan(60);
    expect(text).toContain(`chỉ đọc tới trang ${lastPage} trên tổng 60 trang`);
    // Tóm tắt là câu hỏi về CẢ tệp: model phải nói ra là chưa đọc hết.
    expect(text).toMatch(/tóm tắt/i);
  });

  it("tệp không có trang (txt, Word): ghi chú chung như cũ", () => {
    const [out] = run(ask(file("dai.txt", PROSE.repeat(3000))));
    expect(read(partsOf(out)[0])).toContain("CẮT BỚT");
    expect(read(partsOf(out)[0])).not.toContain("đọc tới trang");
  });
});
