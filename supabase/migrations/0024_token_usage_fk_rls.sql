-- Khoá ngoại xuyên schema + RLS cho `token_usage`. Viết TAY vì drizzle-kit không
-- sinh được cả hai (xem 0016 và 0020).
--
-- SET NULL chứ không CASCADE như `chats`: xoá tài khoản thì phải mất dấu người
-- đó, nhưng xoá luôn các hàng này sẽ làm tổng token của app tụt xuống trong khi
-- tiền thuê GPU đã trả rồi.
ALTER TABLE "token_usage"
  ADD CONSTRAINT "token_usage_user_id_auth_users_id_fk"
  FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;--> statement-breakpoint

-- Bảng của HỆ THỐNG: bật RLS và KHÔNG khai policy nào, nên không ai đọc hay ghi
-- được qua anon key nằm sẵn trong bundle client. App ghi bằng Drizzle qua
-- DATABASE_URL (BYPASSRLS); trang xem tự chặn bằng `isOwner`.
ALTER TABLE "token_usage" ENABLE ROW LEVEL SECURITY;
