"use client";

import { useEffect } from "react";
import styles from "@/components/ui/tech-surface.module.css";

/**
 * Bật hiệu ứng hiện dần khi cuộn cho mọi phần tử mang class `.reveal` của
 * tech-surface.module.css. Không vẽ gì cả.
 *
 * Thứ tự trong effect là cố ý: đánh dấu sẵn (`data-revealed`) mọi phần tử ĐANG
 * nằm trong màn hình hoặc đã cuộn qua, RỒI mới bật `html[data-reveal="on"]` —
 * thứ khiến CSS ẩn những phần tử chưa đánh dấu. Làm ngược lại thì phần đang
 * nhìn thấy nháy tắt rồi hiện lại, vì lần gọi đầu của IntersectionObserver đến
 * muộn hơn một khung hình.
 *
 * Bật "giảm chuyển động" hoặc không có IntersectionObserver thì không làm gì,
 * và nội dung hiện đầy đủ như trang tĩnh.
 */
export default function ScrollReveal() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const root = document.documentElement;
    const reveal = (el: Element) => el.setAttribute("data-revealed", "");

    const pending: Element[] = [];
    document.querySelectorAll(`.${styles.reveal}`).forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight) reveal(el);
      else pending.push(el);
    });
    root.dataset.reveal = "on";

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          reveal(entry.target);
          observer.unobserve(entry.target);
        }
      },
      // Chờ phần tử nhô lên hẳn một đoạn mới chạy, để người xem kịp thấy nó.
      { rootMargin: "0px 0px -12% 0px" }
    );
    pending.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      delete root.dataset.reveal;
    };
  }, []);

  return null;
}
