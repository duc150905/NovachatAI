import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildPrompt, promptText } from "../eval/ask";
import { readDocument } from "../eval/documents";
import type { Question } from "../eval/grade";
import { pagesInPrompt } from "../eval/grade";
import { prepareDatabase } from "../eval/search";
import { closeTestDb, resetTables } from "./helpers/db";

// Không có GPU ở đây: phần tìm đoạn tự lùi về chỉ dùng từ khoá.
// Nạp ngầm giãn nhịp theo phút thật.
vi.mock("node:timers/promises", () => ({ setTimeout: async () => {} }));
vi.mock("@/lib/rag/rephrase", () => ({ rephraseForDocument: async () => null }));
vi.mock("@/lib/rag/embed", () => ({
  geminiEmbedder: {
    model: "gemini-embedding-2",
    embed: async (texts: string[]) => ({ vectors: texts.map(() => Array(1024).fill(0.5)), tokens: null }),
  },
  novaEmbedder: {
    model: "bge-m3",
    embed: async () => {
      throw new Error("không có GPU");
    },
  },
}));

beforeAll(prepareDatabase);
afterAll(async () => {
  // `npm run eval` dùng đúng database này: để lại vector giả thì lượt chấm thật tìm
  // bằng chúng mà không báo gì (đã xảy ra 24/12/2026).
  await resetTables();
  await closeTestDb();
});

const question = (doc: string): Question => ({
  id: "x",
  set: "tune",
  kind: "detail",
  doc,
  question: "Người giúp việc báo trước mấy ngày?",
  must: [["15 ngày"]],
  pages: [65],
});

// Cả bộ điểm dựa trên việc model nhận đúng thứ app gửi. Sai ở đây thì mọi con số
// phía sau đều nói về một thứ khác, mà nhìn vẫn hợp lý.
describe("buildPrompt", () => {
  it("nova nhận chữ từng trang, bị cắt giữa chừng và có ghi chú", async () => {
    const { link, messages, system } = await buildPrompt("nova", question("bo-luat-lao-dong-2019.pdf"));
    const text = promptText(messages);
    expect(link.provider).toBe("ollama");
    expect(system).toContain("NovaChat AI");
    expect(pagesInPrompt(text)).toContain(1);
    expect(pagesInPrompt(text)).not.toContain(90);
    expect(text).toContain("CẮT BỚT");
    expect(text).toContain("Người giúp việc báo trước mấy ngày?");
  });

  it("gemini nhận PDF nguyên bytes", async () => {
    const { link, messages } = await buildPrompt("gemini", question("bo-luat-lao-dong-2019.pdf"));
    expect(link.provider).toBe("google");
    const { content } = messages[0];
    const file = typeof content === "string" ? undefined : content.find((part) => part.type === "file");
    if (file?.type !== "file") throw new Error("không có part tệp");
    expect(file.mediaType).toBe("application/pdf");
    const bytes = Buffer.from(String(file.data).split(",").at(-1)!, "base64");
    expect(bytes.equals(readDocument("bo-luat-lao-dong-2019.pdf"))).toBe(true);
  });

  it("nova-khong-tep không nhận gì từ tài liệu", async () => {
    const { messages } = await buildPrompt("nova-khong-tep", question("noi-quy-ngan.txt"));
    expect(promptText(messages)).toBe("Người giúp việc báo trước mấy ngày?");
  });

  it("tệp ngắn tới Nova trọn vẹn", async () => {
    const { messages } = await buildPrompt("nova", question("noi-quy-ngan.txt"));
    expect(promptText(messages)).toContain("cô Hạnh (buổi sáng)");
    expect(promptText(messages)).not.toContain("CẮT BỚT");
  });

  it("nova-rag nhận các đoạn trích, có trang nằm sau chỗ bị cắt", async () => {
    const { messages } = await buildPrompt("nova-rag", {
      ...question("bo-luat-lao-dong-2019.pdf"),
      question: "Lao động là người giúp việc gia đình đơn phương chấm dứt hợp đồng phải báo trước mấy ngày?",
    });
    expect(promptText(messages)).toContain("KHÔNG phải cả tệp");
    expect(pagesInPrompt(promptText(messages))).toContain(65);
  });

  it("gemini-rag nhận đoạn trích của tệp chỉ có chữ, và nguyên tệp khi tệp có hình", async () => {
    const mediaTypes = async (doc: string) =>
      (await buildPrompt("gemini-rag", question(doc))).messages.flatMap(({ content }) =>
        typeof content === "string" ? [] : content.flatMap((part) => (part.type === "file" ? [part.mediaType] : []))
      );
    expect(await mediaTypes("bo-luat-lao-dong-2019.pdf")).toEqual(["text/plain"]);
    expect(await mediaTypes("so-tay-khach-san.pdf")).toEqual(["application/pdf"]);
  });

  it("từ chối database không nằm trên máy này", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://a:b@db.example.com/x");
    await expect(prepareDatabase()).rejects.toThrow("Docker");
    vi.unstubAllEnvs();
  });
});
