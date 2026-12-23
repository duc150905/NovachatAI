import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { sql } from "drizzle-orm";
import { testDb, ensureTestSchema, resetTables, closeTestDb } from "./helpers/db";
import { errorLog } from "@/db/schema";
import { logError, MAX_LOGGED_MESSAGE_CHARS, MAX_LOGGED_STACK_CHARS } from "@/lib/error-log";

const USER_ID = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  // Mọi test ở đây đều gọi logError, và logError CỐ Ý vẫn console.error như cũ.
  // Không chặn thì output test đầy stack trace giả và một lỗi thật lẫn vào đó
  // sẽ không ai thấy.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(async () => {
  vi.restoreAllMocks();
  await closeTestDb();
});

async function rows() {
  return testDb.select().from(errorLog);
}

describe("logError ghi được lỗi", () => {
  it("ghi context, message và stack của một Error thật", async () => {
    await logError("api/chat", new Error("Gemini trả về 500"));

    const [row] = await rows();
    expect(row.context).toBe("api/chat");
    expect(row.message).toBe("Gemini trả về 500");
    expect(row.stack).toContain("Error: Gemini trả về 500");
    expect(row.seen).toBe(false);
    expect(row.userId).toBeNull();
  });

  it("ghi userId khi người gọi biết ai đang gặp lỗi", async () => {
    await logError("api/chat", new Error("hỏng"), { userId: USER_ID });

    const [row] = await rows();
    expect(row.userId).toBe(USER_ID);
  });
});

describe("logError nhận thứ ném ra không phải Error", () => {
  it("nhận một chuỗi", async () => {
    await logError("export/pdf", "không mở được font");

    const [row] = await rows();
    expect(row.message).toBe("không mở được font");
    expect(row.stack).toBeNull();
  });

  it("nhận một object và giữ lại nội dung của nó", async () => {
    await logError("api/chat", { code: "23505", detail: "trùng khoá" });

    const [row] = await rows();
    expect(row.message).toContain("23505");
    expect(row.message).toContain("trùng khoá");
  });

  it("nhận undefined mà vẫn ghi được message không rỗng", async () => {
    // `message` là NOT NULL: để lọt chuỗi rỗng xuống đây là biến một lỗi đã
    // xử lý xong thành một lỗi database mới.
    await logError("client/sidebar", undefined);

    const [row] = await rows();
    expect(row.message.length).toBeGreaterThan(0);
  });
});

describe("logError cắt message dài", () => {
  it("cắt xuống đúng trần và nói rõ là đã cắt", async () => {
    // Message dài bất thường gần như luôn là một payload lọt nhầm chỗ.
    await logError("api/chat", new Error("x".repeat(MAX_LOGGED_MESSAGE_CHARS * 3)));

    const [row] = await rows();
    expect(row.message.length).toBe(MAX_LOGGED_MESSAGE_CHARS);
    expect(row.message).toContain("đã cắt");
  });

  it("cắt cả stack, vì stack của Next dài hàng chục nghìn ký tự", async () => {
    const error = new Error("hỏng");
    error.stack = "Error: hỏng\n" + "    at somewhere (webpack-internal:///./src/x.ts:1:1)\n".repeat(2000);

    await logError("api/chat", error);

    const [row] = await rows();
    expect(row.stack!.length).toBe(MAX_LOGGED_STACK_CHARS);
  });
});

describe("fingerprint gom nhóm", () => {
  it("cùng context và cùng message thì cùng fingerprint", async () => {
    await logError("api/chat", new Error("Gemini trả về 500"));
    await logError("api/chat", new Error("Gemini trả về 500"));

    const all = await rows();
    expect(all).toHaveLength(2);
    expect(all[0].fingerprint).toBe(all[1].fingerprint);
  });

  it("khác message thì khác fingerprint", async () => {
    await logError("api/chat", new Error("Gemini trả về 500"));
    await logError("api/chat", new Error("Gemini trả về 429"));

    const all = await rows();
    expect(all[0].fingerprint).not.toBe(all[1].fingerprint);
  });

  it("cùng message nhưng khác chỗ xảy ra thì khác fingerprint", async () => {
    await logError("api/chat", new Error("hết bộ nhớ"));
    await logError("export/pdf", new Error("hết bộ nhớ"));

    const all = await rows();
    expect(all[0].fingerprint).not.toBe(all[1].fingerprint);
  });
});

describe("chi tiết kèm theo", () => {
  it("ghi chi tiết mà chỗ gọi đưa vào, và vẫn giữ stack gốc", async () => {
    await logError("api/attachments", new Error("Storage từ chối"), {
      detail: "path=abc/def/anh.png",
    });

    const [row] = await rows();
    expect(row.message).toContain("Storage từ chối");
    expect(row.message).toContain("path=abc/def/anh.png");
    expect(row.stack).toContain("Error: Storage từ chối");
  });

  it("KHÔNG tính chi tiết vào fingerprint", async () => {
    // Chi tiết luôn chứa thứ thay đổi từng lượt (id đoạn chat, đường dẫn tệp).
    // Tính nó vào fingerprint là làm việc gom nhóm mất tác dụng đúng lúc cần
    // nhất: một lỗi lặp cho nghìn tệp khác nhau sẽ thành nghìn dòng.
    await logError("api/attachments", new Error("Storage từ chối"), { detail: "path=a.png" });
    await logError("api/attachments", new Error("Storage từ chối"), { detail: "path=b.png" });

    const all = await rows();
    expect(all[0].fingerprint).toBe(all[1].fingerprint);
    expect(all[0].message).not.toBe(all[1].message);
  });

  it("ẩn bí mật lọt vào phần chi tiết", async () => {
    await logError("api/chat", new Error("gọi hỏng"), { detail: "url=https://x.dev?key=AIzaSyLEAK" });

    const [row] = await rows();
    expect(row.message).not.toContain("AIzaSyLEAK");
  });
});

describe("logError không bao giờ ghi bí mật", () => {
  it("ẩn khoá API nằm trong query string", async () => {
    await logError(
      "api/chat",
      new Error("POST https://generativelanguage.googleapis.com/v1?key=AIzaSyTHAT_IS_SECRET failed")
    );

    const [row] = await rows();
    expect(row.message).not.toContain("AIzaSyTHAT_IS_SECRET");
    expect(row.message).toContain("[đã ẩn]");
  });

  it("ẩn token Bearer", async () => {
    await logError("api/chat", "Authorization: Bearer sb-secret-token-value");

    const [row] = await rows();
    expect(row.message).not.toContain("sb-secret-token-value");
  });

  it("ẩn mật khẩu trong chuỗi kết nối database, kể cả khi nó nằm trong stack", async () => {
    const error = new Error("connect ECONNREFUSED");
    error.stack = "Error: connect ECONNREFUSED\n    at postgresql://user:SUPERSECRET@db.host:5432/postgres";

    await logError("db", error);

    const [row] = await rows();
    expect(row.stack).not.toContain("SUPERSECRET");
  });
});

describe("logError không ghi dữ liệu của câu lệnh hỏng", () => {
  // Drizzle chép mọi tham số vào câu lỗi, mà tham số là tin nhắn hoặc nội dung tệp.
  it("lỗi database chỉ còn lý do và câu lệnh, không còn tham số", async () => {
    const failed = await testDb
      .execute(sql`select ${"NOI DUNG RIENG TU"}::text, 1 / 0`)
      .then(() => null, (error: unknown) => error);
    expect(String(failed)).toContain("NOI DUNG RIENG TU");

    await logError("api/chat", failed);

    const [row] = await testDb.select().from(errorLog);
    expect(row.message).toContain("division by zero");
    expect(row.message).toContain("1 / 0");
    expect(`${row.message}${row.stack}`).not.toContain("NOI DUNG RIENG TU");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("NOI DUNG RIENG TU");
  });
});

describe("logError không bao giờ ném", () => {
  it("nuốt lỗi khi chính bảng error_log không ghi được", async () => {
    // Đây là luật số một của file này. logError chạy trong khối catch của
    // những đường đang hỏng sẵn — tự ném là biến một lỗi đã xử lý tử tế thành
    // 500, tức công cụ chẩn đoán làm hỏng đúng thứ nó theo dõi. Và tình huống
    // dễ xảy ra nhất chính là database hỏng, nên ở đây làm nó hỏng thật: đổi
    // tên bảng đi, không mock gì cả.
    await testDb.execute(sql`ALTER TABLE "error_log" RENAME TO "error_log_hidden"`);
    try {
      await expect(logError("api/chat", new Error("lỗi gốc"))).resolves.toBeUndefined();
    } finally {
      await testDb.execute(sql`ALTER TABLE "error_log_hidden" RENAME TO "error_log"`);
    }
  });

  it("vẫn console.error để lỗi hiện ra ngay cả khi database chết", async () => {
    await logError("api/chat", new Error("lỗi gốc"));

    expect(console.error).toHaveBeenCalled();
  });
});
