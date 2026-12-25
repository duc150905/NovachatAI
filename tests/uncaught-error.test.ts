import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { redirect } from "next/navigation";
import {
  installUncaughtErrorReporting,
  MAX_REPORTS_PER_PAGE,
} from "@/lib/uncaught-error";

/**
 * Lỗi KHÔNG ai bắt — ném từ một event handler, hay một promise bị từ chối mà
 * không có `.catch`. Chúng không đi qua ranh giới lỗi của React, nên trước khi
 * có file này chúng rơi vào hư không hoàn toàn.
 *
 * Không cần jsdom: `installUncaughtErrorReporting` nhận vào bất cứ thứ gì có
 * addEventListener/removeEventListener, nên ở đây đưa cho nó một cái giả nhỏ
 * xíu và bắn sự kiện thật vào. Đó cũng là lý do hàm nhận `target` làm tham số
 * thay vì đọc thẳng `window`.
 */

// Cùng kiểu mà `window` thật đưa cho listener. Sự kiện bắn ra dưới đây là
// object trần — đúng những trường mà mã sản phẩm đọc tới, không hơn.
type Handler = (event: Event) => void;

function fakeWindow() {
  // Khoá theo cả pha: một listener bật `capture` và một listener thường là hai
  // đăng ký khác nhau, và trong trình duyệt chúng nhận những sự kiện khác nhau
  // — lỗi tải tài nguyên KHÔNG nổi bọt nên chỉ pha capture mới thấy.
  const handlers = new Map<string, Handler[]>();
  const key = (type: string, options?: { capture?: boolean }) =>
    options?.capture ? `${type}!capture` : type;

  const self = {
    addEventListener(type: string, handler: Handler, options?: { capture?: boolean }) {
      const k = key(type, options);
      handlers.set(k, [...(handlers.get(k) ?? []), handler]);
    },
    removeEventListener(type: string, handler: Handler, options?: { capture?: boolean }) {
      const k = key(type, options);
      handlers.set(k, (handlers.get(k) ?? []).filter((h) => h !== handler));
    },
    dispatch(type: string, event: Record<string, unknown>) {
      for (const handler of handlers.get(type) ?? []) handler(event as unknown as Event);
    },
    /** Sự kiện chỉ tới được pha capture: lỗi tải của <script>, <img>, <link>. */
    dispatchCapture(type: string, event: Record<string, unknown>) {
      const full = { target: self, ...event };
      for (const handler of handlers.get(`${type}!capture`) ?? [])
        handler(full as unknown as Event);
    },
    count(type: string, options?: { capture?: boolean }) {
      return (handlers.get(key(type, options)) ?? []).length;
    },
  };
  return self;
}

type Report = { context: string; error: unknown; detail?: string };

function setup() {
  const win = fakeWindow();
  const reports: Report[] = [];
  const stop = installUncaughtErrorReporting(win, (context, error, detail) =>
    reports.push({ context, error, detail })
  );
  return { win, reports, stop };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("lỗi không ai bắt", () => {
  it("báo lại lỗi ném ra ngoài mọi khối catch", async () => {
    const { win, reports } = setup();
    const error = new Error("useRef is not defined");

    win.dispatch("error", { message: error.message, error });

    expect(reports).toHaveLength(1);
    expect(reports[0].error).toBe(error);
  });

  it("kèm chỗ xảy ra vào phần chi tiết", async () => {
    const { win, reports } = setup();

    win.dispatch("error", {
      message: "hỏng",
      error: new Error("hỏng"),
      filename: "http://localhost:3000/_next/static/chunks/app.js",
      lineno: 42,
      colno: 7,
    });

    expect(reports[0].detail).toContain("app.js");
    expect(reports[0].detail).toContain("42");
  });

  it("KHÔNG báo lệnh chuyển trang của Next: server action gọi redirect() thì promise luôn bị từ chối", async () => {
    const { win, reports } = setup();
    let redirectError: unknown;
    try {
      redirect("/chat");
    } catch (error) {
      redirectError = error;
    }

    win.dispatch("unhandledrejection", { reason: redirectError });
    win.dispatch("error", { message: "NEXT_REDIRECT", error: redirectError });

    expect(reports).toHaveLength(0);
  });

  describe("lỗi của tiện ích trình duyệt chạy nhờ trong trang", () => {
    const withStack = (stack: string) => Object.assign(new Error("hỏng"), { stack });
    const EXT = "chrome-extension://abcdefgh/executors/200.js:1:761";
    const APP = "http://localhost:3000/_next/static/chunks/app.js:10:5";

    it.each([
      ["Chrome", `Error: hỏng\n    at b (${EXT})\n    at new Promise (<anonymous>)\n    at T (${EXT})`],
      ["Firefox", "b@moz-extension://1234-5678/content.js:1:2\nT@moz-extension://1234-5678/content.js:3:4"],
    ])("%s: mọi dòng stack đều của tiện ích thì không báo", async (_, stack) => {
      const { win, reports } = setup();
      win.dispatch("unhandledrejection", { reason: withStack(stack) });
      win.dispatch("error", { message: "hỏng", error: withStack(stack) });
      expect(reports).toHaveLength(0);
    });

    it("không có stack thì xem tệp gây lỗi", async () => {
      const { win, reports } = setup();
      win.dispatch("error", { message: "hỏng", filename: "chrome-extension://abcdefgh/a.js", lineno: 1, colno: 2 });
      expect(reports).toHaveLength(0);
    });

    // Tiện ích hay bọc `fetch`: lỗi mạng của CHÍNH APP khi đó có dòng đầu là của
    // tiện ích, và giấu nó đi là mất một lỗi thật.
    it("có dính dòng nào của app thì vẫn báo", async () => {
      const { win, reports } = setup();
      win.dispatch("unhandledrejection", {
        reason: withStack(`TypeError: Failed to fetch\n    at fetch (${EXT})\n    at send (${APP})`),
      });
      expect(reports).toHaveLength(1);
    });
  });

  it("báo cả promise bị từ chối mà không ai bắt", async () => {
    const { win, reports } = setup();
    const reason = new Error("fetch hỏng");

    win.dispatch("unhandledrejection", { reason });

    expect(reports).toHaveLength(1);
    expect(reports[0].error).toBe(reason);
  });

  it("nhận cả promise bị từ chối bằng thứ không phải Error", async () => {
    const { win, reports } = setup();

    win.dispatch("unhandledrejection", { reason: "chuỗi trần" });

    expect(reports).toHaveLength(1);
    expect(reports[0].error).toBe("chuỗi trần");
  });
});

describe("những thứ CỐ Ý không báo", () => {
  it("bỏ qua sự kiện error không mang theo thông tin nào", async () => {
    // Dạng này chính là sự kiện của một tài nguyên tải hỏng (<img>, <script>):
    // không `error`, không `message`. Một hàng log rỗng thì tệ hơn không có.
    //
    // Lưu ý phạm vi: sự kiện của tài nguyên KHÔNG nổi bọt lên window, nên với
    // listener không bật capture nó vốn đã không tới đây. Bài test này canh
    // nhánh "không có thông tin", không phải canh một bộ lọc theo target —
    // bộ lọc đó từng tồn tại và đã bị bỏ vì phá nó đi không test nào đỏ.
    const { win, reports } = setup();

    win.dispatch("error", { target: { tagName: "IMG" } });

    expect(reports).toHaveLength(0);
  });

  it('bỏ qua "Script error." từ script khác origin', async () => {
    // Trình duyệt giấu sạch thông tin của script khác origin và chỉ để lại
    // đúng chuỗi này. Một hàng log không nói được gì thì tệ hơn là không có.
    const { win, reports } = setup();

    win.dispatch("error", { message: "Script error.", target: undefined });

    expect(reports).toHaveLength(0);
  });
});

describe("tài nguyên tải hỏng", () => {
  it("báo khi một chunk JS không tải được", async () => {
    // Đây là lỗi làm TRẮNG app: thiếu một chunk thì trang không dựng nổi. Nó
    // chỉ tới được pha capture, vì sự kiện lỗi của tài nguyên không nổi bọt.
    const { win, reports } = setup();

    win.dispatchCapture("error", {
      target: { tagName: "SCRIPT", src: "http://localhost:3000/_next/static/chunks/app.js" },
    });

    expect(reports).toHaveLength(1);
    expect(reports[0].context).toBe("tài nguyên không tải được");
    expect(String((reports[0].error as Error).message)).toContain("chunks/app.js");
  });

  it("báo cả stylesheet hỏng", async () => {
    const { win, reports } = setup();

    win.dispatchCapture("error", {
      target: { tagName: "LINK", href: "http://localhost:3000/_next/static/css/app.css" },
    });

    expect(reports).toHaveLength(1);
  });

  it("KHÔNG báo ảnh 404", async () => {
    // Ảnh hỏng không làm app ngừng chạy, và nó xảy ra thường xuyên — một tệp
    // đính kèm bị xoá là đủ. Đẩy vào bảng chỉ dìm chết những lỗi đáng đọc.
    const { win, reports } = setup();

    win.dispatchCapture("error", { target: { tagName: "IMG", src: "/anh-da-xoa.png" } });

    expect(reports).toHaveLength(0);
  });

  it("KHÔNG báo hai lần khi lỗi thường đi qua pha capture", async () => {
    // Ở pha capture, listener trên window cũng thấy chính những lỗi mà listener
    // thường đã xử lý. Không phân biệt theo target thì mỗi lỗi vào bảng hai lần
    // với hai nhãn khác nhau.
    const { win, reports } = setup();

    win.dispatchCapture("error", { message: "hỏng", error: new Error("hỏng") });

    expect(reports).toHaveLength(0);
  });

  it("gỡ cả listener pha capture khi dọn dẹp", async () => {
    const { win, stop } = setup();

    stop();

    expect(win.count("error", { capture: true })).toBe(0);
  });
});

describe("chặn bơm rác", () => {
  it("chỉ báo MỘT lần cho cùng một lỗi lặp lại", async () => {
    const { win, reports } = setup();

    for (let i = 0; i < 5; i++) {
      win.dispatch("error", { message: "hỏng", error: new Error("hỏng") });
    }

    expect(reports).toHaveLength(1);
  });

  it("có trần cho mỗi lần tải trang, kể cả khi mọi lỗi đều khác nhau", async () => {
    // Một vòng lặp render hỏng bắn lỗi liên tục. Không có trần thì mỗi người
    // dùng gặp nó bơm hàng nghìn hàng, và mỗi hàng là một vòng gọi mạng.
    const { win, reports } = setup();

    for (let i = 0; i < MAX_REPORTS_PER_PAGE + 20; i++) {
      win.dispatch("error", { message: `hỏng ${i}`, error: new Error(`hỏng ${i}`) });
    }

    expect(reports).toHaveLength(MAX_REPORTS_PER_PAGE);
  });
});

describe("không được tự gây thêm lỗi", () => {
  it("gỡ cả hai listener khi dọn dẹp", async () => {
    const { win, stop } = setup();

    stop();

    expect(win.count("error")).toBe(0);
    expect(win.count("unhandledrejection")).toBe(0);
  });

  it("KHÔNG ném ra ngoài kể cả khi việc báo lỗi tự hỏng", async () => {
    // Handler này chạy trong vòng lặp sự kiện của trình duyệt. Ném ở đây là
    // sinh ra đúng loại lỗi mà nó vừa được lắp vào để bắt.
    const win = fakeWindow();
    installUncaughtErrorReporting(win, () => {
      throw new Error("chính việc báo lỗi cũng hỏng");
    });

    expect(() =>
      win.dispatch("error", { message: "hỏng", error: new Error("hỏng") })
    ).not.toThrow();
  });
});
