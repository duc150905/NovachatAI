import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeTestDb, ensureTestSchema, resetTables } from "./helpers/db";
import { allowAnonymousReport, ANON_REPORTS_PER_HOUR } from "@/lib/anon-report-gate";

/**
 * Trần cho báo cáo lỗi của người CHƯA đăng nhập.
 *
 * Mở đường này ra là để trang chia sẻ công khai `/share/[shareId]` không còn
 * vô hình khi nó hỏng — người xem trang đó gần như luôn chưa đăng nhập, và họ
 * không có cách nào báo cho chủ app.
 *
 * Trần theo IP là lớp phòng thủ THẬT ở đây. Việc chống gọi chéo site thì Next
 * đã làm sẵn cho mọi server action (so Origin với Host rồi huỷ nếu lệch), nên
 * không viết lại — nhưng nó KHÔNG chặn được curl, và đây mới là thứ chặn.
 */

const LUC = new Date("2026-08-30T10:30:00Z");

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
});

afterAll(async () => {
  await closeTestDb();
});

describe("allowAnonymousReport", () => {
  it("cho qua lượt đầu tiên", async () => {
    expect(await allowAnonymousReport("1.2.3.4", LUC)).toBe(true);
  });

  it("cho đúng tới trần rồi chặn", async () => {
    for (let i = 0; i < ANON_REPORTS_PER_HOUR; i++) {
      expect(await allowAnonymousReport("1.2.3.4", LUC)).toBe(true);
    }

    expect(await allowAnonymousReport("1.2.3.4", LUC)).toBe(false);
  });

  it("sang giờ mới thì mở lại", async () => {
    for (let i = 0; i < ANON_REPORTS_PER_HOUR; i++) {
      await allowAnonymousReport("1.2.3.4", LUC);
    }

    const gio_sau = new Date("2026-08-30T11:00:00Z");
    expect(await allowAnonymousReport("1.2.3.4", gio_sau)).toBe(true);
  });

  it("IP khác nhau đếm riêng", async () => {
    // Một người bị lỗi liên tục không được làm câm tiếng của mọi người khác.
    for (let i = 0; i < ANON_REPORTS_PER_HOUR; i++) {
      await allowAnonymousReport("1.2.3.4", LUC);
    }

    expect(await allowAnonymousReport("5.6.7.8", LUC)).toBe(true);
  });

  it("không biết IP thì gộp chung MỘT rổ, không từ chối thẳng", async () => {
    // Từ chối thẳng nghĩa là tính năng này không bao giờ chạy lúc phát triển
    // (localhost không có x-forwarded-for). Cho mỗi kẻ lạ một rổ riêng thì trần
    // thành vô nghĩa. Gộp chung là lựa chọn duy nhất không hỏng ở cả hai phía.
    expect(await allowAnonymousReport(null, LUC)).toBe(true);

    for (let i = 1; i < ANON_REPORTS_PER_HOUR; i++) {
      await allowAnonymousReport(null, LUC);
    }

    expect(await allowAnonymousReport(null, LUC)).toBe(false);
  });
});
