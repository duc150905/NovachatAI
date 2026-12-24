import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import type { LanguageModelV3CallOptions } from "@ai-sdk/provider";
import { MockEmbeddingModelV3, MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { pdfWithPages } from "./helpers/pdf";
import { chats, errorLog, modelCooldowns, tokenUsage } from "@/db/schema";

/**
 * Gemini với tệp dài, qua luồng thật của route: câu đầu đọc cả tệp, app nạp vector
 * sau khi trả lời, câu sau chỉ gửi vài đoạn. Chỉ giả model, GPU và Storage.
 */
const USER = "11111111-1111-1111-1111-111111111111";
const CHAT = "22222222-2222-4222-8222-222222222222";
const PATH = `${USER}/${CHAT}/33333333-3333-4333-8333-333333333333.pdf`;
const state = vi.hoisted(() => ({
  pdf: null as Buffer | null,
  prompts: [] as LanguageModelV3CallOptions["prompt"][],
  later: [] as (() => Promise<void>)[],
  gpu: "ready",
  embedFails: false,
}));

// Nhịp gọi tính chung mọi test trong tệp này, và nó chờ hẳn một phút thật.
vi.mock("node:timers/promises", () => ({ setTimeout: async () => {} }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => void state.later.push(task),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } }, error: null }) },
    storage: {
      from: () => ({ download: async () => ({ data: new Blob([new Uint8Array(state.pdf!)]), error: null }) }),
    },
  }),
}));
vi.mock("@/lib/model-wakeup", () => ({
  wakeModelServer: async () => (state.gpu === "ready" ? { state: "ready" } : { state: "unavailable", reason: "thử" }),
  forgetAwake: () => {},
}));
vi.mock("@ai-sdk/google", () => {
  const google = () =>
    new MockLanguageModelV3({
      doStream: async ({ prompt }) => {
        state.prompts.push(prompt);
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: "text-start" as const, id: "0" },
              { type: "text-delta" as const, id: "0", delta: "Xong." },
              { type: "text-end" as const, id: "0" },
              {
                type: "finish" as const,
                finishReason: { unified: "stop" as const, raw: undefined },
                usage: {
                  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 1, text: 1, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    });
  google.embeddingModel = () =>
    new MockEmbeddingModelV3({
      maxEmbeddingsPerCall: 100,
      doEmbed: async ({ values }) => {
        if (state.embedFails) throw new Error("hết hạn mức");
        return { embeddings: values.map(() => Array(1024).fill(0.5)), warnings: [] };
      },
    });
  return { google };
});

let turn = 0;
/** Phần tệp mà model nhận được ở câu hỏi này. */
async function ask(tier: string, text: string) {
  const { POST } = await import("@/app/api/chat/route");
  const res = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatId: CHAT,
        tier,
        messages: [
          {
            id: `u${++turn}`,
            role: "user",
            parts: [
              { type: "text", text },
              { type: "file", mediaType: "application/pdf", filename: "luat.pdf", url: `/api/attachments/${PATH}` },
            ],
          },
        ],
      }),
    })
  );
  await res.text();
  const files = state.prompts.at(-1)!.flatMap((message) =>
    typeof message.content === "string" ? [] : message.content.filter((part) => part.type === "file")
  );
  expect(files).toHaveLength(1);
  return files[0];
}
const textOf = (file: { data: unknown }) => Buffer.from(String(file.data), "base64").toString("utf8");
const runLater = async () => {
  for (const task of state.later.splice(0)) await task();
};

beforeAll(async () => {
  await ensureTestSchema();
  // 25 trang: dài hơn ngưỡng, mà vừa một phút hạn mức nên test không phải chờ.
  state.pdf = await pdfWithPages(
    Array.from({ length: 25 }, (_, i) =>
      `${i === 19 ? "Thú cưng phải đeo vòng cổ màu cam." : ""} Phần đệm số ${i + 1}. ${"Chỗ này viết cho dài thêm một chút nữa thôi. ".repeat(38)}`
    )
  );
}, 60_000);
beforeEach(async () => {
  await resetTables();
  Object.assign(state, { prompts: [], later: [], gpu: "ready", embedFails: false });
  await testDb.insert(chats).values({ id: CHAT, userId: USER, title: "Đoạn chat thử" });
  await testDb.execute(
    sql`insert into storage.objects (bucket_id, name, metadata)
      values ('attachments', ${PATH}, ${JSON.stringify({ size: state.pdf!.length })}::jsonb)`
  );
});
afterAll(closeTestDb);

describe("POST /api/chat — Gemini với tệp dài", () => {
  it.each(["fast", "smart"])("bậc %s: câu đầu đọc PDF gốc, nạp sau khi trả lời, câu sau chỉ gửi vài đoạn", async (tier) => {
    const first = await ask(tier, "Thú cưng đeo vòng cổ gì?");
    expect(first.mediaType).toBe("application/pdf");
    // Người dùng không phải chờ: tới lúc trả lời xong vẫn chưa đổi đoạn nào thành vector.
    expect((await testDb.select().from(tokenUsage)).map((row) => row.kind)).toEqual(["answer"]);
    await runLater();

    const second = await ask(tier, "Thú cưng phải đeo vòng cổ màu gì?");
    expect(second.mediaType).toBe("text/plain");
    expect(textOf(second)).toMatch(/<trang 20>\n[\s\S]*Thú cưng phải đeo vòng cổ màu cam/);
    expect(textOf(second).length).toBeLessThan(10_000);
    expect(state.later).toEqual([]);
  });

  it("Nova tụt xuống Gemini vì GPU chết cũng đi theo luật của Gemini", async () => {
    state.gpu = "dead";
    expect((await ask("local", "Thú cưng đeo vòng cổ gì?")).mediaType).toBe("application/pdf");
    expect(state.later).toHaveLength(1);
  });

  it("embedding hỏng thì vẫn trả lời bằng cả tệp, và không khoá model trả lời", async () => {
    await ask("fast", "Thú cưng đeo vòng cổ gì?");
    await runLater();
    state.embedFails = true;
    expect((await ask("fast", "Thú cưng phải đeo vòng cổ màu gì?")).mediaType).toBe("application/pdf");
    expect((await testDb.select().from(errorLog)).map((row) => row.context)).toEqual(["rag/turn"]);
    expect(await testDb.select().from(modelCooldowns)).toEqual([]);
  });
});
