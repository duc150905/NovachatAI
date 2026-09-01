"use client";

import { useEffect, useRef } from "react";

/**
 * Khối "Google Search Suggestions" — những câu tìm kiếm model đã gõ vào Google.
 *
 * Google gửi về NGUYÊN một đoạn HTML kèm `<style>` của họ, và điều khoản
 * Grounding đòi hiển thị nó nguyên bản mỗi khi hiện một câu trả lời có tra web.
 * Vì vậy ở đây không sửa, không lọc, không đổi style của họ.
 *
 * DỰNG TRONG SHADOW DOM, không `dangerouslySetInnerHTML` thẳng vào trang. Thẻ
 * `<style>` của Google mà chèn vào document thì thành CSS toàn cục của cả app:
 * hôm nay chưa đụng vì app không dùng tên class chung chung như `container` hay
 * `chip`, nhưng đó là may chứ không phải thiết kế — Google đổi đoạn HTML đó lúc
 * nào không ai báo, và khi đụng thì triệu chứng hiện ra ở chỗ không liên quan.
 * Shadow root nhốt style lại, và vẫn giữ nguyên bản nên vẫn đúng điều khoản.
 *
 * Một tính chất tiện của `innerHTML`: nó KHÔNG chạy `<script>`. Nội dung này đến
 * từ Google chứ không phải người dùng, nhưng đó vẫn là HTML của bên thứ ba, nên
 * việc script không chạy được là điều đáng biết và đáng giữ.
 *
 * Khối này tồn tại ở HAI nơi gọi — `chat-message.tsx` và trang chia sẻ. Đó là cố
 * ý, cùng lý do với khối chip nguồn: trang chia sẻ không được kéo theo bộ máy
 * phản hồi/tạo lại/sửa. Sửa một bên thì phải sửa bên kia.
 */
export default function SearchEntryPoint({ html }: { html: string | null | undefined }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !html) return;

    // `attachShadow` ném nếu gọi lần hai trên cùng một phần tử, nên dùng lại
    // shadow root đã có — React Strict Mode chạy effect hai lần ở môi trường
    // dev, và không có nhánh này thì mở trang là thấy lỗi ngay.
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    root.innerHTML = html;

    return () => {
      root.innerHTML = "";
    };
  }, [html]);

  if (!html) return null;

  return <div data-google-search-suggestions className="mt-2" ref={hostRef} />;
}
