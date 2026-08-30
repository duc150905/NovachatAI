import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Phía trình duyệt. Không chạm database — server action là ranh giới, và ở đây
 * nó bị thay bằng bản ghi lại lời gọi.
 *
 * Bài quan trọng nhất trong file là bài cuối: helper này chạy trong khối catch
 * của trình duyệt, nên nó không được ném, kể cả khi chính lời gọi mạng hỏng.
 */

const calls: unknown[] = [];
let actionImpl: (report: unknown) => Promise<void> = async (report) => {
  calls.push(report);
};

vi.mock("@/app/actions", () => ({
  reportClientError: (report: unknown) => actionImpl(report),
}));

beforeEach(() => {
  calls.length = 0;
  actionImpl = async (report) => {
    calls.push(report);
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function report(context: string, error: unknown, detail?: string) {
  const { reportError } = await import("@/lib/report-error");
  return reportError(context, error, detail);
}

describe("reportError (trình duyệt)", () => {
  it("gửi câu lỗi và stack lên máy chủ", async () => {
    const error = new Error("useRef is not defined");

    report("thanh bên", error);
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({ context: "thanh bên", message: "useRef is not defined" });
    expect((calls[0] as { stack?: string }).stack).toContain("useRef is not defined");
  });

  it("vẫn console.error như trước, để DevTools không mất thông tin", async () => {
    // `await` chứ không bỏ trống: `report` ở đây phải nạp module động trước đã,
    // và không đợi thì phần khẳng định chạy trước cả lời gọi cần kiểm.
    await report("thanh bên", new Error("hỏng"));

    expect(console.error).toHaveBeenCalled();
  });

  it("nhận cả thứ ném ra không phải Error", async () => {
    report("thanh bên", "chuỗi trần");
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({ message: "chuỗi trần" });
  });

  it("chuyển tiếp chi tiết kèm theo lên máy chủ", async () => {
    await report("ranh giới lỗi", new Error("hỏng"), "digest=1a2b3c");
    await vi.waitFor(() => expect(calls).toHaveLength(1));

    expect(calls[0]).toMatchObject({ detail: "digest=1a2b3c" });
  });

  it("KHÔNG ném và không tạo promise bị reject khi lời gọi máy chủ hỏng", async () => {
    // Mạng rớt, hoặc chính server action trả 500. Nếu chỗ này để promise bị
    // reject thoát ra, trình duyệt báo unhandled rejection — tức là công cụ
    // theo dõi lỗi tự tạo thêm một lỗi mới.
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    actionImpl = async () => {
      throw new Error("mạng rớt");
    };

    expect(() => report("thanh bên", new Error("hỏng"))).not.toThrow();

    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off("unhandledRejection", onRejection);
    expect(rejections).toHaveLength(0);
  });
});
