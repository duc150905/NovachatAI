import { beforeAll, describe, expect, it } from "vitest";
import { textTokens, MAX_LOCAL_DOCS_TOKENS } from "@/lib/local-context";
import { DOCUMENTS, documentPages, readQuestions } from "../eval/documents";
import { gradeAnswer, type Question } from "../eval/grade";

const questions = readQuestions();
const pages: Record<string, string[]> = {};
beforeAll(async () => {
  for (const name of Object.keys(DOCUMENTS)) pages[name] = await documentPages(name);
});

/** Chữ ở đúng các trang ghi trong câu hỏi, hoặc cả tài liệu khi không có trang. */
function evidence(q: Question): string {
  const doc = pages[q.doc];
  return (q.pages.length > 0 ? q.pages.map((page) => doc[page - 1]) : doc).join("\n");
}

describe("bộ đề", () => {
  it("đủ số câu mỗi loại, id không trùng", () => {
    const score = questions.filter((q) => q.set === "score");
    const count = (kind: string) => score.filter((q) => q.kind === kind).length;
    expect(["detail", "lookup", "multi", "none", "short"].map(count)).toEqual([18, 6, 6, 6, 4]);
    expect(questions.filter((q) => q.set === "tune")).toHaveLength(10);
    expect(new Set(questions.map((q) => q.id)).size).toBe(50);
  });

  // Đáp án gõ nhầm, hay ghi nhầm trang, thì mọi model đều bị chấm oan.
  it.each(questions.filter((q) => q.kind !== "none").map((q) => [q.id, q] as const))(
    "%s: đáp án có thật ở đúng trang đã ghi",
    (_, q) => {
      expect(q.must.length).toBeGreaterThan(0);
      expect(gradeAnswer(q, evidence(q)).missing).toEqual([]);
    }
  );

  it("câu không có đáp án thì không ghi đáp án", () => {
    for (const q of questions.filter((q) => q.kind === "none")) {
      expect(q.must).toEqual([]);
      expect(q.pages).toEqual([]);
    }
  });

  it("ba tài liệu dài vượt ngân sách của Nova, tệp ngắn thì không", () => {
    const tokens = (name: string) => textTokens(pages[name].join("\n"));
    expect(tokens("bo-luat-lao-dong-2019.pdf")).toBeGreaterThan(MAX_LOCAL_DOCS_TOKENS);
    expect(tokens("so-tay-khach-san.pdf")).toBeGreaterThan(MAX_LOCAL_DOCS_TOKENS);
    expect(tokens("so-tay-novachat.docx")).toBeGreaterThan(MAX_LOCAL_DOCS_TOKENS);
    expect(tokens("noi-quy-ngan.txt")).toBeLessThan(2000);
  });

  it("đáp án rải từ đầu tới cuối tài liệu", () => {
    const thirds = [0, 0, 0];
    for (const q of questions.filter((q) => q.set === "score")) {
      for (const page of q.pages) thirds[Math.min(2, Math.floor(((page - 1) / pages[q.doc].length) * 3))]++;
    }
    expect(Math.min(...thirds)).toBeGreaterThanOrEqual(4);
  });
});
