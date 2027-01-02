-- ═══════════════════════════════════════════════════════════════════════════
-- Bucket và policy cho tệp đính kèm. CHẠY TAY MỘT LẦN.
-- ═══════════════════════════════════════════════════════════════════════════
--
-- VÌ SAO TỆP NÀY KHÔNG NẰM TRONG supabase/migrations/
--
-- `ensureTestSchema` (tests/helpers/db.ts) chạy đúng các file trong thư mục
-- migration lên một Postgres THUẦN trong Docker. Postgres thuần không có schema
-- `storage` — nên một migration chạm `storage.buckets` hay `storage.objects` sẽ
-- làm hỏng toàn bộ suite, hoặc bắt helper phải dựng thêm một bộ `storage` giả.
--
-- Bộ giả đó không chứng minh được gì thật: một policy chạy đúng trên bảng giả
-- không nói lên điều gì về Storage thật. Nó chỉ tốn công giữ cho khớp. Nên chỉ
-- schema `public` mới đi qua drizzle; phần này chạy tay và sống ở đây.
--
-- CÁCH CHẠY: dán toàn bộ vào SQL Editor của Supabase, hoặc chạy qua
-- DATABASE_URL. Đã kiểm: role `postgres` đủ quyền cho mọi lệnh bên dưới, dù
-- hai bảng storage thuộc sở hữu của `supabase_storage_admin`.
--
-- CHẠY LẠI ĐƯỢC nhiều lần, không gây hại (idempotent).

begin;

-- ── Bucket ─────────────────────────────────────────────────────────────────
--
-- PRIVATE. Không có URL công khai; mọi lượt xem đều đi qua signed URL ngắn hạn
-- do server sinh ra.
--
-- `file_size_limit` và `allowed_mime_types` cố ý LẶP LẠI đúng hai hằng số trong
-- src/lib/attachments.ts (MAX_FILE_BYTES và ACCEPTED_FILE_TYPES). Lặp lại là có
-- chủ đích: client kiểm lúc chọn tệp, server kiểm lúc nhận, và đây là lớp thứ
-- ba nằm ở chỗ mà code ứng dụng không đi vòng qua được. Sửa một bên thì phải
-- sửa cả bên kia.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  5242880, -- 5 MB = MAX_FILE_BYTES
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv'
  ]
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── Hàm kiểm quyền xem của trang chia sẻ công khai ─────────────────────────
--
-- Đặt trong schema `private`, KHÔNG phải `public`: PostgREST chỉ phơi ra schema
-- được cấu hình (mặc định là `public`), nên để ở đây thì không ai gọi được nó
-- như một RPC. Nằm trong `public` thì bất kỳ ai cầm anon key cũng dò được đoạn
-- chat nào đang được chia sẻ.
create schema if not exists private;
grant usage on schema private to anon, authenticated;

-- `security definer` là bắt buộc: `shared_chats` đã bật RLS và policy của nó
-- chỉ cho chủ sở hữu đọc. Người xem trang /share thì không đăng nhập, nên nếu
-- không có `security definer` thì hàm này luôn trả false.
--
-- `set search_path` đi kèm, không phải trang trí: thiếu nó, một schema do kẻ
-- tấn công đặt trước trong search_path có thể chiếm quyền của hàm đang chạy
-- dưới quyền chủ sở hữu.
create or replace function private.attachment_is_shared(
  chat_id_text text,
  object_created_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  parsed uuid;
begin
  -- Đường dẫn tới từ tên object trong bucket, không phải từ code mình. Một tên
  -- không đúng dạng uuid sẽ làm phép ép kiểu ném lỗi, mà lỗi trong một policy
  -- thì làm hỏng cả truy vấn — nên nuốt nó và trả false.
  if chat_id_text is null or object_created_at is null then
    return false;
  end if;

  begin
    parsed := chat_id_text::uuid;
  exception when others then
    return false;
  end;

  -- ĐIỀU KIỆN THỜI GIAN LÀ PHẦN QUAN TRỌNG NHẤT CỦA CẢ HÀM NÀY.
  --
  -- `shared_chats` là ảnh chụp ĐÔNG CỨNG tại thời điểm bấm chia sẻ. Nếu chỉ
  -- kiểm `chat_id`, thì một tấm ảnh người dùng thêm vào SAU khi đã gửi link đi
  -- cũng lập tức xem được qua chính cái link cũ — dù nó không hề nằm trong bản
  -- chụp mà người kia được hứa. Đó là rò rỉ dữ liệu, im lặng, và không ai biết.
  --
  -- So với `created_at` của từng lần chia sẻ khép lại đúng chỗ đó: chia sẻ lúc
  -- T1 chỉ mở được những tệp có trước T1. Chia sẻ lại lúc T3 thì bản chụp mới
  -- hợp lệ bao gồm cả tệp thêm vào lúc T2 — nên dùng `exists`, không phải chỉ
  -- xét lần chia sẻ mới nhất.
  return exists (
    select 1
    from public.shared_chats
    where shared_chats.chat_id = parsed
      and shared_chats.created_at >= object_created_at
  );
end;
$$;

grant execute on function private.attachment_is_shared(text, timestamptz)
  to anon, authenticated;

-- ── Policy cho CHỦ SỞ HỮU ──────────────────────────────────────────────────
--
-- Đường dẫn là `<userId>/<chatId>/<uuid>.<ext>`, nên `(storage.foldername(name))[1]`
-- chính là userId. So NGUYÊN MỘT ĐOẠN chứ không so tiền tố chuỗi — cùng lý do
-- đã ghi trong src/lib/storage-paths.ts: `name like uid || '%'` sẽ nhận cả một
-- thư mục khác chỉ tình cờ bắt đầu bằng cùng chuỗi ký tự.
--
-- `private.second_factor_ok()` (migration 0028): người bật xác thực 2 lớp mà mới nhập
-- mật khẩu thì chưa được đụng tới tệp. Hàm đó phải có TRƯỚC khi chạy tệp này.
drop policy if exists "attachments_owner_select" on storage.objects;
create policy "attachments_owner_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.second_factor_ok())
  );

-- ── Mức tải lên: 50 MB trong 24 giờ gần nhất, mỗi tài khoản ────────────────
--
-- Phải nằm ở đây: trình duyệt nạp tệp THẲNG lên Storage, không qua server của app.
--
-- Storage hỏi policy này HAI lần cho mỗi tệp (đọc mã nguồn supabase/storage
-- v1.112.1, đúng bản project này chạy, ngày 02/01/2027):
--   1. Trước khi nhận tệp: `metadata` chưa có `size`. Hết chỗ thì từ chối luôn,
--      khỏi nạp.
--   2. Lúc ghi hàng thật: `metadata.size` là số byte đã nhận, không phải số người
--      gửi khai. Lần này mới quyết định được tệp có vừa chỗ còn lại hay không.
-- Nhiều tệp song song chỉ lọt thêm nếu xong đúng cùng vài mili giây, trước khi hàng
-- của tệp kia được ghi.
--
-- `security invoker` (mặc định): người dùng vốn đọc được các hàng của chính mình
-- qua policy SELECT ở trên, nên không cần mượn quyền của ai.
create or replace function private.attachment_upload_allowed(new_size bigint)
returns boolean
language sql
stable
set search_path = ''
as $$
  -- Chưa biết dung lượng thì coi là 1 byte: còn chỗ cho 1 byte thì cứ nạp thử.
  select coalesce(sum((metadata->>'size')::bigint), 0) + coalesce(new_size, 1) <= 52428800 -- 50 MB
  from storage.objects
  where bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and created_at > now() - interval '24 hours';
$$;

grant execute on function private.attachment_upload_allowed(bigint) to authenticated;

drop policy if exists "attachments_owner_insert" on storage.objects;
create policy "attachments_owner_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.second_factor_ok())
    and private.attachment_upload_allowed((metadata->>'size')::bigint)
  );

-- Bản cũ không tính tệp đang tới. Gỡ SAU policy ở trên, vì policy cũ còn dùng nó.
drop function if exists private.attachment_upload_allowed();

-- CỐ Ý KHÔNG có policy UPDATE, và dòng dưới gỡ bản cũ. App luôn tạo tệp mới với
-- tên ngẫu nhiên, không bao giờ ghi đè. Cho ghi đè là mở lối né mức 50 MB: gieo
-- nhiều tệp tí hon, chờ 24 giờ, rồi ghi đè mỗi tệp thành 5 MB.
drop policy if exists "attachments_owner_update" on storage.objects;

drop policy if exists "attachments_owner_delete" on storage.objects;
create policy "attachments_owner_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select private.second_factor_ok())
  );

-- ── Policy cho TRANG CHIA SẺ CÔNG KHAI ─────────────────────────────────────
--
-- Đây là lý do `chatId` phải nằm trong đường dẫn ngay từ đầu. Không có nó thì
-- không có cách nào cho người xem ẩn danh thấy đúng ảnh của một đoạn chat đã
-- chia sẻ mà không mở toang cả bucket.
--
-- CHỈ có SELECT. Người xem link không bao giờ được ghi, sửa hay xoá gì.
drop policy if exists "attachments_shared_select" on storage.objects;
create policy "attachments_shared_select" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'attachments'
    and private.attachment_is_shared((storage.foldername(name))[2], created_at)
  );

commit;
