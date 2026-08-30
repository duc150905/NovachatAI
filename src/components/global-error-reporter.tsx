"use client";

import { useEffect } from "react";
import { installUncaughtErrorReporting } from "@/lib/uncaught-error";
import { reportError } from "@/lib/report-error";

/**
 * Lắp bộ bắt lỗi không ai bắt vào `window`. Không vẽ gì cả.
 *
 * Đặt ở layout GỐC chứ không phải layout chat: lỗi loại này không chờ người
 * dùng đăng nhập xong mới xảy ra. (Báo cáo lúc chưa đăng nhập vẫn bị server
 * action bỏ qua — xem `src/app/actions.ts` — nhưng chỗ lắp thì đúng ở đây, và
 * hôm nào có trần theo IP thì không phải chuyển gì nữa.)
 *
 * Toàn bộ phần quyết định nằm trong `@/lib/uncaught-error` để test được mà
 * không cần jsdom; ở đây chỉ còn đúng một việc là nối nó với `window`.
 */
export default function GlobalErrorReporter() {
  // Hàm install trả về chính hàm dọn dẹp, nên trả thẳng nó cho React. Không
  // gỡ listener khi unmount thì mỗi lần layout dựng lại là thêm một bộ nghe
  // nữa, và một lỗi sẽ được báo nhiều lần.
  useEffect(() => installUncaughtErrorReporting(window, reportError), []);

  return null;
}
