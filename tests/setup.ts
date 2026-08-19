/**
 * Chạy TRƯỚC mọi file test.
 *
 * Việc quan trọng nhất ở đây không phải là cấu hình mà là CHẶN: test chạm DB có
 * TRUNCATE bảng giữa các lần chạy, còn `DATABASE_URL` trong `.env.local` trỏ vào
 * Supabase — nơi chứa dữ liệu thật và không có bản sao lưu. Trỏ nhầm một lần là
 * mất sạch.
 *
 * Nên ở đây làm hai lớp:
 *   1. GHI ĐÈ `DATABASE_URL` bằng URL của container, đè lên bất cứ giá trị nào
 *      môi trường đang có. Đây là cơ chế.
 *   2. Rồi KIỂM LẠI chính giá trị vừa đặt, ném lỗi nếu nó trông giống Supabase.
 *      Lớp này bắt trường hợp sau này ai đó sửa lớp 1.
 *
 * Hai lớp vì lớp 1 có thể bị sửa hỏng mà không ai nhận ra; lớp 2 thì sẽ hét lên.
 * Đừng gộp lại thành một.
 *
 * File này KHÔNG import gì từ `src/`: `src/db/index.ts` tạo connection ngay lúc
 * import, nên phải đặt xong biến môi trường trước khi bất kỳ module nào của app
 * được nạp.
 */

export const TEST_DATABASE_URL =
  "postgresql://novachat:novachat@localhost:5433/novachat_test";

process.env.DATABASE_URL = TEST_DATABASE_URL;

const url = process.env.DATABASE_URL;
const looksLikeProduction =
  /supabase\.(co|com|in)/i.test(url) ||
  /pooler\./i.test(url) ||
  !/localhost|127\.0\.0\.1/.test(url);

if (looksLikeProduction) {
  throw new Error(
    [
      "",
      "DỪNG LẠI: test chạm database đang trỏ vào một database KHÔNG phải localhost.",
      `  DATABASE_URL = ${url.replace(/:[^:@]*@/, ":****@")}`,
      "",
      "Test có TRUNCATE bảng. Chạy tiếp là xoá dữ liệu thật.",
      "Sửa tests/setup.ts để nó trỏ về container test rồi chạy lại.",
      "",
    ].join("\n")
  );
}

// Supabase Auth không được gọi trong test: nó là dịch vụ ngoài, cần mạng và một
// phiên đăng nhập thật. Các biến này chỉ để `@supabase/ssr` không ném lỗi thiếu
// cấu hình khi module được nạp — client thật luôn bị mock ở từng file test.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://localhost:54321";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= "test-anon-key";
