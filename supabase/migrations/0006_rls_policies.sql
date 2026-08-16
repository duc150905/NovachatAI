-- Policy quyền sở hữu cho role `authenticated`.
--
-- VÌ SAO CẦN, dù migration 0005 (bật RLS, không policy) đã chặn sạch rồi:
--
-- 1. Quy tắc sở hữu hiện CHỈ tồn tại trong TypeScript. `chats.user_id` không có
--    khoá ngoại tới `auth.users` (schema riêng do Supabase quản), nên như
--    AGENTS.md ghi rõ, quyền sở hữu phải được kiểm trong mã ứng dụng bằng
--    eq(chats.userId, user.id) ở MỌI route và action chạm tới chat. Quên một
--    chỗ là không còn gì đỡ. Policy đưa đúng quy tắc đó xuống tầng database,
--    thành lớp thứ hai không phụ thuộc việc lập trình viên có nhớ hay không.
--
-- 2. Chế độ hỏng của "không policy" dẫn tới quyết định tệ. Sau này nếu có ai
--    viết truy vấn Supabase phía trình duyệt, nó sẽ IM LẶNG trả về rỗng chứ
--    không báo lỗi — và cách sửa hiển nhiên nhất khi bí là tắt RLS đi. Có sẵn
--    policy đúng thì truy vấn ấy chạy an toàn ngay, không ai bị dụ vào đường đó.
--
-- Role `anon` CỐ TÌNH không có policy nào: khách chưa đăng nhập không có gì để
-- xem ở đây, nên vẫn bị chặn sạch. Chỉ `authenticated` mới được cấp, và chỉ
-- đúng phần dữ liệu của chính họ — tức không rộng hơn những gì app vốn đã cho
-- họ thấy.
--
-- Không đụng tới đường đi của app: Drizzle kết nối bằng DATABASE_URL với role
-- `postgres` (có BYPASSRLS), nên mọi truy vấn phía server không bị ảnh hưởng.

-- ── chats ────────────────────────────────────────────────────────────────────
CREATE POLICY "chats_select_own" ON "chats"
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "chats_insert_own" ON "chats"
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "chats_update_own" ON "chats"
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));--> statement-breakpoint

CREATE POLICY "chats_delete_own" ON "chats"
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));--> statement-breakpoint

-- ── messages ─────────────────────────────────────────────────────────────────
-- Không có cột user_id, nên quyền được suy qua đoạn chat cha — đúng cách app
-- đang kiểm. `WITH CHECK` dùng cùng điều kiện để không ai chèn/chuyển tin nhắn
-- sang một đoạn chat không thuộc về mình.
CREATE POLICY "messages_select_own" ON "messages"
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "chats"
    WHERE "chats"."id" = "messages"."chat_id"
      AND "chats"."user_id" = (SELECT auth.uid())
  ));--> statement-breakpoint

CREATE POLICY "messages_insert_own" ON "messages"
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM "chats"
    WHERE "chats"."id" = "messages"."chat_id"
      AND "chats"."user_id" = (SELECT auth.uid())
  ));--> statement-breakpoint

CREATE POLICY "messages_update_own" ON "messages"
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "chats"
    WHERE "chats"."id" = "messages"."chat_id"
      AND "chats"."user_id" = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM "chats"
    WHERE "chats"."id" = "messages"."chat_id"
      AND "chats"."user_id" = (SELECT auth.uid())
  ));--> statement-breakpoint

CREATE POLICY "messages_delete_own" ON "messages"
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM "chats"
    WHERE "chats"."id" = "messages"."chat_id"
      AND "chats"."user_id" = (SELECT auth.uid())
  ));
