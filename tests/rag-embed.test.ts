import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EMBED_BATCH, novaEmbedder } from "@/lib/rag/embed";

type Body = { model: string; input: string[] };
let server: Server;
let calls: { url: string; auth?: string; body: Body }[] = [];
let answer: (body: Body) => { status?: number; json: unknown } | "hang";

/** Vector mang theo số nằm trong chữ, để thấy được thứ tự có bị xáo không. */
const vector = (text: string, size = 1024) => [Number(text.match(/\d+/)?.[0] ?? 0), ...Array(size - 1).fill(0.5)];
const normal = (body: Body) => ({
  json: {
    data: body.input.map((text, index) => ({ index, embedding: vector(text) })),
    usage: { prompt_tokens: body.input.length * 10, total_tokens: 0 },
  },
});

beforeAll(async () => {
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = JSON.parse(raw) as Body;
    calls.push({ url: req.url!, auth: req.headers.authorization, body });
    const reply = answer(body);
    if (reply === "hang") return;
    res.writeHead(reply.status ?? 200, { "content-type": "application/json" });
    res.end(JSON.stringify(reply.json));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  vi.stubEnv("OLLAMA_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
  vi.stubEnv("OLLAMA_API_KEY", "khoa-thu");
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  calls = [];
  answer = normal;
});

describe("novaEmbedder", () => {
  it("gọi bge-m3 qua đường /v1 kèm khoá", async () => {
    const { vectors, tokens } = await novaEmbedder.embed(["đoạn 7"]);
    expect(calls).toMatchObject([
      { url: "/v1/embeddings", auth: "Bearer khoa-thu", body: { model: "bge-m3", input: ["đoạn 7"] } },
    ]);
    expect(vectors[0]).toHaveLength(1024);
    expect(tokens).toBe(10);
  });

  it("tài liệu dài chia thành nhiều lô, giữ đúng thứ tự và cộng đủ token", async () => {
    const count = EMBED_BATCH * 2 + 5;
    const { vectors, tokens } = await novaEmbedder.embed(Array.from({ length: count }, (_, i) => `đoạn ${i}`));
    expect(calls).toHaveLength(3);
    expect(vectors.map((v) => v[0])).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(tokens).toBe(count * 10);
  });

  // Vector sai cỡ mà lọt xuống dưới thì hỏng ở câu INSERT, xa chỗ gây ra nó.
  it("báo lỗi khi vector sai số chiều", async () => {
    answer = (body) => ({ json: { data: body.input.map((t, index) => ({ index, embedding: vector(t, 768) })) } });
    await expect(novaEmbedder.embed(["a"])).rejects.toThrow("768");
  });

  it("server báo lỗi thì ném lỗi", async () => {
    answer = () => ({ status: 404, json: { error: { message: "model not found" } } });
    await expect(novaEmbedder.embed(["a"])).rejects.toThrow();
  });

  it("bấm Dừng thì dừng ngay, không gọi lô kế tiếp", async () => {
    const stop = new AbortController();
    answer = () => {
      setTimeout(() => stop.abort(), 20);
      return "hang";
    };
    await expect(
      novaEmbedder.embed(Array.from({ length: EMBED_BATCH * 3 }, (_, i) => `đoạn ${i}`), stop.signal)
    ).rejects.toThrow();
    expect(calls.length).toBeLessThan(3);
  });
});
