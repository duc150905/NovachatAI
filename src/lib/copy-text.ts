/**
 * Chép chữ vào clipboard, kèm đường lui cho những nơi `navigator.clipboard`
 * không tồn tại.
 *
 * `navigator.clipboard` chỉ có trong **secure context**: `https://` hoặc
 * `http://localhost`. Mở app bằng địa chỉ LAN từ điện thoại
 * (`http://192.168.1.8:3000`) thì KHÔNG phải secure context, nên cả object đó
 * là `undefined` — mọi nút chép im lặng không làm gì, không báo lỗi. Đó chính
 * là thứ chủ dự án gặp khi test trên điện thoại thật.
 *
 * Trên bản deploy (HTTPS) nhánh dự phòng không bao giờ chạy tới. Nó tồn tại để
 * việc kiểm thử qua LAN phản ánh đúng sản phẩm — chứ không phải để người ta
 * tưởng tính năng hỏng trong khi chỉ là giao thức khác.
 *
 * `document.execCommand("copy")` đã bị đánh dấu lỗi thời, nhưng nó là thứ DUY
 * NHẤT chạy được ở context không an toàn và mọi trình duyệt hiện hành vẫn hỗ
 * trợ. Đừng "dọn dẹp" nó đi trước khi có API thay thế hoạt động ở đó.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Rơi xuống nhánh dưới: người dùng từ chối quyền, hoặc trình duyệt chặn
      // vì lời gọi nằm ngoài thao tác trực tiếp của người dùng.
    }
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    // Phải nằm trong layout và không readOnly thì execCommand mới chép được,
    // nhưng không được để nó nhảy màn hình: `fixed` + opacity 0 giữ nó vô hình
    // mà vẫn "có mặt". Dùng `display: none` là hỏng — trình duyệt bỏ qua hẳn
    // phần tử không render.
    textarea.setAttribute("aria-hidden", "true");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "0";
    textarea.style.width = "1px";
    textarea.style.height = "1px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
