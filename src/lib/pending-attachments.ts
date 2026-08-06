/**
 * Chỗ giữ tạm tệp đính kèm khi chuyển từ trang /chat sang phòng chat mới.
 *
 * Vì sao cần: trang /chat tạo phòng chat rồi điều hướng sang /chat/{id}, và chỉ
 * mang đoạn text theo được qua tham số `?prompt=`. Đối tượng `File` không thể
 * nhét vào URL, cũng không thể lưu vào sessionStorage (không tuần tự hoá được).
 *
 * Điều hướng phía client của Next.js không tải lại trang, nên biến ở phạm vi
 * module vẫn còn nguyên xuyên qua lần chuyển trang đó — vừa đủ để bàn giao.
 *
 * `take` xoá luôn sau khi đọc, để tệp không bị đính kèm nhầm lần thứ hai nếu
 * người dùng tải lại trang hay quay lui.
 */

let pendingFiles: File[] = [];

export function setPendingAttachments(files: File[]) {
  pendingFiles = files;
}

export function takePendingAttachments(): File[] {
  const files = pendingFiles;
  pendingFiles = [];
  return files;
}
