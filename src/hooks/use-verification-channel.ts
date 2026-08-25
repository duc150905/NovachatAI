"use client";

import { useEffect, useRef } from "react";
import { useSearchParam } from "./use-search-param";

/**
 * Bắt tay giữa hai tab khi người dùng bấm link xác nhận trong email.
 *
 * Có hai tab cùng lúc và chúng đóng vai khác nhau:
 *
 *   TAB A — tab gốc, nơi người dùng vừa bấm "Đăng ký" và đang đứng chờ.
 *   TAB B — tab mới do trình duyệt mở từ link trong email, có `?verified=...`.
 *
 * TAB B báo cho TAB A rồi tự chuyển vào chat; TAB A nhận tin, hiện lời chúc
 * mừng rồi cũng vào chat. Không có kênh này thì TAB A nằm lại vĩnh viễn ở màn
 * hình "kiểm tra hộp thư" dù tài khoản đã kích hoạt xong.
 *
 * Tách khỏi trang đăng nhập vì nó không vẽ gì cả: toàn bộ là chuyện vòng đời
 * và điều hướng, chỉ dính tới giao diện đúng một điểm — lúc gọi `onVerified`.
 */
export function useVerificationChannel(onVerified: () => void) {
  /**
   * Trạng thái "đang xác thực link" suy thẳng ra từ query param, KHÔNG phải
   * state: nó chỉ phụ thuộc vào URL và không bao giờ đổi trong suốt đời
   * component. Trước đây nó là useState được set trong thân effect, mà setState
   * đồng bộ trong effect bắt React render lại lần hai ngay sau lần đầu — người
   * dùng thấy form đăng nhập nhoáng lên trước khi màn hình chờ thay thế.
   *
   * `verifiedType` cũ cũng đã bị bỏ: nó chỉ từng được gán đúng một giá trị
   * "signup", và chỉ được đọc bên trong nhánh mà điều kiện đó đã đúng — nên
   * nhánh tiêu đề "Đăng nhập thành công!" không bao giờ chạy tới được.
   */
  const verified = useSearchParam("verified");
  const isVerifyingLink = verified === "signup";

  /**
   * Giữ callback trong ref chứ không đưa vào deps của effect.
   *
   * Nơi gọi truyền một arrow function mới ở mỗi lần render; để nó trong deps
   * thì mỗi lần render lại đóng kênh cũ và mở kênh mới — và một tin nhắn đến
   * đúng khoảnh khắc giữa hai việc đó sẽ rơi mất. Effect chỉ phụ thuộc vào
   * `verified`, đúng như bản trước khi tách.
   */
  const onVerifiedRef = useRef(onVerified);
  // Cập nhật trong effect chứ không phải giữa lúc render: sửa ref khi đang
  // render là thứ React nói thẳng là không được (react-hooks/refs), vì cùng
  // một lần render có thể bị bỏ đi rồi chạy lại. Effect chạy sau khi render
  // xong, mà kênh chỉ đọc .current lúc có tin nhắn tới — luôn muộn hơn thế.
  useEffect(() => {
    onVerifiedRef.current = onVerified;
  }, [onVerified]);

  useEffect(() => {
    const isVerifiedTab = verified === "signup" || verified === "login" || verified === "true";
    const channel = new BroadcastChannel("auth_verification");

    if (isVerifiedTab) {
      if (verified === "login" || verified === "true") {
        channel.close();
        window.location.href = "/chat";
        return;
      }

      // TAB B (Tab mới xác thực): Báo cho TAB A biết rồi tự redirect sang chat
      channel.postMessage({ type: "EMAIL_VERIFIED", verifiedType: "signup" });

      const timer = setTimeout(() => {
        channel.close();
        window.location.href = "/chat";
      }, 1500);

      return () => {
        clearTimeout(timer);
        channel.close();
      };
    } else {
      // TAB A (Tab gốc): Lắng nghe sự kiện xác thực
      channel.onmessage = (event) => {
        if (event.data?.type === "EMAIL_VERIFIED") {
          // Hiện modal đăng ký thành công, rồi redirect sau 2s
          onVerifiedRef.current();
          setTimeout(() => {
            channel.close();
            window.location.href = "/chat";
          }, 2000);
        }

        // Người dùng vừa đổi xong mật khẩu ở tab mở từ link trong email. Tab này
        // đang đứng ở màn hình "kiểm tra hộp thư" — nội dung đã cũ, và phiên đăng
        // nhập cũng đã được tạo, nên cứ vào thẳng chat.
        if (event.data?.type === "PASSWORD_RESET_DONE") {
          channel.close();
          window.location.href = "/chat";
        }
      };

      return () => {
        channel.close();
      };
    }
  }, [verified]);

  return { isVerifyingLink };
}
