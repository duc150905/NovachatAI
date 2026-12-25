import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { redirect, notFound } from "next/navigation";
import { closeTestDb, ensureTestSchema, resetTables, testDb } from "./helpers/db";
import { errorLog } from "@/db/schema";
import { loggedAction } from "@/lib/logged-action";
import { ChatNotFoundError, ForbiddenError, NotSignedInError } from "@/lib/action-errors";

/**
 * Bọc server action để lý do THẬT của một lỗi được ghi lại ở phía máy chủ.
 *
 * Vì sao cần: khi một server action ném lỗi, Next CẮT `message` trước khi gửi
 * xuống trình duyệt (cố ý — message có thể chứa chi tiết nội bộ). Client chỉ
 * nhận được một `digest`. Nên nếu không ghi ở đây, bảng log biết "có gì đó
 * hỏng khi xoá đoạn chat" mà không bao giờ biết hỏng vì gì.
 */

const USER_ID = "11111111-1111-1111-1111-111111111111";

beforeAll(async () => {
  await ensureTestSchema();
});

beforeEach(async () => {
  await resetTables();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterAll(async () => {
  vi.restoreAllMocks();
  await closeTestDb();
});

async function rows() {
  return testDb.select().from(errorLog);
}

describe("loggedAction ghi lại rồi ném tiếp", () => {
  it("ghi lỗi kèm nhãn ngữ cảnh", async () => {
    await expect(
      loggedAction("chat/xoá đoạn chat", async () => {
        throw new Error("database không trả lời");
      })
    ).rejects.toThrow("database không trả lời");

    const [row] = await rows();
    expect(row.context).toBe("chat/xoá đoạn chat");
    expect(row.message).toContain("database không trả lời");
  });

  it("VẪN ném lỗi ra ngoài, không nuốt", async () => {
    // Nuốt lỗi ở đây thì giao diện tưởng thao tác đã thành công: đoạn chat
    // biến mất khỏi màn hình rồi hiện lại sau khi tải trang.
    const chay = loggedAction("chat/xoá đoạn chat", async () => {
      throw new Error("hỏng");
    });

    await expect(chay).rejects.toThrow("hỏng");
  });

  it("ghi kèm ai gặp lỗi và chi tiết mà thân hàm đưa vào", async () => {
    await expect(
      loggedAction("chat/xoá đoạn chat", async (ctx) => {
        ctx.userId = USER_ID;
        ctx.detail = "chatId=abc";
        throw new Error("hỏng");
      })
    ).rejects.toThrow();

    const [row] = await rows();
    expect(row.userId).toBe(USER_ID);
    expect(row.message).toContain("chatId=abc");
  });

  it("chạy trót lọt thì không ghi gì và trả đúng giá trị", async () => {
    const ket_qua = await loggedAction("chat/tạo đoạn chat", async () => "id-moi");

    expect(ket_qua).toBe("id-moi");
    expect(await rows()).toHaveLength(0);
  });
});

describe("KHÔNG ghi việc chưa đăng nhập", () => {
  it("người chưa đăng nhập gọi action thì không sinh hàng log nào", async () => {
    // Server action là endpoint HTTP thật, gọi được bằng curl mà không cần
    // cookie nào. Ghi log ở đây nghĩa là người lạ bơm được bao nhiêu hàng tuỳ
    // thích vào bảng — đúng lỗ đã bịt ở reportClientError. Và "chưa đăng nhập"
    // vốn không phải lỗi của app: nó là chuyện bình thường xảy ra mỗi khi một
    // phiên hết hạn.
    await expect(
      loggedAction("chat/xoá đoạn chat", async () => {
        throw new NotSignedInError();
      })
    ).rejects.toThrow();

    expect(await rows()).toHaveLength(0);
  });

  it("người không có quyền cũng không sinh hàng log nào", async () => {
    // Bất kỳ ai có tài khoản đều gọi được action chỉ-chủ-app bao nhiêu lần tuỳ
    // thích. Bài test này sinh ra từ một lần suite đỏ thật: khi mới bọc
    // loggedAction, việc dò trang lỗi tự đẻ ra hàng trong chính bảng lỗi.
    await expect(
      loggedAction("chat/đọc bảng lỗi", async () => {
        throw new ForbiddenError();
      })
    ).rejects.toThrow();

    expect(await rows()).toHaveLength(0);
  });

  it("đoạn chat không có, hoặc của người khác, cũng không sinh hàng log nào", async () => {
    await expect(
      loggedAction("chat/danh sách tệp", async () => {
        throw new ChatNotFoundError();
      })
    ).rejects.toBeInstanceOf(ChatNotFoundError);

    expect(await rows()).toHaveLength(0);
  });

  it("vẫn ném ra ngoài để giao diện biết là phải đăng nhập lại", async () => {
    await expect(
      loggedAction("chat/xoá đoạn chat", async () => {
        throw new NotSignedInError();
      })
    ).rejects.toBeInstanceOf(NotSignedInError);
  });
});

describe("KHÔNG ghi luồng điều khiển của Next", () => {
  it("redirect() không sinh hàng log nào", async () => {
    // Đây là cái bẫy của cả file này: `redirect` hoạt động BẰNG CÁCH ném ra
    // một lỗi nội bộ. Bọc try/catch mà không phân biệt thì mỗi lần chuyển
    // hướng bình thường lại đẻ một hàng "lỗi" — bảng đầy rác đúng thứ không
    // phải lỗi, và lỗi thật chìm nghỉm.
    await expect(
      loggedAction("chat/xoá tài khoản", async () => {
        redirect("/");
      })
    ).rejects.toThrow();

    expect(await rows()).toHaveLength(0);
  });

  it("notFound() cũng không sinh hàng log nào", async () => {
    await expect(
      loggedAction("chat/đọc bảng lỗi", async () => {
        notFound();
      })
    ).rejects.toThrow();

    expect(await rows()).toHaveLength(0);
  });
});
