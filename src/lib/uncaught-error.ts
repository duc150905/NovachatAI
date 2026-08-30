import { describeError } from "./error-message";

/**
 * Bắt những lỗi KHÔNG ai bắt: ném ra từ một event handler, hoặc một promise bị
 * từ chối mà không có `.catch`.
 *
 * Chúng không đi qua ranh giới lỗi của React — React chỉ bắt lỗi xảy ra trong
 * lúc render — nên trước file này, chúng rơi vào hư không hoàn toàn: không
 * hàng nào trong bảng, không gì ngoài console của đúng người gặp phải.
 *
 * Nhận `target` làm THAM SỐ thay vì đọc thẳng `window`, để phần quyết định
 * "báo hay không báo" test được bằng một cái window giả mà không cần kéo cả
 * jsdom vào dự án chỉ vì một tệp.
 */

/**
 * Trần số báo cáo cho MỖI lần tải trang.
 *
 * Một vòng lặp render hỏng bắn lỗi liên tục chứ không bắn một lần. Không có
 * trần thì mỗi người dùng gặp nó bơm hàng nghìn hàng vào bảng, mỗi hàng là một
 * vòng gọi mạng — công cụ theo dõi tự trở thành một trận tấn công. Mười là đủ:
 * lỗi thứ mười một gần như luôn là lỗi thứ nhất lặp lại.
 */
export const MAX_REPORTS_PER_PAGE = 10;

type Reporter = (context: string, error: unknown, detail?: string) => void;

/**
 * Đúng bấy nhiêu phần của `window` mà file này cần. Khai hẹp như vậy chính là
 * thứ cho phép test bắn sự kiện thật vào một cái window giả.
 */
type Listenable = {
  addEventListener(type: string, handler: (event: Event) => void): void;
  removeEventListener(type: string, handler: (event: Event) => void): void;
};

type ErrorEventish = {
  message?: unknown;
  error?: unknown;
  filename?: unknown;
  lineno?: unknown;
  colno?: unknown;
  target?: unknown;
};

type RejectionEventish = { reason?: unknown };

/**
 * Trình duyệt bắn "Script error." khi script khác origin ném lỗi, và giấu sạch
 * mọi thứ còn lại — không message thật, không stack, không dòng nào. Một hàng
 * log không nói được điều gì thì tệ hơn là không có hàng nào.
 */
const OPAQUE_MESSAGE = /^script error\.?$/i;

export function installUncaughtErrorReporting(target: Listenable, report: Reporter): () => void {
  let sent = 0;
  const seen = new Set<string>();

  /** Trả true nếu lỗi này đáng gửi đi — chỉ gọi khi đã chắc là lỗi thật. */
  const shouldSend = (key: string): boolean => {
    if (sent >= MAX_REPORTS_PER_PAGE) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    sent += 1;
    return true;
  };

  const send = (context: string, error: unknown, detail?: string) => {
    // Toàn bộ thân handler nằm trong try/catch: nó chạy trong vòng lặp sự kiện
    // của trình duyệt, nên ném ở đây là sinh ra đúng loại lỗi mà nó vừa được
    // lắp vào để bắt.
    try {
      if (!shouldSend(describeError(error))) return;
      report(context, error, detail);
    } catch {
      // Không còn đường nào để báo nữa. Im lặng là lựa chọn duy nhất.
    }
  };

  const onError = (raw: Event) => {
    // Ép kiểu tại RANH GIỚI: `ErrorEvent` và `PromiseRejectionEvent` là hai
    // lớp con của Event, và đọc trường của chúng qua kiểu Event thì không có
    // trường nào cả.
    const event = raw as ErrorEventish;

    // KHÔNG có bộ lọc riêng cho lỗi tải tài nguyên (ảnh 404, script hỏng), và
    // đó là chủ ý sau khi thử: sự kiện "error" của tài nguyên KHÔNG nổi bọt,
    // nên với listener không bật `capture` như ở đây nó không bao giờ tới
    // window. Bản đầu có một dòng kiểm `event.target !== target`; phá dòng đó
    // đi thì không test nào đỏ, vì nó là code chết. Hệ quả phải biết: lỗi tải
    // một chunk JS cũng không tới được đây. Muốn bắt thì phải đăng ký thêm một
    // listener CÓ capture, và khi đó mới cần lại bộ lọc kia.
    const message = typeof event.message === "string" ? event.message : "";
    if (!event.error && (!message || OPAQUE_MESSAGE.test(message.trim()))) return;

    const where =
      typeof event.filename === "string" && event.filename
        ? `${event.filename}:${event.lineno ?? "?"}:${event.colno ?? "?"}`
        : undefined;

    send("lỗi không ai bắt", event.error ?? message, where);
  };

  const onRejection = (raw: Event) => {
    send("promise không ai bắt", (raw as RejectionEventish).reason);
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);

  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
