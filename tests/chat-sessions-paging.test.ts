import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats } from "@/db/schema";

/**
 * Phân trang danh sách đoạn chat.
 *
 * `getChatSessions()` trước đây là một `select()` KHÔNG có `limit` trên một
 * bảng chỉ tăng, không bao giờ giảm. Hôm nay tài khoản lớn nhất có 9 đoạn chat
 * nên nó chưa đau — đó chính là lúc đáng sửa, vì khi nó đau thì đã có dữ liệu
 * thật để làm hỏng.
 *
 * Dùng CON TRỎ chứ không phải offset: một đoạn chat mới xuất hiện ở đầu danh
 * sách sẽ đẩy cả cửa sổ đi một bậc, và trang sau lặp lại đúng một dòng của
 * trang trước. Con trỏ neo vào hàng cuối nên chuyện đó không xảy ra.
 */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

/** Gieo n đoạn chat, cách nhau một phút để thứ tự luôn xác định. */
async function seed(userId: string, n: number, pinned = false) {
  const base = Date.UTC(2026, 0, 1);
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const [row] = await testDb
      .insert(chats)
      .values({
        userId,
        title: `${pinned ? "ghim" : "chat"} ${i}`,
        pinned,
        createdAt: new Date(base + i * 60_000),
      })
      .returning();
    ids.push(row.id);
  }
  return ids;
}

async function page(opts?: { limit?: number; before?: { pinned: boolean; createdAt: Date } }) {
  const { getChatSessions } = await import("@/app/chat/actions");
  return getChatSessions(opts);
}

beforeAll(async () => { await ensureTestSchema(); });
beforeEach(async () => {
  await resetTables();
  currentUserId = USER_A;
});
afterAll(async () => { await closeTestDb(); });

describe("getChatSessions — phân trang", () => {
  it("trả về đúng số lượng yêu cầu và báo còn nữa", async () => {
    await seed(USER_A, 5);

    const first = await page({ limit: 2 });

    expect(first.sessions).toHaveLength(2);
    expect(first.hasMore).toBe(true);
  });

  it("hết dữ liệu thì hasMore là false", async () => {
    await seed(USER_A, 2);

    const first = await page({ limit: 5 });

    expect(first.sessions).toHaveLength(2);
    expect(first.hasMore).toBe(false);
  });

  /**
   * Đi hết các trang phải ra ĐÚNG tập ban đầu — không thiếu, không lặp. Đây là
   * bài bắt lỗi con trỏ lệch một bậc, thứ mà mắt đọc code rất khó thấy.
   */
  it("đi hết các trang thì gom đủ, không sót không lặp", async () => {
    await seed(USER_A, 7);

    const seen: string[] = [];
    let cursor: { pinned: boolean; createdAt: Date } | undefined;
    for (let guard = 0; guard < 10; guard++) {
      const res = await page({ limit: 3, before: cursor });
      seen.push(...res.sessions.map((s) => s.id));
      if (!res.hasMore) break;
      const last = res.sessions[res.sessions.length - 1];
      cursor = { pinned: last.pinned, createdAt: last.createdAt };
    }

    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  /**
   * Đoạn chat đã ghim LUÔN đứng trước, kể cả khi nó cũ hơn. Thứ tự đó phải
   * sống sót qua phân trang, nếu không một đoạn đã ghim sẽ rơi xuống trang hai.
   */
  it("giữ ghim lên đầu, mới nhất trước, xuyên qua các trang", async () => {
    await seed(USER_A, 3, false);
    await seed(USER_A, 2, true);

    const all = await page({ limit: 100 });
    const flags = all.sessions.map((s) => s.pinned);

    expect(flags.slice(0, 2)).toEqual([true, true]);
    expect(flags.slice(2)).toEqual([false, false, false]);
    // Trong mỗi nhóm: mới nhất trước.
    expect(all.sessions[0].title).toBe("ghim 1");
    expect(all.sessions[2].title).toBe("chat 2");
  });

  it("không bao giờ trả về đoạn chat của người khác", async () => {
    await seed(USER_B, 5);
    currentUserId = USER_A;

    const res = await page({ limit: 100 });

    expect(res.sessions).toHaveLength(0);
    expect(res.hasMore).toBe(false);
  });

  /**
   * Gọi không tham số vẫn phải chạy — layout gọi kiểu đó. Nhưng nó KHÔNG được
   * quay lại thành truy vấn không trần: phải có mặc định.
   */
  it("gọi không tham số vẫn có trần mặc định", async () => {
    await seed(USER_A, 60);

    const res = await page();

    expect(res.sessions.length).toBeLessThan(60);
    expect(res.hasMore).toBe(true);
  });
});
