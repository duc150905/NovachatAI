import type { UIMessage } from "ai";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV3 } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog, tokenUsage } from "@/db/schema";
import { rephraseForDocument } from "@/lib/rag/rephrase";
import { isFollowUpToSearch, rewriteSearchQuery } from "@/lib/search-rewrite";

const USER = "11111111-1111-1111-1111-111111111111";

const model = vi.hoisted(() => ({
  reply: "" as string | Error,
  prompt: "",
  hang: false,
}));
vi.mock("@ai-sdk/google", () => ({
  google: () =>
    new MockLanguageModelV3({
      doGenerate: async ({ prompt, abortSignal }) => {
        model.prompt = JSON.stringify(prompt);
        if (model.hang) {
          await new Promise((_, reject) =>
            abortSignal?.addEventListener("abort", () => reject(abortSignal.reason))
          );
        }
        if (model.reply instanceof Error) throw model.reply;
        return {
          content: [{ type: "text", text: model.reply }],
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 200, noCache: 200, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 9, text: 9, reasoning: 0 },
          },
          warnings: [],
        };
      },
    }),
}));

const user = (text: string): UIMessage => ({ id: text, role: "user", parts: [{ type: "text", text }] });
const answer = (text: string, searched = false): UIMessage => ({
  id: text,
  role: "assistant",
  parts: [
    { type: "text", text },
    ...(searched ? [{ type: "source-url" as const, sourceId: "web-1", url: "https://sjc.com.vn", title: "sjc" }] : []),
  ],
});
const GOLD = [user("giá vàng hôm nay"), answer("Vàng SJC bán ra 135 triệu.", true)];

describe("isFollowUpToSearch", () => {
  it("câu ngắn ngay sau một lượt có tìm web", () => {
    expect(isFollowUpToSearch(GOLD, "nó tăng bao nhiêu?")).toBe(true);
  });

  it("cách một lượt không tìm web vẫn còn tính", () => {
    expect(isFollowUpToSearch([...GOLD, user("cảm ơn"), answer("Dạ.")], "còn SJC thì sao?")).toBe(true);
  });

  it("cách hai lượt thì thôi, chưa từng tìm web thì cũng thôi", () => {
    const far = [...GOLD, user("a"), answer("b"), user("c"), answer("d")];
    expect(isFollowUpToSearch(far, "còn hôm qua?")).toBe(false);
    expect(isFollowUpToSearch([user("a"), answer("b")], "còn hôm qua?")).toBe(false);
    expect(isFollowUpToSearch([], "còn hôm qua?")).toBe(false);
  });

  it("câu dài và câu trống thì thôi", () => {
    expect(isFollowUpToSearch(GOLD, "à ".repeat(100))).toBe(false);
    expect(isFollowUpToSearch(GOLD, "  ")).toBe(false);
  });
});

describe("rewriteSearchQuery", () => {
  beforeAll(ensureTestSchema);
  beforeEach(async () => {
    await resetTables();
    Object.assign(model, { reply: "", prompt: "", hang: false });
  });
  afterAll(closeTestDb);

  const rewrite = (question = "nó tăng bao nhiêu?", fallback: string | null = null) =>
    rewriteSearchQuery({ history: GOLD, question, fallback, userId: USER });

  it("trả câu đã viết lại, và model thấy cả câu trước lẫn câu trả lời trước", async () => {
    model.reply = '"giá vàng SJC hôm nay tăng bao nhiêu"\n';
    expect(await rewrite()).toBe("giá vàng SJC hôm nay tăng bao nhiêu");
    expect(model.prompt).toContain("giá vàng hôm nay");
    expect(model.prompt).toContain("135 triệu");
    expect(model.prompt).toContain("nó tăng bao nhiêu?");
  });

  it("model nói không cần tìm thì không tìm, kể cả khi câu có từ khoá", async () => {
    model.reply = "KHONG";
    expect(await rewrite("cảm ơn, hôm nay vậy là đủ", "cảm ơn, hôm nay vậy là đủ")).toBeNull();
  });

  it.each(["", "a".repeat(400)])("câu trả về không dùng được thì lấy câu gốc", async (reply) => {
    model.reply = reply;
    expect(await rewrite("còn hôm qua?", "còn hôm qua?")).toBe("còn hôm qua?");
  });

  it("model hỏng thì lấy câu gốc và ghi vào bảng lỗi", async () => {
    model.reply = new Error("Gemini hỏng");
    expect(await rewrite("còn hôm qua?", "còn hôm qua?")).toBe("còn hôm qua?");
    expect(await testDb.select().from(errorLog)).toHaveLength(1);
  });

  it("quá 3 giây thì lấy câu gốc", async () => {
    model.hang = true;
    const started = Date.now();
    expect(await rewrite("còn hôm qua?", "còn hôm qua?")).toBe("còn hôm qua?");
    expect(Date.now() - started).toBeLessThan(4_500);
  });

  it("câu tìm trong tệp: trả dòng đã viết lại; hỏng, rỗng hoặc dài bất thường thì null", async () => {
    model.reply = "Người giúp việc gia đình báo trước bao nhiêu ngày\nthừa";
    const rephrase = () => rephraseForDocument("Ô sin nghỉ phải báo trước mấy ngày?", { userId: USER });
    expect(await rephrase()).toBe("Người giúp việc gia đình báo trước bao nhiêu ngày");
    expect(model.prompt).toContain("Ô sin nghỉ");
    for (const reply of ["", "a".repeat(500), new Error("Gemini hỏng")]) {
      model.reply = reply;
      expect(await rephrase()).toBeNull();
    }
    expect((await testDb.select().from(errorLog)).map((row) => row.context)).toEqual(["rag/rephrase"]);
  });

  it("token được đếm riêng, không lẫn với câu trả lời", async () => {
    model.reply = "giá vàng hôm qua";
    await rewrite();
    const rows = await testDb.select().from(tokenUsage);
    expect(rows).toMatchObject([{ kind: "search", inputTokens: 200, outputTokens: 9, userId: USER }]);
  });
});
