import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";

/**
 * Tầng dữ liệu của trang chỉ chủ app xem được.
 *
 * Ba tính chất được canh ở đây, và cả ba đều là lý do trang này tồn tại:
 * gom nhóm (một lỗi lặp năm trăm lần phải là MỘT dòng), dọn hàng cũ (không
 * có cron nào chạy, nên chính lượt mở trang phải dọn), và quyền (người khác
 * không được đọc stack trace của app).
 */

let currentUserId = "";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: currentUserId } }, error: null }),
    },
  }),
}));

const OWNER = "11111111-1111-1111-1111-111111111111";
const NGUOI_KHAC = "22222222-2222-2222-2222-222222222222";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  currentUserId = OWNER;
  process.env.RATE_LIMIT_OWNER_USER_ID = OWNER;
});

afterAll(async () => {
  delete process.env.RATE_LIMIT_OWNER_USER_ID;
  await closeTestDb();
});

function actions() {
  return import("@/app/chat/actions");
}

async function seedError(overrides: Partial<typeof errorLog.$inferInsert> = {}) {
  await testDb.insert(errorLog).values({
    context: "api/chat",
    message: "Gemini trả về 500",
    fingerprint: "aaaa",
    ...overrides,
  });
}

describe("getErrorLogEntries", () => {
  it("gom các lần lặp cùng fingerprint thành một dòng kèm số đếm", async () => {
    await seedError();
    await seedError();
    await seedError({ fingerprint: "bbbb", context: "export/pdf", message: "hết bộ nhớ" });

    const [groups] = [await (await actions()).getErrorLogEntries()];

    expect(groups).toHaveLength(2);
    const gemini = groups.find((g) => g.fingerprint === "aaaa");
    expect(gemini?.total).toBe(2);
    expect(gemini?.context).toBe("api/chat");
  });

  it("xếp nhóm mới xảy ra gần nhất lên đầu", async () => {
    const now = Date.now();
    await seedError({ fingerprint: "cũ", occurredAt: new Date(now - 60_000) });
    await seedError({ fingerprint: "mới", occurredAt: new Date(now) });

    const groups = await (await actions()).getErrorLogEntries();

    expect(groups[0].fingerprint).toBe("mới");
  });

  it("lấy nội dung của lần xảy ra GẦN NHẤT trong nhóm", async () => {
    const now = Date.now();
    await seedError({ message: "lần cũ", occurredAt: new Date(now - 60_000) });
    await seedError({ message: "lần mới", occurredAt: new Date(now) });

    const [group] = await (await actions()).getErrorLogEntries();

    expect(group.message).toBe("lần mới");
  });

  it("đếm riêng số lần CHƯA xem trong nhóm", async () => {
    await seedError({ seen: true });
    await seedError({ seen: false });

    const [group] = await (await actions()).getErrorLogEntries();

    expect(group.total).toBe(2);
    expect(group.unseen).toBe(1);
  });

  it("dọn hàng cũ hơn 30 ngày ngay lúc mở trang", async () => {
    // Không có cron nào chạy trên bản triển khai này. Nếu chính lượt mở trang
    // không dọn thì bảng chỉ có lớn lên, mãi mãi.
    const qua31Ngay = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    await seedError({ fingerprint: "cũ", occurredAt: qua31Ngay });
    await seedError({ fingerprint: "mới" });

    const groups = await (await actions()).getErrorLogEntries();

    expect(groups.map((g) => g.fingerprint)).toEqual(["mới"]);
    expect(await testDb.select().from(errorLog)).toHaveLength(1);
  });

  it("từ chối người không phải chủ app", async () => {
    await seedError();
    currentUserId = NGUOI_KHAC;

    await expect((await actions()).getErrorLogEntries()).rejects.toThrow();
  });
});

describe("countUnseenErrors", () => {
  it("chỉ đếm những lần chưa xem", async () => {
    await seedError({ seen: true });
    await seedError({ seen: false });
    await seedError({ seen: false, fingerprint: "bbbb" });

    expect(await (await actions()).countUnseenErrors()).toBe(2);
  });

  it("trả 0 cho người không phải chủ app thay vì ném lỗi", async () => {
    // Hàm này chạy trong layout của MỌI trang chat. Ném lỗi ở đây là làm hỏng
    // cả app cho người dùng bình thường chỉ vì một huy hiệu họ không thấy.
    await seedError({ seen: false });
    currentUserId = NGUOI_KHAC;

    expect(await (await actions()).countUnseenErrors()).toBe(0);
  });
});

describe("markErrorsSeen", () => {
  it("đánh dấu đã xem hết, để huy hiệu tắt sau khi mở trang", async () => {
    await seedError({ seen: false });
    await seedError({ seen: false, fingerprint: "bbbb" });

    await (await actions()).markErrorsSeen();

    expect(await (await actions()).countUnseenErrors()).toBe(0);
  });

  it("người khác gọi thì không đổi được gì", async () => {
    await seedError({ seen: false });
    currentUserId = NGUOI_KHAC;

    await expect((await actions()).markErrorsSeen()).rejects.toThrow();

    currentUserId = OWNER;
    expect(await (await actions()).countUnseenErrors()).toBe(1);
  });
});
