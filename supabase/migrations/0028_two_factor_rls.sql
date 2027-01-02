-- Xác thực 2 lớp: người đã bật mà phiên mới qua một lớp thì không đọc ghi được gì.
--
-- App tự chặn ở `src/lib/two-factor.ts`, nhưng ai có mật khẩu và khoá anon (khoá này
-- công khai) cũng gọi thẳng được API của Supabase, không qua app. Ở đó chỉ có RLS.
--
-- Nằm trong schema `private` để không gọi được như một RPC. Storage cũng dùng hàm này,
-- xem `docs/supabase-storage-setup.sql`.
CREATE SCHEMA IF NOT EXISTS private;--> statement-breakpoint
GRANT USAGE ON SCHEMA private TO authenticated;--> statement-breakpoint

-- `SECURITY DEFINER` vì người dùng không đọc được bảng `auth.mfa_factors`.
CREATE OR REPLACE FUNCTION private.second_factor_ok()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(auth.jwt()->>'aal', '') = 'aal2'
    OR NOT EXISTS (
      SELECT 1 FROM auth.mfa_factors
      WHERE user_id = auth.uid() AND status = 'verified'
    );
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION private.second_factor_ok() TO authenticated;--> statement-breakpoint

-- RESTRICTIVE: phải thoả THÊM điều kiện này, bên cạnh các policy "của chính mình" đã có.
CREATE POLICY "chats_second_factor" ON "chats"
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.second_factor_ok()));--> statement-breakpoint
CREATE POLICY "messages_second_factor" ON "messages"
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.second_factor_ok()));--> statement-breakpoint
CREATE POLICY "shared_chats_second_factor" ON "shared_chats"
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.second_factor_ok()));--> statement-breakpoint
CREATE POLICY "user_settings_second_factor" ON "user_settings"
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.second_factor_ok()));
