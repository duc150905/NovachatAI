# Sẵn sàng cho production — Design Spec

Ngày: 2026-08-06
Trạng thái: Đã duyệt
Base commit: `5b35569` trên `main`

## Bối cảnh

NovaChat AI đã có đủ tính năng cho một bản demo: đăng nhập, streaming chat với
Gemini, lưu lịch sử, đặt tên chat bằng AI, ghim/đổi tên/xoá chat, sửa tin nhắn,
tạo lại phản hồi, đính kèm tệp, light/dark theme.

Mục tiêu của đợt này là **đưa app lên production cho người thật dùng**. Một đợt
kiểm kê codebase tìm ra năm vấn đề chặn việc đó. Các nhóm khác (tính năng mở
rộng, nợ kỹ thuật, test/CI) là các sub-project riêng, không nằm trong spec này.

## Ràng buộc

- Deploy trên Vercel. **Không thêm dịch vụ ngoài** ngoài Supabase — không Redis,
  không Upstash. Rate limit vì vậy phải chạy trên Postgres.
- Database hiện chỉ chứa dữ liệu test. Migration được phép làm gọn, **không cần
  script backfill**.
- Không thêm test framework trong đợt này. Mỗi task có bước xác minh thủ công cụ
  thể thay thế. Đây là quyết định có chủ ý, không phải bỏ sót — xem "Ngoài phạm vi".

## Phạm vi

Bốn phần, làm theo đúng thứ tự này. Phần 3 phụ thuộc phần 2 (cột `attachments`
đổi dạng), phần 4 phụ thuộc phần 2 (viết trên nền persistence đã sạch).

---

## 1. Bật RLS và whitelist model

### 1.1 RLS — lỗ hổng đang mở

Hai bảng `chats` và `messages` được tạo bằng migration Drizzle, nên **RLS đang
tắt**. Trong Supabase, mọi bảng ở schema `public` đều được PostgREST phơi ra, và
`NEXT_PUBLIC_SUPABASE_ANON_KEY` nằm sẵn trong bundle client. Hệ quả: bất kỳ ai
lấy được key đó từ DevTools đều đọc và ghi được toàn bộ bảng chat của mọi người,
không cần đi qua app.

**Thiết kế:** một migration bật RLS trên cả hai bảng, kèm policy cho role
`authenticated`:

- `chats` — `user_id = auth.uid()` cho `SELECT`/`UPDATE`/`DELETE`, và
  `WITH CHECK (user_id = auth.uid())` cho `INSERT`.
- `messages` — kiểm qua chat cha:
  `EXISTS (SELECT 1 FROM chats WHERE chats.id = messages.chat_id AND chats.user_id = auth.uid())`.
- Role `anon` **không có policy nào**, nên anon key không đọc được gì.

App không bị ảnh hưởng: Drizzle kết nối qua `DATABASE_URL` bằng role `postgres`,
role này có `BYPASSRLS`. Policy vẫn được viết đúng theo `auth.uid()` để phòng
khi sau này gọi Supabase client trực tiếp từ browser.

**Xác minh:** gọi thẳng PostgREST bằng anon key (`curl` tới
`/rest/v1/chats?select=*` kèm header `apikey`). Trước khi sửa: trả về dữ liệu.
Sau khi sửa: mảng rỗng. Đồng thời app vẫn phải chạy bình thường.

### 1.2 Whitelist model

`api/chat/route.ts:23` đọc thẳng `process.env.GEMINI_MODEL` không kiểm tra gì.
Gõ sai tên model trong `.env` thì app chết ở runtime, và lỗi hiện ra dưới dạng
một câu báo lỗi chung chung ở client.

**Thiết kế:** file mới `src/lib/models.ts` giữ danh sách id hợp lệ, một id mặc
định, và `resolveModel(id?: string): string` trả về id hợp lệ hoặc mặc định.
`route.ts` gọi qua hàm này. Env sai → `console.warn` một lần lúc khởi động rồi
chạy bằng model mặc định.

Danh sách id cụ thể phải **lấy từ Google AI Studio của chủ dự án và gọi thử từng
cái**, không lấy từ trí nhớ.

Cụ thể là **không được** lấy từ union type `GoogleGenerativeAIModelId` của
`@ai-sdk/google`: type đó kết thúc bằng `(string & {})` nên nhận mọi chuỗi, và
nó thiếu cả những model đang chạy tốt — `gemini-3.5-flash-lite`, model mặc định
hiện tại, không có trong đó nhưng vẫn hoạt động bình thường. Nó là danh sách gợi
ý autocomplete, không phải danh sách model được phép.

Đặt riêng file này (thay vì để hằng số trong `route.ts`) vì phần chọn model ở UI
— một sub-project sau — sẽ cần đúng danh sách đó ở phía client.

---

## 2. Viết lại tầng lưu tin nhắn

### Vấn đề hiện tại

`onFinish` trong `api/chat/route.ts` xoá **toàn bộ** tin nhắn của chat rồi ghi
lại cả mảng client gửi lên. Bốn hệ quả:

1. **Mất dữ liệu.** Tin nhắn chỉ chạm DB khi stream kết thúc. Đóng tab giữa
   chừng là mất cả câu hỏi lẫn câu trả lời dở.
2. **Hai tab ghi đè nhau.** Kiểu last-writer-wins — chính comment trong code đã
   thừa nhận.
3. **Ghi lại tệp đính kèm mỗi lượt.** Chat có vài tệp = ghi lại hàng chục MB cho
   mỗi tin nhắn mới.
4. **Số lượt ghi tăng theo độ dài hội thoại.**

### Thiết kế: ghi tăng dần

- **Tin nhắn người dùng ghi ngay khi request tới**, trước khi gọi model. Lấy tin
  nhắn `role: "user"` cuối cùng trong mảng gửi lên. Dùng `onConflictDoNothing`
  để một request lặp lại không tạo bản ghi trùng.
- **Câu trả lời ghi ở `onFinish`, và cũng ghi ở `onAbort`** với phần chữ đã sinh
  được. Bấm "Dừng" hay đóng tab đều giữ lại phần đã có. (`onAbort` có thật trong
  `streamText` của `ai` v6 — đã xác nhận trong `node_modules/ai/dist/index.d.ts:2837`.)
- **Luồng bình thường không xoá gì.** Vấn đề 2 biến mất theo.

### Thay đổi schema: `messages.id` từ `uuid` sang `text`

Sửa tin nhắn và tạo lại phản hồi cần xoá "mọi tin nhắn sau tin X". Hiện tại id
phía client (AI SDK sinh) và id trong DB (Postgres sinh) là hai thế giới khác
nhau, không đối chiếu được — nên mới phải dùng cách xoá sạch rồi ghi lại.

Cho hai bên dùng chung một id thì việc cắt nhánh trở thành một câu `DELETE`
thẳng thắn. Vì vậy `messages.id` chuyển sang `text`, do client cung cấp.

- Tin nhắn người dùng: dùng luôn `message.id` từ mảng client gửi lên.
- Tin nhắn assistant: id phải được ấn định trước khi stream bắt đầu để hai bên
  khớp nhau. Cơ chế cụ thể (`generateMessageId` trên `toUIMessageStream`, hay
  tương đương) **phải xác minh với `ai` v6 lúc viết plan.**
- Server vẫn phải kiểm tra tin nhắn thuộc đúng chat của user trước khi ghi —
  id do client gửi lên là dữ liệu không đáng tin.

Kèm theo, hack `createdAt: new Date(baseTime + index)` bỏ được: ghi tăng dần thì
thời gian thật đã đúng thứ tự sẵn.

### Cắt nhánh khi sửa / tạo lại

Client gửi kèm `truncateAfterMessageId` — id của tin nhắn cuối cùng cần giữ lại.
Server xoá mọi tin nhắn của chat có `created_at` lớn hơn `created_at` của tin đó,
rồi mới ghi tin mới.

**Phải là tín hiệu tường minh, không được suy ngầm.** Cách suy ngầm ("xoá mọi
tin nhắn trong DB không có trong mảng client gửi lên") thoạt nhìn gọn hơn và
không cần thêm trường nào, nhưng nó tái tạo lại đúng bug đang đi sửa: mở hai tab
cùng một chat, chat tiếp ở tab B, rồi quay lại tab A đã cũ và gửi một tin — tab A
sẽ xoá sạch những gì tab B vừa ghi. Với tín hiệu tường minh, lượt gửi bình thường
không mang trường này và server không xoá gì cả.

### Ngoài phạm vi (nói rõ để khỏi hiểu nhầm)

Thiết kế này giữ lại **câu trả lời dở** khi refresh, nhưng **không nối lại được
stream đang chạy**. Nối lại stream cần một kho lưu stream (Redis), mà ràng buộc
đã chốt là không thêm dịch vụ ngoài.

---

## 3. Tệp đính kèm chuyển sang Supabase Storage

### Vấn đề hiện tại

Tệp được nhúng thẳng vào tin nhắn dưới dạng data URL và lưu trong cột `jsonb`.
Ngoài chuyện phình DB đã nói ở phần 2, còn một lỗi **sẽ lộ ra ngay khi deploy**:
route handler trên Vercel giới hạn body 4.5MB, trong khi một tệp 5MB mã hoá
base64 thành ~6.7MB. Tệp lớn chạy được ở localhost nhưng hỏng trên production.

### Thiết kế

- **Bucket riêng tư** `chat-attachments`.
- **Đường dẫn** `{user_id}/{chat_id}/{uuid}-{filename}`. Tiền tố `user_id` cho
  phép policy trên `storage.objects` kiểm bằng
  `auth.uid()::text = (storage.foldername(name))[1]`.

  Đường dẫn **cố tình không chứa id tin nhắn**: id đó do AI SDK sinh lúc
  `sendMessage`, tức là sau khi upload đã xong. Ràng buộc client phải tự sinh id
  trước sẽ kéo theo cả một mớ phức tạp không đổi lại được gì — một uuid ngẫu
  nhiên cho mỗi tệp là đủ để tránh trùng tên, và việc dọn rác vẫn xoá theo thư
  mục `{user_id}/{chat_id}/` như thường.
- **Upload thẳng từ trình duyệt** lên Storage bằng Supabase client đã có phiên
  đăng nhập — không đi qua Next.js, nên không dính giới hạn body của Vercel.
- **Client gửi signed URL trong `FileUIPart.url`** như bình thường (model cần URL
  đó để tải tệp). Server **suy ngược ra `path`** từ URL để lưu vào DB, sau khi đã
  xác nhận host đúng là host Supabase — không lưu signed URL vào DB vì nó hết hạn.
- **Cột `attachments` đổi dạng** từ `{mediaType, filename, url}` sang
  `{mediaType, filename, path}`. Không lưu URL trong DB nữa — signed URL có hạn
  dùng, lưu lại là lưu một thứ sẽ hết hạn.
- **Đọc:** `getChatMessages` sinh signed URL (TTL 1 giờ) cho từng tệp khi trả
  tin nhắn về client.
- **Gửi cho model:** truyền signed URL, để AI SDK tự tải. `isSafeAttachmentUrl`
  trong `src/lib/attachments.ts` phải sửa theo: thay vì chỉ nhận `data:`, nay
  nhận đúng một host — host lấy từ `NEXT_PUBLIC_SUPABASE_URL`, so khớp chính xác.
  Vẫn là allowlist, vẫn chặn SSRF.
- **Dọn rác:** Storage không cascade theo khoá ngoại. `deleteChatSession` phải
  xoá luôn thư mục `{user_id}/{chat_id}/` sau khi xoá bản ghi chat.
- **Không backfill.** Dữ liệu test bị xoá cùng migration.
- **Giữ nguyên giới hạn 5MB/tệp và 5 tệp/tin nhắn** trong đợt này. Ghi chú cảnh
  báo về dung lượng ở cuối `attachments.ts` không còn đúng nữa và phải viết lại.

---

## 4. Rate limit trên Postgres

### Vấn đề hiện tại

`/api/chat` không giới hạn gì. Một tài khoản có thể gọi Gemini API không giới
hạn — cháy quota và cháy tiền.

### Thiết kế

Cửa sổ cố định theo giờ, đếm trong một bảng riêng.

- **Bảng mới** `rate_limits`: `user_id uuid`, `window_start timestamptz`,
  `count integer`, khoá chính `(user_id, window_start)`.
- **Đếm bằng một câu lệnh nguyên tử:**
  `INSERT ... VALUES (user_id, date_trunc('hour', now()), 1)
   ON CONFLICT (user_id, window_start) DO UPDATE SET count = rate_limits.count + 1
   RETURNING count`.
  Tính `window_start` trong SQL để không phụ thuộc đồng hồ của từng serverless
  instance, và để việc đếm không có khoảng trống chạy đua.
- **Vượt hạn mức → HTTP 429** kèm JSON có số phút còn lại của cửa sổ.
- **Vị trí:** ngay sau bước kiểm đăng nhập, trước khi tra chat và trước khi gọi
  model.
- **Hạn mức** đọc từ env với giá trị mặc định, thêm vào `.env.example`.
- **Dọn bản ghi cũ** không cần cron: mỗi request có xác suất nhỏ chạy kèm
  `DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'`.
- **Phía client:** banner lỗi trong `chat-client.tsx` đang phân biệt lỗi quá tải
  bằng regex trên `error.message`. Thêm nhánh cho 429 với thông điệp riêng —
  "Bạn đã gửi quá nhiều tin nhắn, thử lại sau N phút" — thay vì câu chung chung.
  **Không hiện nút "Thử lại"** ở nhánh này: bấm lại chỉ tốn thêm một request bị
  chặn.

---

## Ngoài phạm vi (có chủ ý)

Những thứ dưới đây là gap có thật đã được ghi nhận, nhưng thuộc sub-project khác:

- **Test và CI.** Project chưa có test framework nào. Dựng nó là một đợt riêng;
  nhét vào đây sẽ làm phình một spec vốn đã chạm vào schema, storage và auth.
  Mỗi task trong plan vì vậy phải có bước xác minh thủ công cụ thể.
- **Nối lại stream đang chạy khi refresh** — cần Redis, đã loại theo ràng buộc.
- **Chọn model ở UI** — `src/lib/models.ts` ở phần 1 dọn đường sẵn cho nó.
- **Giao diện mobile** — sidebar không có breakpoint nào.
- **Trang tài khoản, xuất/chia sẻ chat, web search tool, tìm trong nội dung tin nhắn.**
- **Nút Thích/Không thích và "Lựa chọn khác"** hiện chưa nối vào đâu.
- **Nợ kỹ thuật:** README mặc định của `create-next-app`, `error.tsx`/`not-found.tsx`,
  `alert()` thay vì toast, `any` rải rác, `chat-sidebar.tsx` và `chat-message.tsx`
  quá dài.

## Thứ tự thực hiện

1. Phần 1 — độc lập, đóng lỗ hổng ngay, không phụ thuộc gì.
2. Phần 2 — thay đổi lớn nhất, đổi schema, chạm nhiều file.
3. Phần 3 — dựa trên dạng dữ liệu mới của phần 2.
4. Phần 4 — viết trên nền persistence đã sạch.
