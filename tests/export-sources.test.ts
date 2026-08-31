import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { buildChatDocx } from "@/lib/docx/chat-document";
import { extractDocxText } from "@/lib/docx-text";

/**
 * Nguồn trong bản xuất.
 *
 * Một bản xuất là thứ người ta gửi đi cho người khác đọc — chính là lúc câu
 * hỏi "số liệu này lấy ở đâu ra" đắt nhất, và cũng là lúc không còn ai bấm
 * được vào giao diện để xem.
 */
const luc = new Date("2026-08-31T10:00:00Z");
const OWNER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: OWNER } }, error: null }) },
  }),
}));

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
});
afterAll(async () => {
  await closeTestDb();
});

function tinTraLoi(sources: { url: string; title: string }[] | null) {
  return {
    id: "m1",
    role: "assistant",
    content: "Giá vàng hôm nay là 145 triệu.",
    attachments: null,
    sources,
  };
}

describe("nguồn trong bản xuất Word", () => {
  it("in mục Nguồn sau câu trả lời có tra cứu", async () => {
    const buf = await buildChatDocx({
      title: "Thử",
      createdAt: luc,
      truncated: false,
      messages: [
        tinTraLoi([
          { url: "https://g/x", title: "giavang.org" },
          { url: "https://g/y", title: "pnj.com.vn" },
        ]),
      ],
    });

    const chu = await extractDocxText(buf);
    expect(chu).toContain("Nguồn");
    expect(chu).toContain("giavang.org");
    expect(chu).toContain("pnj.com.vn");
  });

  it("KHÔNG in mục Nguồn khi câu trả lời không có nguồn", async () => {
    const buf = await buildChatDocx({
      title: "Thử",
      createdAt: luc,
      truncated: false,
      messages: [tinTraLoi(null)],
    });

    expect(await extractDocxText(buf)).not.toContain("Nguồn");
  });
});

describe("nguồn trong bản xuất PDF", () => {
  it("dựng được tài liệu và phần nguồn làm tệp dài thêm", async () => {
    // PDF nén luồng nội dung nên không tìm chuỗi thẳng trong buffer được —
    // các bài test PDF sẵn có của dự án cũng chỉ đo được tới mức này. Phép so
    // hai bản (có nguồn / không nguồn) là thứ chặt nhất còn lại: nó bắt được
    // trường hợp phần nguồn KHÔNG được dựng ra gì cả.
    const { createElement } = await import("react");
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { ChatDocument } = await import("@/lib/pdf/chat-document");
    const { registerPdfFonts } = await import("@/lib/pdf/fonts");
    registerPdfFonts();

    const dung = (sources: { url: string; title: string }[] | null) =>
      renderToBuffer(
        createElement(ChatDocument, {
          title: "Thử",
          createdAt: luc,
          truncated: false,
          messages: [{ ...tinTraLoi(sources) }],
        }) as never
      );

    const coNguon = await dung([
      { url: "https://g/x", title: "giavang.org" },
      { url: "https://g/y", title: "pnj.com.vn" },
    ]);
    const khongNguon = await dung(null);

    expect(coNguon.length).toBeGreaterThan(khongNguon.length);
  }, 30_000);
});

describe("mối nối: route xuất tài liệu phải truyền nguồn xuống bộ dựng", () => {
  it("bản Word tải từ route có mục Nguồn", async () => {
    // Bộ dựng đúng mà route quên truyền thì bản xuất vẫn trống — đúng hình dạng
    // lỗi của vụ `attachmentSizes`: hai đầu đều đúng, chỉ không ai đưa cái này
    // cho cái kia. Bài test này đi trọn đường từ hàng database tới tệp .docx.
    const { testDb } = await import("./helpers/db");
    const { chats, messages } = await import("@/db/schema");

    const [chat] = await testDb
      .insert(chats)
      .values({ userId: OWNER, title: "Thử nguồn" })
      .returning();
    await testDb.insert(messages).values({
      id: "m-nguon",
      chatId: chat.id,
      role: "assistant",
      content: "Giá vàng hôm nay là 145 triệu.",
      sources: [{ url: "https://g/x", title: "giavang.org" }],
    });

    const { GET } = await import("@/app/api/chat/[chatId]/docx/route");
    const res = await GET(new Request(`http://localhost/x`), {
      params: Promise.resolve({ chatId: chat.id }),
    });

    expect(res.status).toBe(200);
    const chu = await extractDocxText(Buffer.from(await res.arrayBuffer()));
    expect(chu).toContain("giavang.org");
  }, 30_000);
});
