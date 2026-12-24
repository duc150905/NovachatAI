"use client";

import { useEffect, useState } from "react";

/** GPU đang thức thì server trả lời phần đầu luồng trong ~1–2 giây. */
export const GPU_LABEL_DELAY_MS = 4_000;

/**
 * Dòng chữ cạnh ba dấu chấm khi lượt chat đang chờ GPU tự host khởi động.
 *
 * Chỗ gọi chỉ dựng component này khi bậc là tự host VÀ `status` còn là
 * "submitted", tức server chưa gửi về byte nào. Route giữ response lại đúng
 * trong lúc chờ GPU (`wakeSelfHosted`), nên đây là một trạng thái biết được chứ
 * không phải đoán "chậm nghĩa là đang khởi động" — model nghĩ lâu thì `status`
 * đã sang "streaming". Độ trễ chỉ để nhãn không chớp lên ở những lượt bình
 * thường.
 *
 * `withFile`: response cũng bị giữ trong lúc cắt tệp và tìm đoạn, kể cả khi GPU
 * đang thức. Từ đây không phân biệt được hai việc, nên câu chữ nói cả hai.
 *
 * Gỡ component là bộ đếm tự về đầu, nên không cần reset state bằng tay.
 */
export default function GpuStartingLabel({ withFile }: { withFile: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), GPU_LABEL_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return (
    <span role="status" className="ml-1.5 text-[13px]" style={{ color: "var(--nc-sidebar-muted)" }}>
      {withFile
        ? "Đang gọi GPU và đọc tệp, tệp dài có thể mất hơn một phút"
        : "GPU đang khởi động, thường mất khoảng 30 giây"}
    </span>
  );
}
