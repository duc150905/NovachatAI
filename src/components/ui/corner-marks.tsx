import { Plus } from "lucide-react";

/**
 * Dấu + ở bốn góc một khung — chi tiết "bản vẽ kỹ thuật" của bộ nhận diện
 * trắng đen. Khung cha phải có `position: relative`.
 *
 * Dùng chung cho trang giới thiệu và các màn hình đăng nhập để hai nơi giống
 * nhau đúng từng điểm ảnh, thay vì mỗi nơi tự canh một bộ toạ độ.
 */
export default function CornerMarks({ className = "text-neutral-500" }: { className?: string }) {
  const base = `pointer-events-none absolute h-3 w-3 ${className}`;
  return (
    <>
      <Plus className={`${base} -left-1.5 -top-1.5`} strokeWidth={1.5} aria-hidden="true" />
      <Plus className={`${base} -right-1.5 -top-1.5`} strokeWidth={1.5} aria-hidden="true" />
      <Plus className={`${base} -bottom-1.5 -left-1.5`} strokeWidth={1.5} aria-hidden="true" />
      <Plus className={`${base} -bottom-1.5 -right-1.5`} strokeWidth={1.5} aria-hidden="true" />
    </>
  );
}
