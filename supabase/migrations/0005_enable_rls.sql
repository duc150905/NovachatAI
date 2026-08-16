-- Bật Row Level Security cho hai bảng do Drizzle tạo ra.
--
-- VÌ SAO CẦN, dù database hiện tại đã bật sẵn: trạng thái an toàn đang có là do
-- Supabase đặt, KHÔNG do thư mục migration này quy định. Dựng một database mới
-- từ đúng các migration ở đây (deploy production, môi trường staging, đồng đội
-- clone về) sẽ ra hai bảng KHÔNG có RLS — và lúc đó lỗ hổng là thật: mọi bảng
-- trong schema `public` đều được PostgREST phơi ra, còn
-- NEXT_PUBLIC_SUPABASE_ANON_KEY thì nằm sẵn trong bundle client, mở DevTools là
-- lấy được. Migration này biến sự an toàn tình cờ thành sự an toàn có bảo đảm.
--
-- CỐ TÌNH KHÔNG tạo policy nào. RLS bật mà không policy nghĩa là chặn sạch với
-- mọi client đi qua PostgREST (cả `anon` lẫn `authenticated`) — đúng thứ ta muốn,
-- vì app không hề truy vấn hai bảng này từ trình duyệt: mọi lối vào đều qua
-- server, dùng Drizzle với DATABASE_URL (role `postgres`, có BYPASSRLS), và
-- quyền sở hữu được kiểm ngay trong mã ứng dụng bằng eq(chats.userId, user.id).
-- Thêm policy lúc này chỉ nới rộng bề mặt tấn công mà không đổi lại được gì.
-- Khi nào thật sự gọi Supabase client thẳng từ trình duyệt thì mới thêm, kèm
-- điều kiện auth.uid() tương ứng.
--
-- Không đặt FORCE ROW LEVEL SECURITY: làm vậy sẽ áp RLS lên cả chủ sở hữu bảng
-- và chặn luôn đường ghi của chính app.

ALTER TABLE "chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
