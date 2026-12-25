import { unstable_rethrow } from "next/navigation";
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
  addEventListener(
    type: string,
    handler: (event: Event) => void,
    options?: { capture?: boolean }
  ): void;
  removeEventListener(
    type: string,
    handler: (event: Event) => void,
    options?: { capture?: boolean }
  ): void;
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

/**
 * Loại thẻ mà việc tải hỏng làm HỎNG APP, chứ không chỉ xấu đi.
 *
 * Thiếu một chunk JS thì trang không dựng nổi — người dùng thấy màn hình
 * trắng, và trước file này thì không có dấu vết nào ở đâu. Thiếu một ảnh thì
 * chỉ là một ô vỡ, mà ảnh hỏng lại xảy ra thường xuyên (một tệp đính kèm bị
 * xoá là đủ). Đẩy ảnh vào bảng chỉ dìm chết những lỗi đáng đọc.
 */
const CRITICAL_TAGS = new Set(["SCRIPT", "LINK"]);

/**
 * Lỗi của một tiện ích trình duyệt, không phải của app: tiện ích chạy ngay trong
 * trang nên `window` nhận luôn lỗi của nó. Đã có thật: một tiện ích VPN để lại 10
 * hàng ngày 21/12/2026.
 *
 * MỌI dòng stack phải là của tiện ích. Tiện ích hay bọc `fetch`, nên lỗi mạng của
 * chính app cũng có dòng đầu là của nó.
 */
function isFromExtension(error: unknown, where = ""): boolean {
  const stack = error instanceof Error ? (error.stack ?? "") : "";
  const files = (stack || where).match(/[\w-]+:\/\/[^\s)]+:\d+/g) ?? [];
  return files.length > 0 && files.every((file) => /^[\w-]+-extension:/.test(file));
}

export function installUncaughtErrorReporting(
  listenTarget: Listenable,
  report: Reporter
): () => void {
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
      // Server action gọi `redirect()` thì Next luôn từ chối promise của nó, dù
      // việc chuyển trang vẫn chạy đúng. Ném lại ở đây là rơi vào catch bên dưới.
      unstable_rethrow(error);
      if (isFromExtension(error, detail)) return;
      if (!shouldSend(describeError(error))) return;
      report(context, error, detail);
    } catch {
      // Lệnh chuyển trang của Next, hoặc chính việc báo lỗi hỏng: im lặng.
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

  /**
   * Lỗi TẢI tài nguyên. Chỉ pha `capture` mới thấy chúng: sự kiện lỗi của
   * <script>, <link>, <img> không nổi bọt, nên một listener thường trên window
   * không bao giờ nhận được.
   *
   * Ở pha capture, listener trên window thấy CẢ những lỗi mà `onError` đã xử
   * lý, nên phải có gì đó chặn việc báo hai lần. Thứ chặn được là phép kiểm
   * `tagName`: window không có tagName, phần tử thì có.
   *
   * Bản đầu còn thêm một dòng `target !== listenTarget` cho đúng ý định. Phá
   * dòng đó đi thì không test nào đỏ — phép kiểm tagName đã bao trùm nó. Lần
   * thứ ba trong đợt này một dòng "phòng thủ" hoá ra là code chết, nên nó bị
   * bỏ như hai lần trước: giữ lại chỉ tạo cảm giác an toàn mà không có phép
   * kiểm nào canh.
   */
  const onResourceError = (raw: Event) => {
    const target = (raw as ErrorEventish).target as
      | { tagName?: unknown; src?: unknown; href?: unknown }
      | undefined;

    if (!target || typeof target.tagName !== "string") return;
    if (!CRITICAL_TAGS.has(target.tagName)) return;

    const url = typeof target.src === "string" ? target.src : String(target.href ?? "");
    // Dựng một Error mang URL trong câu lỗi, không phải trong `detail`: phần
    // gộp nhóm tính theo câu lỗi, nên hai chunk khác nhau phải là hai dòng.
    send("tài nguyên không tải được", new Error(`Không tải được: ${url}`));
  };

  const onRejection = (raw: Event) => {
    send("promise không ai bắt", (raw as RejectionEventish).reason);
  };

  listenTarget.addEventListener("error", onError);
  listenTarget.addEventListener("unhandledrejection", onRejection);
  listenTarget.addEventListener("error", onResourceError, { capture: true });

  return () => {
    listenTarget.removeEventListener("error", onError);
    listenTarget.removeEventListener("unhandledrejection", onRejection);
    listenTarget.removeEventListener("error", onResourceError, { capture: true });
  };
}
