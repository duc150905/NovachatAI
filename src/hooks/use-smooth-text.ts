"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Hiển thị dần văn bản ĐÃ nhận được để tạo hiệu ứng gõ chữ mượt mà.
 *
 * Vì sao cần: Gemini không nhỏ giọt từng token mà gửi về từng cụm lớn
 * (đo thực tế: ~90 ký tự mỗi ~100ms). Nếu render thẳng, chữ nhảy ra thành
 * "cục" chứ không chảy đều.
 *
 * Vì sao làm ở client mà không phải server: chèn độ trễ ở server
 * (`smoothStream` của AI SDK) tuy làm đều nhịp nhưng đo được là kéo dài tổng
 * thời gian gấp ~2.5 lần (5.8s -> 14.8s cho một câu trả lời dài), vì nó chặn
 * luồng lại để rải chữ. Ở client thì chữ đã nằm sẵn trong máy rồi, nên hiển
 * thị dần KHÔNG tốn thêm giây nào — chỉ là chuyện vẽ ra lúc nào.
 *
 * Tốc độ hiện chữ tự thích ứng: mỗi khung hình hiện một phần tỉ lệ với lượng
 * chữ đang chờ, nên khi model trả nhanh thì nó cũng hiện nhanh theo, không bao
 * giờ bị tụt lại phía sau luồng dữ liệu.
 */

// Số khung hình để hiện hết phần chữ đang chờ. Nhỏ hơn = bám luồng sát hơn
// nhưng giật hơn; lớn hơn = mượt hơn nhưng trễ hơn. 8 khung ≈ 130ms ở 60fps.
const CATCH_UP_FRAMES = 8;
// Luôn hiện ít nhất ngần này ký tự mỗi khung, để đoạn cuối không bị lê thê.
const MIN_CHARS_PER_FRAME = 2;

export function useSmoothText(fullText: string, enabled: boolean): string {
  const [revealedLength, setRevealedLength] = useState(0);

  // Giữ văn bản mới nhất trong ref để vòng lặp animation đọc được giá trị hiện
  // tại mà không phải khởi động lại mỗi khi có token mới về.
  const fullTextRef = useRef(fullText);
  fullTextRef.current = fullText;

  useEffect(() => {
    if (!enabled) return;

    let frameId = requestAnimationFrame(function step() {
      setRevealedLength((current) => {
        const target = fullTextRef.current.length;
        // Nội dung bị thay ngắn hơn (regenerate/edit) thì bám theo ngay.
        if (current >= target) return Math.min(current, target);

        const remaining = target - current;
        const advance = Math.max(
          MIN_CHARS_PER_FRAME,
          Math.ceil(remaining / CATCH_UP_FRAMES)
        );
        return Math.min(target, current + advance);
      });

      frameId = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frameId);
  }, [enabled]);

  // Khi đã stream xong, hiện trọn vẹn — không để animation giữ lại chữ nào.
  if (!enabled) return fullText;

  return fullText.slice(0, revealedLength);
}
