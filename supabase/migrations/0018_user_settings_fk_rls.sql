-- Khoá ngoại xuyên schema + RLS cho `user_settings`.
--
-- Viết TAY vì drizzle-kit không sinh được cả hai thứ này: khoá ngoại trỏ sang
-- schema `auth` do Supabase quản lý (cùng lý do với 0016), còn policy RLS thì
-- drizzle-kit không bao giờ sinh.
--
-- Khoá ngoại KHÔNG phải tuỳ chọn ở đây. Bài học đã trả giá một lần rồi: trước
-- 0016, `chats.user_id` không có khoá này, và xoá tài khoản bằng dashboard
-- Supabase — thứ không bao giờ chạy code của app — để lại 74 đoạn chat mồ côi
-- cùng 25MB không ai với tới được. Bảng này sẽ mắc đúng lỗi đó nếu thiếu dòng
-- dưới đây.
ALTER TABLE "user_settings"
  ADD CONSTRAINT "user_settings_user_id_auth_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;--> statement-breakpoint

-- RLS theo đúng khuôn của 0006 và 0010.
--
-- App đọc/ghi bảng này bằng Drizzle qua DATABASE_URL (role `postgres`,
-- BYPASSRLS) nên không đi qua policy nào ở đây. Policy tồn tại để chặn đường
-- KIA: PostgREST phơi mọi bảng qua NEXT_PUBLIC_SUPABASE_ANON_KEY — khoá nằm
-- sẵn trong bundle client, mở DevTools là lấy được. Không có RLS thì ai cũng
-- đọc được lời dặn riêng của mọi người, mà đó là thứ người ta viết vào tưởng
-- chỉ mình đọc ("tôi bị dị ứng...", "công ty tôi đang làm về...").
ALTER TABLE "user_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "user_settings_select_own" ON "user_settings"
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "user_settings_insert_own" ON "user_settings"
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint

-- UPDATE cần CẢ USING lẫn WITH CHECK: USING quyết định được sửa hàng nào,
-- WITH CHECK quyết định hàng sau khi sửa trông ra sao. Thiếu WITH CHECK thì
-- một người sửa được hàng của mình để đổi `user_id` sang người khác.
CREATE POLICY "user_settings_update_own" ON "user_settings"
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- CỐ TÌNH KHÔNG có policy DELETE: xoá cài đặt không phải một thao tác của người
-- dùng. Bỏ trống lời dặn riêng là một lần UPDATE về NULL, còn xoá tài khoản thì
-- khoá ngoại phía trên đã lo.
