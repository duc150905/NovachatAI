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
// ĐIỀU QUAN TRỌNG NHẤT khi chỉnh con số này: độ mượt đến từ việc trần nằm THẤP
// HƠN tốc độ dữ liệu về. Gemini trả ~90 ký tự mỗi ~100ms (~900 ký tự/giây).
// Đặt trần cao hơn mức đó thì bộ điều tiết không còn điều tiết gì nữa — nó rút
// cạn ngay mọi thứ vừa về, và cái người dùng nhìn thấy chính là nhịp giao dữ
// liệu thô của model: từng cụm ~90 ký tự dội ra mỗi 100ms, giật cục.
//
// Đo trên câu trả lời dài thật (4296 ký tự về trong 4548ms):
//   trần  8 →  480 ký tự/giây, hiện xong muộn hơn dữ liệu ~4,4 giây — mượt
//              nhưng lê thê, chữ đã nằm sẵn trong máy mà vẫn giữ lại quá lâu.
//   trần 24 → 1440 ký tự/giây, vượt tốc độ model nên mất hẳn tác dụng điều
//              tiết — người dùng phản hồi là "nhanh vãi", cục mịch.
//   trần 12 →  720 ký tự/giây, nằm dưới ~900 nên vẫn san phẳng được các cụm,
//              mà chỉ trễ hơn dữ liệu khoảng 1,4 giây.
const MAX_CHARS_PER_FRAME = 12;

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
