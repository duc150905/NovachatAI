"use client";

import { useId } from "react";

/**
 * Dấu hiệu nhận diện của NovaChat: tia sét tím trên ô đen bo tròn.
 *
 * Thay cho ô gradient tím kèm icon `Sparkles` của lucide. `Sparkles` là icon mà
 * gần như mọi ứng dụng AI đều dùng, nên nó không nhận diện được gì cả.
 *
 * TIA SÉT DỰNG TỪ HAI TAM GIÁC LỆCH NHAU, không phải một hình liền. Hai mảnh
 * chồng nhau ở khoảng giữa (y 10.8–13.2) tạo ra chỗ thắt eo, và mỗi mảnh mang
 * một dải màu riêng — mảnh trên đậm hơn, mảnh dưới sáng hơn. Đó là thứ làm nó
 * không phải một tia sét clipart.
 *
 * CHỖ THẮT EO BIẾN MẤT DƯỚI ~20px. Hai mảnh dính lại thành một khối đặc, và
 * chênh lệch hai dải màu không còn đọc được. Vì vậy favicon KHÔNG dùng component
 * này mà dùng `src/app/icon.svg` — bản một tông, nét dày hơn, vẽ riêng cho cỡ
 * nhỏ. Đừng "thống nhất" hai file đó lại làm một.
 *
 * `useId` cho id gradient: một trang có thể có nhiều logo cùng lúc (thanh bên +
 * màn hình chào), mà id trùng nhau trong cùng tài liệu thì trình duyệt lấy cái
 * đầu tiên — bản đó biến mất khi component của nó unmount là các bản còn lại mất
 * màu theo. Cũng vì `useId` mà file này phải là client component; nó được dùng
 * trong cả server component (trang chủ, trang đăng nhập) nên không thể thiếu.
 */

/** Dải màu mảnh trên — tím sang xanh, cùng hệ với LOGO_GRADIENT trong brand.ts. */
const UPPER_FROM = "#a855f7";
const UPPER_TO = "#3b82f6";

/** Mảnh dưới sáng hơn một bậc, để hai mảnh tách nhau ra chứ không thành một khối. */
const LOWER_FROM = "#c084fc";
const LOWER_TO = "#818cf8";

interface NovaLogoProps {
  /** Cạnh của ô vuông, tính bằng px. */
  size?: number;
  className?: string;
}

export default function NovaLogo({ size = 32, className }: NovaLogoProps) {
  // Hai id riêng cho mỗi bản dựng, xem chú thích ở đầu file.
  const uid = useId();
  const upperId = `nova-upper-${uid}`;
  const lowerId = `nova-lower-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      role="img"
      aria-label="NovaChat"
    >
      <defs>
        {/* x1/y1 ở góc dưới trái, x2/y2 ở góc trên phải: cùng hướng chéo lên với
            LOGO_GRADIENT ("to top right") để logo mới không đi ngược hướng dải
            màu của các nút bấm trong app. */}
        <linearGradient id={upperId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={UPPER_FROM} />
          <stop offset="100%" stopColor={UPPER_TO} />
        </linearGradient>
        <linearGradient id={lowerId} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor={LOWER_FROM} />
          <stop offset="100%" stopColor={LOWER_TO} />
        </linearGradient>
      </defs>

      {/* rx = 6 trên lưới 24 = bo 25%, giữ đúng độ bo của ô logo cũ (rounded-lg
          trên ô 32px) nên thay vào chỗ cũ không thấy hình dạng đổi khác. */}
      <rect width="24" height="24" rx="6" fill="#000" />

      {/* Mảnh trên: đỉnh ở (15,3), đổ xuống trái tới (6,13.2). */}
      <path d="M15 3 L6 13.2 L15 13.2 Z" fill={`url(#${upperId})`} />
      {/* Mảnh dưới: đỉnh ở (9.5,21), vươn lên phải tới (18,10.8). Hai mức y chồng
          nhau 2.4 đơn vị — đó chính là chỗ thắt eo. */}
      <path d="M9.5 21 L18 10.8 L9.5 10.8 Z" fill={`url(#${lowerId})`} />
    </svg>
  );
}
