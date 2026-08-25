-- RLS cho bảng shared_chats, theo đúng khuôn của 0005 + 0006.
--
-- Bảng này KHÔNG được để hở dù nó chứa nội dung "đã công khai": link công khai
-- được bảo vệ bằng việc mã link không đoán ra được. Một bảng không RLS thì
-- PostgREST phơi nguyên bảng qua NEXT_PUBLIC_SUPABASE_ANON_KEY — thứ nằm sẵn
-- trong bundle client, mở DevTools là lấy được — và ai cũng đọc được TOÀN BỘ
-- link của mọi người, biến lớp bảo vệ duy nhất kia thành vô nghĩa.
--
-- Trang /share đọc bằng Drizzle qua DATABASE_URL (role `postgres`, BYPASSRLS)
-- nên không đi qua policy nào ở đây.
--
-- CỐ TÌNH KHÔNG có policy UPDATE: bản chép là ảnh chụp, không ai được sửa nó —
-- kể cả chủ sở hữu. Muốn nội dung khác thì tạo link mới, còn link đã gửi đi cho
-- người khác thì phải giữ nguyên thứ họ được hứa.
ALTER TABLE "shared_chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY "shared_chats_select_own" ON "shared_chats"
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "shared_chats_insert_own" ON "shared_chats"
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "shared_chats_delete_own" ON "shared_chats"
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
