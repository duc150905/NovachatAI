/**
 * IP của người dùng, đọc từ `x-forwarded-for`.
 *
 * Chỉ tin được khi app đứng sau Nginx của project: Nginx GHI ĐÈ header này bằng
 * địa chỉ thật của kết nối (`deploy/nginx/shared/app.conf`), nên người gửi không
 * tự điền được. Container web không mở cổng nào ra ngoài, nên cũng không ai đi
 * vòng qua Nginx.
 *
 * Header có thể là một chuỗi nhiều IP (client, rồi từng proxy). Phần tử ĐẦU là
 * client; lấy phần tử cuối là đo chính hạ tầng của mình.
 *
 * Không có header (chạy dev, gọi thẳng cổng 3000) thì trả null.
 */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}
