/**
 * Ai là chủ của bản triển khai này.
 *
 * Một nguồn duy nhất vì hai chỗ dùng tới và chúng phải hiểu giống nhau: phần
 * miễn trừ trần lượt gọi model (@/lib/rate-limit) và trang đọc phản hồi. Khai
 * hai bản thì sớm muộn một bên đọc biến môi trường khác tên, và triệu chứng sẽ
 * là "quyền chạy ở chỗ này mà không chạy ở chỗ kia".
 *
 * Bỏ trống biến môi trường = KHÔNG ai là chủ. Cố ý chọn chiều đó: quên đặt biến
 * thì mất một đặc quyền, còn nếu chọn chiều ngược lại thì quên đặt biến là mở
 * quyền cho người lạ.
 */
export function isOwner(userId: string | null | undefined): boolean {
  return !!userId && userId === ownerId();
}

/** `null` khi bản triển khai này không có chủ. */
export function ownerId(): string | null {
  return process.env.RATE_LIMIT_OWNER_USER_ID?.trim() || null;
}
