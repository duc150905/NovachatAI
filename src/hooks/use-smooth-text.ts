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
 * giờ bị tụt lại quá xa phía sau luồng dữ liệu.
 *
 * QUAN TRỌNG: animation phải chạy nốt SAU KHI luồng đã đóng. Câu trả lời ngắn
 * về hết chỉ trong ~350ms (~21 khung hình) — không đủ để hiện hết chữ. Nếu cứ
 * hễ luồng đóng là nhảy sang hiện toàn bộ thì phần chưa kịp hiện sẽ đổ ra một
 * cục, đúng triệu chứng "vẫn quăng ra hết câu trả lời". Vì vậy hook tự theo dõi
 * việc mình còn nợ chữ hay không, và chỉ báo hết animation khi đã hiện trọn vẹn.
 */

// Số khung hình để hiện hết phần chữ đang chờ. Nhỏ hơn = bám luồng sát hơn
// nhưng giật hơn; lớn hơn = mượt hơn nhưng trễ hơn. 8 khung ≈ 130ms ở 60fps.
const CATCH_UP_FRAMES = 8;
// Luôn hiện ít nhất ngần này ký tự mỗi khung, để đoạn cuối không bị lê thê.
const MIN_CHARS_PER_FRAME = 2;
// Trần mỗi khung hình. Đây là thứ quyết định cảm giác nhanh/chậm.
//
// Không có trần thì tốc độ hiện chữ bị Gemini quyết định: model trả ~90 ký tự
// mỗi ~100ms, nên vòng lặp phải nhả tới ~22 ký tự (≈4 từ) trong một khung hình
// mới bám kịp — mắt đọc ra thành "quăng cả cụm" chứ không phải gõ chữ.
//
// Trần cũ là 8, đo trên câu trả lời dài thật (4296 ký tự về trong 4548ms) thì
// chữ hiện xong MUỘN HƠN lúc dữ liệu về xong khoảng 4,6 giây — chữ đã nằm sẵn
// trong máy mà vẫn cố tình giữ lại. 24 ký tự/khung (~1440/giây ở 60fps) nằm
// trên hẳn tốc độ model trả về, nên phần hiện bám sát luồng thay vì tụt lại,
// mà vẫn là nhỏ giọt theo khung hình chứ không phải đổ ra một cục.
const MAX_CHARS_PER_FRAME = 24;

export function useSmoothText(
  fullText: string,
  isStreaming: boolean
): { text: string; isAnimating: boolean } {
  // Tin nhắn cũ tải từ DB đã có sẵn đủ chữ ngay lúc mount -> hiện luôn, không
  // animate. Tin nhắn đang stream lúc mount còn rỗng -> tự nhiên bắt đầu từ 0.
  const [revealedLength, setRevealedLength] = useState(fullText.length);

  // Giữ văn bản mới nhất trong ref để vòng lặp animation đọc được giá trị hiện
  // tại mà không phải khởi động lại mỗi khi có token mới về.
  const fullTextRef = useRef(fullText);
  fullTextRef.current = fullText;

  // Đánh dấu tin nhắn này có stream, để phân biệt với tin nhắn cũ tải từ DB.
  const everStreamedRef = useRef(false);
  if (isStreaming) everStreamedRef.current = true;

  // Còn nợ chữ chưa hiện thì vẫn phải chạy tiếp, kể cả luồng đã đóng.
  const isCatchingUp = everStreamedRef.current && revealedLength < fullText.length;
  const isAnimating = isStreaming || isCatchingUp;

  useEffect(() => {
    if (!isAnimating) return;

    let frameId = requestAnimationFrame(function step() {
      setRevealedLength((current) => {
        const target = fullTextRef.current.length;
        // Nội dung bị thay ngắn hơn (regenerate/edit) thì bám theo ngay.
        if (current >= target) return Math.min(current, target);

        const remaining = target - current;
        const advance = Math.min(
          MAX_CHARS_PER_FRAME,
          Math.max(MIN_CHARS_PER_FRAME, Math.ceil(remaining / CATCH_UP_FRAMES))
        );
        return Math.min(target, current + advance);
      });

      frameId = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frameId);
  }, [isAnimating]);

  // Tin nhắn chưa từng stream (tải từ lịch sử): hiện nguyên văn, không cắt.
  if (!everStreamedRef.current) {
    return { text: fullText, isAnimating: false };
  }

  return { text: fullText.slice(0, revealedLength), isAnimating };
}
