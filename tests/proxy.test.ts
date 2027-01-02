import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";

/**
 * `proxy.ts` chạy TRƯỚC mọi trang. Nó hỏng thì người dùng không thấy trang nào
 * cả — và cho tới trước bài test này, không có dấu vết nào ở đâu để biết vì sao.
 *
 * Nhưng chính vì nó chạy trước MỌI request nên việc ghi log ở đây phải có
 * trần: một sự cố ở tầng này lặp lại với từng lượt tải trang của từng người.
 */

let sessionImpl: (request: NextRequest) => Promise<Response> = async () => NextResponse.next();

vi.mock("@/lib/supabase/session", () => ({
  updateSession: (request: NextRequest) => sessionImpl(request),
}));

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  vi.resetModules();
  // CHỈ giả `Date`, không giả setTimeout: driver postgres dùng timer thật để
  // chờ socket, giả hết thì mọi truy vấn trong file này treo cứng cho tới khi
  // vitest bỏ cuộc. (Đã mất hai phút cho đúng chuyện này.)
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-30T10:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessionImpl = async () => NextResponse.next();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await closeTestDb();
});

function goi(path = "/chat") {
  return import("@/proxy").then(({ proxy }) => proxy(new NextRequest(`http://localhost${path}`)));
}

async function rows() {
  return testDb.select().from(errorLog);
}

describe("proxy hỏng", () => {
  it("ghi lại lỗi rồi CHO REQUEST ĐI TIẾP thay vì 500 cả app", async () => {
    // Supabase Auth chết mà proxy ném tiếp thì MỌI trang đều trắng, kể cả
    // trang công khai. Cho đi tiếp thì người dùng gặp màn hình đăng nhập —
    // vì chốt chặn thật nằm ở layout của /chat (xem tests/chat-layout.test.ts),
    // không phải ở đây. Hai lớp, và lớp còn lại không phụ thuộc vào lớp này.
    sessionImpl = async () => {
      throw new Error("Supabase không trả lời");
    };

    const res = await goi();

    expect(res.status).toBe(200);
    const [row] = await rows();
    expect(row.context).toBe("proxy/làm mới phiên");
    expect(row.message).toContain("Supabase không trả lời");
  });

  it("ghi kèm đường dẫn đang bị hỏng", async () => {
    sessionImpl = async () => {
      throw new Error("hỏng");
    };

    await goi("/chat/abc");

    const [row] = await rows();
    expect(row.message).toContain("/chat/abc");
  });

  it("chỉ ghi MỘT hàng dù mọi request đều hỏng", async () => {
    // Đây là điểm khác biệt so với mọi chỗ gọi logError khác trong dự án:
    // proxy chạy trước từng lượt tải trang của từng người, nên một sự cố ở
    // tầng này không lặp năm lần mà lặp vô hạn. Không có trần thì bảng đầy
    // trong vài phút, và mỗi request còn phải chờ thêm một lệnh ghi database
    // đúng lúc database có thể chính là thứ đang hỏng.
    sessionImpl = async () => {
      throw new Error("hỏng");
    };

    for (let i = 0; i < 5; i++) {
      await goi();
    }

    expect(await rows()).toHaveLength(1);
  });

  it("ghi lại sau khi hết thời gian chờ, để còn biết sự cố vẫn đang tiếp diễn", async () => {
    sessionImpl = async () => {
      throw new Error("hỏng");
    };

    await goi();
    vi.setSystemTime(new Date("2026-08-30T10:05:00Z"));
    await goi();

    expect(await rows()).toHaveLength(2);
  });
});

describe("proxy chạy bình thường", () => {
  it("không ghi gì và trả về đúng response của updateSession", async () => {
    const res = await goi();

    expect(res.status).toBe(200);
    expect(await rows()).toHaveLength(0);
  });
});

describe("CSP gắn cho từng trang", () => {
  const nonceOf = (csp: string | null) => csp?.match(/'nonce-([^']+)'/)?.[1];

  it("Next nhận cùng một mã với trình duyệt, và mỗi lượt một mã khác", async () => {
    // Next đọc mã từ header của REQUEST để gắn vào thẻ script. Lệch với header
    // gửi về trình duyệt thì mọi script của app bị chặn và trang trắng.
    const seen: (string | null)[] = [];
    sessionImpl = async (request) => {
      seen.push(request.headers.get("content-security-policy"));
      return NextResponse.next({ request });
    };

    const first = await goi();
    const second = await goi();

    const firstCsp = first.headers.get("content-security-policy");
    expect(nonceOf(firstCsp)).toBeTruthy();
    expect(seen[0]).toBe(firstCsp);
    expect(nonceOf(second.headers.get("content-security-policy"))).not.toBe(nonceOf(firstCsp));
  });

  it("vẫn có CSP khi Supabase hỏng", async () => {
    sessionImpl = async () => {
      throw new Error("hỏng");
    };
    expect(nonceOf((await goi()).headers.get("content-security-policy"))).toBeTruthy();
  });

  it("trang chia sẻ có CSP mà không phải chờ hỏi Supabase", async () => {
    const session = vi.fn(async () => NextResponse.next());
    sessionImpl = session;
    const res = await goi("/share/abc");
    expect(nonceOf(res.headers.get("content-security-policy"))).toBeTruthy();
    expect(session).not.toHaveBeenCalled();
  });

  it("chạy cho trang, không chạy cho API và tệp tĩnh", async () => {
    const { config } = await import("@/proxy");
    const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    for (const path of ["/", "/login", "/chat/abc", "/share/abc"]) expect(matches(path)).toBe(true);
    for (const path of ["/api/chat", "/_next/static/a.js", "/robots.txt", "/icon.svg"]) {
      expect(matches(path)).toBe(false);
    }
  });
});
