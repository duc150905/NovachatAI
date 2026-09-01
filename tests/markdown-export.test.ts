import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { buildChatMarkdown } from "@/lib/markdown/chat-document";

/**
 * Bản xuất Markdown.
 *
 * Khác hẳn PDF và Word ở chỗ nó gần như KHÔNG dựng gì: model vốn đã trả lời
 * bằng markdown và `messages.content` lưu đúng chuỗi thô đó, nên việc ở đây là
 * ghép lại kèm tiêu đề — không phân tích, không đổi định dạng.
 *
 * Chính vì vậy nó giữ được hai thứ mà hai bản kia làm mất: khối mã copy ra
 * dùng lại được ngay, và công thức LaTeX giữ nguyên `$O(n \log n)$` thay vì bị
 * đổi thành chữ.
 */
const luc = new Date("2026-09-01T10:00:00Z");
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

function tin(role: string, content: string, extra: Record<string, unknown> = {}) {
  return { id: `m-${role}-${content.slice(0, 4)}`, role, content, attachments: null, ...extra };
}

describe("buildChatMarkdown", () => {
  it("mở đầu bằng tiêu đề đoạn chat", () => {
    const md = buildChatMarkdown({
      title: "Bàn về thuật toán",
      createdAt: luc,
      truncated: false,
      messages: [],
    });

    expect(md.split("\n")[0]).toBe("# Bàn về thuật toán");
  });

  it("ghi rõ ai nói gì", () => {
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [tin("user", "quicksort là gì?"), tin("assistant", "Là thuật toán chia để trị.")],
    });

    expect(md).toContain("## Người dùng");
    expect(md).toContain("## NovaChat");
    expect(md.indexOf("## Người dùng")).toBeLessThan(md.indexOf("## NovaChat"));
  });

  it("giữ NGUYÊN VĂN khối mã, không đụng vào", () => {
    // Đây là lý do chính tính năng này tồn tại: copy code từ PDF ra thì dính
    // ngắt dòng và khoảng trắng thừa, còn ở đây thì dán vào là chạy.
    const code = "```cpp\nint main() { return 0; }\n```";
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [tin("assistant", code)],
    });

    expect(md).toContain(code);
  });

  it("giữ NGUYÊN công thức LaTeX", () => {
    // PDF và Word phải đổi công thức sang chữ đọc được; markdown thì không cần,
    // và nhiều trình soạn thảo vẽ được thẳng từ chuỗi này.
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [tin("assistant", "Độ phức tạp $O(n \\log n)$.")],
    });

    expect(md).toContain("$O(n \\log n)$");
  });

  it("liệt kê nguồn tra cứu web thành link bấm được", () => {
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [
        tin("assistant", "Giá vàng hôm nay là 145 triệu.", {
          sources: [
            { url: "https://g/x", title: "giavang.org" },
            { url: "https://g/y", title: "pnj.com.vn" },
          ],
        }),
      ],
    });

    expect(md).toContain("[giavang.org](https://g/x)");
    expect(md).toContain("[pnj.com.vn](https://g/y)");
  });

  it("không in mục Nguồn khi lượt đó không tra cứu", () => {
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [tin("assistant", "Chào bạn.")],
    });

    expect(md).not.toContain("Nguồn");
  });

  it("ghi tên tệp đính kèm thay vì bỏ im lặng", () => {
    // Markdown không nhúng được ảnh vào trong tệp như PDF và Word, và đường dẫn
    // ảnh của app là link ký ngắn hạn nên chép ra cũng vô dụng. Ghi tên là lựa
    // chọn trung thực nhất: người đọc biết chỗ đó CÓ một tấm ảnh.
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [
        tin("user", "xem hộ cái này", {
          attachments: [{ mediaType: "image/png", filename: "hoa-don.png" }],
        }),
      ],
    });

    expect(md).toContain("hoa-don.png");
  });

  it("nói rõ khi cuộc trò chuyện bị cắt bớt", () => {
    // Im lặng cắt bớt là để người đọc tin rằng họ đang cầm bản đầy đủ.
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: true,
      messages: [tin("assistant", "…")],
    });

    expect(md).toMatch(/cắt bớt/i);
  });

  it("bỏ qua tin nhắn rỗng thay vì để lại một mục trống", () => {
    const md = buildChatMarkdown({
      title: "T",
      createdAt: luc,
      truncated: false,
      messages: [tin("assistant", "   "), tin("user", "xin chào")],
    });

    expect(md).toContain("## Người dùng");
    expect(md).not.toContain("## NovaChat");
  });
});

describe("route xuất Markdown", () => {
  it("trả về tệp .md có nguồn, đi trọn đường từ database", async () => {
    // Cùng bài "mối nối" như hai bản xuất kia: bộ dựng đúng mà route quên
    // truyền `sources` thì tệp vẫn trống phần nguồn.
    const { testDb } = await import("./helpers/db");
    const { chats, messages } = await import("@/db/schema");

    const [chat] = await testDb
      .insert(chats)
      .values({ userId: OWNER, title: "Bàn về giá vàng" })
      .returning();
    await testDb.insert(messages).values({
      id: "m-md",
      chatId: chat.id,
      role: "assistant",
      content: "Giá vàng hôm nay là 145 triệu.",
      sources: [{ url: "https://g/x", title: "giavang.org" }],
    });

    const { GET } = await import("@/app/api/chat/[chatId]/md/route");
    const res = await GET(new Request("http://localhost/x"), {
      params: Promise.resolve({ chatId: chat.id }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/markdown");
    // Tên tệp phải kết thúc bằng .md, nếu không trình duyệt lưu ra thứ không mở được.
    expect(res.headers.get("Content-Disposition")).toContain(".md");

    const chu = await res.text();
    expect(chu).toContain("# Bàn về giá vàng");
    expect(chu).toContain("[giavang.org](https://g/x)");
  });

  it("từ chối đoạn chat của người khác", async () => {
    const { testDb } = await import("./helpers/db");
    const { chats } = await import("@/db/schema");
    const [cuaNguoiKhac] = await testDb
      .insert(chats)
      .values({ userId: "22222222-2222-2222-2222-222222222222", title: "Riêng tư" })
      .returning();

    const { GET } = await import("@/app/api/chat/[chatId]/md/route");
    const res = await GET(new Request("http://localhost/x"), {
      params: Promise.resolve({ chatId: cuaNguoiKhac.id }),
    });

    expect(res.status).toBe(404);
  });
});
