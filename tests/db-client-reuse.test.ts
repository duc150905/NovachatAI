import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Dev server nạp lại `@/db` sau mỗi lần sửa code. Nhóm kết nối cũ không ai đóng,
 * nên trước đây sửa hơn chục lần là hết 200 kết nối Supabase cho phép.
 *
 * `postgres()` chỉ kết nối khi có câu truy vấn đầu tiên, nên các test này không
 * chạm database.
 */
async function loadClient() {
  vi.resetModules();
  return (await import("@/db")).db.$client;
}

afterEach(() => vi.unstubAllEnvs());

describe("nhóm kết nối database khi code được nạp lại", () => {
  it("dùng lại nhóm cũ lúc chạy dev", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await loadClient()).toBe(await loadClient());
  });

  // Dev server đọc lại .env.local khi tệp đổi. Giữ nhóm cũ thì app vẫn ghi vào
  // database cũ mà không báo gì.
  it("đổi DATABASE_URL thì nối sang database mới", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const before = await loadClient();
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5433/database_khac");
    const after = await loadClient();
    expect(after).not.toBe(before);
    expect(after.options.database).toBe("database_khac");
  });

  it("bản chạy thật không giữ gì trên globalThis", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await loadClient()).not.toBe(await loadClient());
  });
});
