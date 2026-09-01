import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { chats } from "@/db/schema";
import { CHAT_SESSIONS_PAGE_SIZE, MAX_CHAT_SESSIONS_LIMIT, clampSessionLimit } from "@/lib/chat-paging";

/**
 * `limit` của `getChatSessions` đến TỪ CLIENT và phải bị kẹp lại.
 *
 * Server action là một endpoint HTTP thật, gọi bằng curl được, không đi qua
 * giao diện. Trước bài này `limit` đi thẳng vào `.limit(limit + 1)`, nên
 * `{ limit: 5000000 }` là một câu truy vấn hợp lệ: nó kéo toàn bộ bảng chat của
 * người gọi vào bộ nhớ máy chủ trong một lần. Thiệt hại bị chặn bởi số đoạn
 * chat họ có, nhưng `createChatSession` không có hạn mức nào — chỉ `/api/chat`
 * mới bị chặn — nên số đó do chính người gọi quyết định.
 *
 * Trần này KHÔNG giam ai lại: nó chỉ chặn một trang, còn muốn đọc hết danh sách
 * thì vẫn cuộn tiếp bằng con trỏ như bình thường.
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

async function goi(opts?: { limit?: number }) {
  const { getChatSessions } = await import("@/app/chat/actions");
  return getChatSessions(opts);
}

/** Gieo n đoạn chat trong MỘT câu insert — 101 hàng bằng 101 vòng thì chậm vô ích. */
async function gieo(n: number) {
  const base = Date.UTC(2026, 0, 1);
  await testDb.insert(chats).values(
    Array.from({ length: n }, (_, i) => ({
      userId: USER_A,
      title: `Đoạn chat ${i}`,
      createdAt: new Date(base + i * 60_000),
    }))
  );
}

beforeAll(async () => {
  await ensureTestSchema();
});
beforeEach(async () => {
  await resetTables();
  currentUserId = USER_A;
});
afterAll(async () => {
  await closeTestDb();
});

describe("clampSessionLimit", () => {
  it("không truyền gì thì dùng cỡ trang mặc định", () => {
    expect(clampSessionLimit(undefined)).toBe(CHAT_SESSIONS_PAGE_SIZE);
  });

  it("kẹp con số quá lớn về trần", () => {
    expect(clampSessionLimit(5_000_000)).toBe(MAX_CHAT_SESSIONS_LIMIT);
  });

  it("giữ nguyên con số hợp lệ", () => {
    expect(clampSessionLimit(7)).toBe(7);
  });

  it("số không, số âm và số lẻ đều thành một con số dùng được", () => {
    // Không có nhánh nào được phép trả về 0 hay số âm: `.limit(0)` trả về danh
    // sách rỗng, và người dùng chỉ thấy thanh bên trống trơn không lý do.
    expect(clampSessionLimit(0)).toBe(1);
    expect(clampSessionLimit(-40)).toBe(1);
    expect(clampSessionLimit(12.9)).toBe(12);
  });

  it("NaN và Infinity không lọt qua", () => {
    expect(clampSessionLimit(Number.NaN)).toBe(CHAT_SESSIONS_PAGE_SIZE);
    expect(clampSessionLimit(Number.POSITIVE_INFINITY)).toBe(MAX_CHAT_SESSIONS_LIMIT);
  });
});

describe("getChatSessions — trần limit", () => {
  it("một limit khổng lồ chỉ lấy về tối đa một trang trần", async () => {
    await gieo(MAX_CHAT_SESSIONS_LIMIT + 1);

    const { sessions, hasMore } = await goi({ limit: 5_000_000 });

    expect(sessions).toHaveLength(MAX_CHAT_SESSIONS_LIMIT);
    // Vẫn báo còn nữa, nên người dùng không mất lối đi tiếp bằng con trỏ.
    expect(hasMore).toBe(true);
  });

  it("limit bằng 0 không làm thanh bên trống trơn", async () => {
    await gieo(3);

    const { sessions } = await goi({ limit: 0 });

    expect(sessions.length).toBeGreaterThan(0);
  });
});
