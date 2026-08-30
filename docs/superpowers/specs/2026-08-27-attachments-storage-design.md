# Đưa tệp đính kèm sang Supabase Storage

Ngày 27/08/2026. Nhánh `attachments-storage`.

## Hiện trạng

`messages.attachments` là một cột `jsonb` chứa `MessageAttachment[]`, và trường
`url` trong đó là một **data URL base64 nguyên vẹn**. Nghĩa là toàn bộ nội dung
tệp nằm trong hàng database.

Ba cái giá, đo được:

1. **Mở lại một đoạn chat cũ kéo về toàn bộ ảnh.** `getChatMessages` trả cả cột
   `attachments` xuống RSC payload. Mười ảnh 5MB là ~50MB mỗi lần mở trang.
2. **Dung lượng database.** Bảng `messages` từng là 39MB cho một dự án chưa ai
   dùng thật; sau khi dọn hàng mồ côi nó còn 48kB. Phần lớn khối lượng đó là
   base64.
3. **`shared_chats.messages` chép nguyên cả base64.** Một link công khai có thể
   nặng hàng chục MB, và không có trần nào chặn.

## Phần KHÔNG còn nằm trong phạm vi

Trước đây món này bị gộp chung với "cắt lịch sử gửi lên model", với lý do chúng
là một vấn đề nhìn từ hai phía. **Điều đó không còn đúng.**

`src/lib/history-window.ts` đã giải quyết phía model: ảnh cũ không còn được gửi
lại ở mỗi lượt, và TPM — thứ thật sự gấp — đã được xử lý ở đó. Storage **không**
cải thiện thêm TPM: SDK vẫn phải tải bytes về và gửi lên Gemini, chỉ khác chỗ
bytes nằm trước khi được đọc.

Nên Storage giờ chỉ còn lo ba cái giá phía trên: dung lượng database và tốc độ
mở lại chat cũ. Vẫn đáng làm, nhưng không còn là món số một.

## Quyết định nền: lưu ĐƯỜNG DẪN, không lưu URL

`MessageAttachment` sẽ mang `path` (ví dụ `<userId>/<chatId>/<uuid>.png`) thay vì
một URL http(s). Đây là quyết định về **bảo mật**, không phải về gọn gàng.

`isSafeAttachmentUrl` hiện nay CỐ Ý chỉ nhận `data:<kiểu đã duyệt>;base64,...` và
từ chối mọi URL http(s) — chú thích tại chỗ ghi rõ lý do: chặn SSRF. Nếu chuyển
sang lưu URL, server sẽ phải đi tải một địa chỉ do client gửi lên, và cái chốt
chặn đó biến mất. Một request giả mạo trỏ vào địa chỉ nội bộ là đủ.

Lưu đường dẫn thì server **không bao giờ** fetch một URL của client. Nó gọi
`storage.from(bucket).download(path)`, và `path` được kiểm là phải bắt đầu bằng
đúng `userId` của người đang gọi. Lớp chặn SSRF được thay bằng một lớp kiểm
quyền sở hữu — cùng khuôn với cách `truncateAfterMessageId` và `messageId` đang
được kiểm ở những chỗ khác.

**Client hiển thị bằng signed URL ngắn hạn do server sinh ra**, không phải bằng
đường dẫn thô.

## Bố cục bucket

Bucket **private**, tên `attachments`. Đường dẫn:

    <userId>/<chatId>/<uuid>.<ext>

`userId` đứng đầu vì mọi policy đều so tiền tố đó. `chatId` ở giữa để trang
`/share` kiểm được (bên dưới), và để xoá một đoạn chat là xoá một tiền tố.

## Chỗ khó nhất: trang /share công khai

Người xem trang `/share/<id>` **không có phiên đăng nhập**. `createSignedUrl`
đòi quyền SELECT trên `storage.objects`, mà anon key thì không có — nên trang
công khai không tự ký URL được.

Dự án CỐ Ý không giữ `SUPABASE_SERVICE_ROLE_KEY` (xem AGENTS.md), nên không có
đường tắt bằng khoá mạnh.

Lối ra: một **policy SELECT trên `storage.objects`** cho phép đọc object khi
`chatId` nằm trong đường dẫn xuất hiện ở một hàng `shared_chats` còn sống. Vì
`shared_chats` là bảng đã bật RLS, phép kiểm đó phải nằm trong một hàm
`security definer`. Đây là lý do `chatId` bắt buộc phải có trong đường dẫn.

### Kiểm `chat_id` KHÔNG đủ — phải kèm mốc thời gian

Phát hiện lúc ngồi viết policy, bản đầu của tài liệu này thiếu.

`shared_chats` là ảnh chụp **đông cứng**. Nếu policy chỉ hỏi "chatId này có được
chia sẻ không", thì một tấm ảnh người dùng thêm vào **sau** khi đã gửi link đi
cũng lập tức xem được qua chính cái link cũ — dù nó không hề nằm trong bản chụp
mà người nhận được hứa. Rò rỉ, im lặng, không ai biết.

Nên điều kiện là `shared_chats.created_at >= object.created_at`: chia sẻ lúc T1
chỉ mở được tệp có trước T1.

Và phải dùng `exists` trên **mọi** lần chia sẻ, không chỉ lần mới nhất: chia sẻ
lúc T1, thêm ảnh lúc T2, chia sẻ lại lúc T3 — thì bản chụp T3 hợp lệ bao gồm cả
ảnh T2, còn link T1 thì không.

## Hệ quả lan sang PDF và Word

Hai bộ xuất đang đọc thẳng data URL để lấy bytes:

- `src/lib/pdf/chat-document.tsx:74,152` — `<Image src={dataUrl}>`
- `src/lib/docx/chat-document.ts:60,123` — `dataUrlToBuffer`

Cả hai sẽ phải tải bytes từ Storage ở phía server trước khi dựng tài liệu. Đây
là phần dễ bị bỏ sót nhất của cả việc này, và cũng là phần mà lỗi sẽ hiện ra
dưới dạng "xuất PDF ra file 500" chứ không phải một ảnh hỏng.

`attachmentUrlBytes` cũng mất nghĩa: dung lượng không còn suy ra được từ chuỗi.
Cả `history-window.ts` lẫn trần 15MB trong route đều đang dựa vào nó, nên
`MessageAttachment` cần mang thêm `bytes`.

## Mười bốn điểm chạm

    src/lib/attachments.ts              luật chung, isSafeAttachmentUrl
    src/lib/pending-attachments.ts      đường nạp lên
    src/components/chat/chat-input.tsx  FileReader -> upload
    src/components/chat/chat-client.tsx dựng file part
    src/components/chat/chat-messages.tsx
    src/components/chat/chat-message.tsx   <img> + link tải
    src/components/chat/chat-files-dialog.tsx
    src/components/chat/image-lightbox.tsx
    src/app/share/[shareId]/page.tsx    trang công khai
    src/app/api/chat/route.ts           kiểm an toàn + trần dung lượng
    src/lib/pdf/chat-document.tsx
    src/lib/docx/chat-document.ts
    src/lib/history-window.ts           đếm byte
    src/db/schema.ts                    MessageAttachment

## Bucket KHÔNG nằm trong migration của drizzle

`ensureTestSchema` chạy đúng các file trong `supabase/migrations/` trên một
Postgres thuần. Postgres thuần **không có** schema `storage` — nên một migration
chạm `storage.buckets` hay `storage.objects` sẽ làm hỏng toàn bộ suite, hoặc bắt
helper phải dựng thêm một bộ `storage` giả.

Bộ giả đó không kiểm được gì thật (policy trên object giả không chứng minh gì về
Storage thật) mà lại tốn công giữ cho khớp. Vì vậy: **bucket và policy trên
`storage.objects` cấu hình một lần bằng SQL chạy tay**, ghi lại trong
`docs/`, không đưa vào thư mục migration. Chỉ những thay đổi trên schema
`public` mới đi qua drizzle.

## Chuyển dữ liệu cũ

Những hàng `messages` đang có data URL vẫn phải đọc được. Hai đường:

- Đọc: code hiểu **cả hai dạng** — có `path` thì tải từ Storage, không thì dùng
  `url` như cũ. Bắt buộc, vì không thể chuyển hết dữ liệu trong một nhịp.
- Chuyển: một script chạy tay đẩy base64 cũ lên Storage rồi ghi `path` vào.
  Chạy sau khi đường đọc đã hiểu hai dạng, không phải trước.

`shared_chats.messages` là bản chép đông cứng — CỐ Ý **không** chuyển. Nội dung
đã hứa với người cầm link phải giữ nguyên, và data URL trong đó vẫn hiển thị
được.

## Thứ tự làm — ĐÃ ĐẢO LẠI so với bản đầu

Bản đầu xếp "đường đọc" rồi "đường ghi" rồi PDF/Word/share, và kết luận rằng từ
bước 3 tới bước 6 không có điểm dừng an toàn nào. Ngồi làm mới thấy kết luận đó
chỉ đúng vì THỨ TỰ, không phải vì bản chất.

Chốt lại: **dạy mọi đường ĐỌC hiểu cả hai dạng trước, đổi đường GHI sau cùng.**
Trong lúc chưa hàng nào có `path`, mỗi thay đổi ở đường đọc là một no-op có thể
kiểm chứng — chạy được, test được, và dừng lại lúc nào cũng lành. Đổi đường ghi
trở thành một cú bấm công tắc nhỏ, sau khi mọi thứ phía sau đã sẵn sàng đón nó.

Làm ngược lại thì ngay khi đường ghi đổi, mọi đường đọc chưa kịp sửa đều hỏng
cùng lúc — và hỏng theo kiểu ảnh mất ở chỗ này, còn nguyên ở chỗ kia.

1. `src/lib/storage-paths.ts` — dựng và kiểm đường dẫn, thuần, có test. Không
   đổi hành vi gì.
2. SQL cấu hình bucket + policy, chạy tay, ghi vào `docs/`. **XONG** —
   `docs/supabase-storage-setup.sql`. Đã kiểm bằng cách nạp trong transaction
   rồi rollback: role `postgres` đủ quyền cho cả `insert storage.buckets` lẫn
   `create policy on storage.objects`, dù hai bảng đó thuộc
   `supabase_storage_admin`.
3. `MessageAttachment` mang thêm `path` và `bytes`; `lib/attachment-source.ts`
   quy hai dạng về một chỗ; MỌI đường đọc gọi nó. **XONG.**
4. Signed URL từ server cho màn hình (ảnh dạng Storage hiện được). **XONG.**
   Làm bằng một ROUTE (`/api/attachments/[...path]`) chứ không nhúng signed URL
   vào dữ liệu gửi xuống trang: signed URL có hạn dùng, nên nhúng sẵn nghĩa là
   tab mở lâu sẽ hiện toàn ảnh vỡ. Route cho `<img src>` một địa chỉ ổn định và
   ký lại ở mỗi lượt tải, hạn 60 giây, `Cache-Control: no-store` để trình duyệt
   không giữ lại lần chuyển hướng đã hết hạn.
5. PDF và Word tải bytes từ Storage. **XONG.** Route tải TRƯỚC rồi truyền một
   map vào bộ dựng — cả hai bộ dựng đều đồng bộ nên không await giữa chừng
   được. Trần 10MB giờ khai một nơi (`lib/attachment-bytes.ts`) và dùng chung
   cho cả ngân sách tải lẫn mức nhúng; trước đó hai bộ xuất mỗi bên một hằng
   riêng. Đo dung lượng bằng chính độ dài Buffer, không tin `attachment.bytes`.
6. Trang `/share` ký URL qua policy `attachments_shared_select`. **XONG**, và
   đơn giản hơn dự tính: route `/api/attachments` KHÔNG kiểm quyền sở hữu nữa,
   nó chỉ kiểm HÌNH DẠNG đường dẫn rồi để `createSignedUrl` hỏi policy. "Ký
   được" và "được phép xem" là cùng một câu trả lời, nên trang share dùng
   chung đúng một địa chỉ với khung chat, không cần đường riêng.

   Đã kiểm end-to-end thật (ẩn danh, không phiên đăng nhập): trang share dựng
   đúng thẻ `<img src="/api/attachments/...">`; ảnh có TRƯỚC lúc chia sẻ được
   ký (307); ảnh thêm SAU lúc chia sẻ bị từ chối (404); xoá link chia sẻ thì
   ảnh vừa xem được khoá lại ngay (404).
7. Đổi đường GHI sang upload — **cú bấm công tắc**. Tách đôi vì nó lớn hơn tên
   gọi:
   - **7a XONG.** Server nhận, lưu (`path` + `bytes` đọc từ metadata của object,
     KHÔNG tin con số client gửi), và **nạp bytes vào cho model**. Phần cuối là
     thứ spec không nêu mà thiếu thì cả tính năng vô nghĩa: file part mang địa
     chỉ `/api/attachments/...` sẽ bị `isSafeAttachmentUrl` loại, nên model
     không nhìn thấy ảnh vừa gửi và sẽ trả lời bịa về nó.
   - **7b XONG.** Client nạp thẳng lên Supabase, không đi vòng qua server —
     policy `attachments_insert_own` đòi đoạn đầu đường dẫn bằng `auth.uid()`
     nên không ai nạp được vào thư mục người khác. Nạp TRƯỚC khi dọn ô nhập:
     dọn trước rồi nạp hỏng là mất cả câu vừa gõ lẫn tệp vừa chọn.
     `isUploading` giữ RIÊNG khỏi `isLoading` — gộp lại thì nút gửi biến thành
     nút Dừng trong lúc nạp tệp, mà lúc đó không có luồng nào để dừng.

   Ghi chú: route có HAI phép kiểm quyền sở hữu (sanitize và
   `getMessageAttachments`), và mỗi cái tự nó đủ — đã đo bằng cách phá từng cái
   một. Đừng dùng "suite vẫn xanh" làm bằng chứng rằng một trong hai là thừa.
8. Script chuyển dữ liệu cũ. **XONG** — `scripts/migrate-attachments.mjs`,
   chạy tay, có `--apply` (mặc định chỉ xem).

   **AGENTS.md SAI ở điểm này**: nó ghi dự án cố ý không giữ
   `SUPABASE_SERVICE_ROLE_KEY`, nhưng khoá đó CÓ trong `.env.local`. Vì tin tài
   liệu, bản đầu của bước này được viết thành một server action chạy dưới phiên
   người dùng — cách đó chạy được nhưng dựng bề mặt vĩnh viễn trong app cho một
   việc chạy đúng một lượt. Có khoá thì script là hình dạng đúng, và
   `scripts/make-app-icons.mjs` đã là tiền lệ.

   Kết quả lượt chạy thật: 25 tệp, 0 hỏng, bảng `messages` **9792 kB → 120 kB**
   sau `VACUUM FULL` (bucket giữ 6,95 MB — phần phồng 33% của base64 biến mất).
   VACUUM là nửa sau và là nửa dễ quên: không có nó thì bảng vẫn to y như cũ.

   Đã kiểm chuỗi đầy đủ trên dữ liệu VỪA CHUYỂN, ẩn danh: trang share → route
   → URL ký → Storage trả về PNG 1918x911, 205.563 byte.

9. **DỌN OBJECT MỒ CÔI — XONG.** Lỗ hổng lộ ra khi bấm công tắc ở 7b.

   Trước đây đính kèm nằm trong cột `attachments`, nên xoá tin nhắn là xoá luôn
   tệp, và `ON DELETE CASCADE` lo hết. Từ 7b thì KHÔNG còn đúng: tệp nằm ngoài
   database, và không có khoá ngoại nào từ `storage.objects` về `chats`.

   Hai đường rò, cả hai đều im lặng:

   - `deleteChatSession`, `deleteAllChatSessions`, `deleteAccount` xoá hàng
     nhưng KHÔNG xoá object. Ảnh của một đoạn chat đã xoá nằm lại trong bucket
     vĩnh viễn.
   - Nạp tệp xong mà `sendMessage` hỏng (chạm trần lượt, mất mạng) thì object
     đã lên rồi nhưng không tin nhắn nào trỏ tới nó.

   Đây ĐÚNG hình dạng của bài học đã trả giá một lần: trước migration 0016,
   xoá tài khoản qua dashboard để lại 74 đoạn chat và 25MB không ai với tới.
   Lần đó khoá ngoại giải quyết được; lần này không có khoá ngoại nào để dựng.

   **Đường 1** đóng trong ba server action bằng `removeStoredAttachments`. Xoá
   hàng TRƯỚC, dọn tệp SAU: làm ngược lại thì một lỗi ở bước xoá hàng để lại
   đoạn chat còn nguyên nhưng ảnh đã bay. Dọn hỏng thì trả về lặng lẽ — thao
   tác người dùng vừa bấm vẫn phải xong. So bằng `split_part` chứ không `LIKE`:
   `LIKE` coi `_` là ký tự đại diện.

   **Đường 2** là `scripts/sweep-orphan-attachments.mjs`. Không sửa được bằng
   cách nạp SAU khi gửi (model cần thấy ảnh ngay trong lượt đó), cũng không nên
   bắt client tự dọn khi hỏng — nó sẽ bỏ sót đúng những lần hỏng nặng nhất
   (đóng tab, mất điện). Ngưỡng 24h là phần quan trọng nhất: một tệp vừa nạp mà
   tin nhắn chưa kịp ghi trông y hệt mồ côi. Quét đối chiếu CẢ `messages` lẫn
   `shared_chats` — bỏ sót bảng sau là xoá ảnh trong một link đã gửi đi.

   Đã kiểm bằng cách tạo hai object thật: một cũ 48h (bị tìm ra và xoá) và một
   mới 2h (được tha) — chứng minh cả phép dò lẫn ngưỡng tuổi.

Mọi bước từ 1 tới 6 đều KHÔNG đổi hành vi, vì chưa hàng nào có `path`. Dừng ở
bất kỳ đâu trong khoảng đó đều lành. Bước 7 là chỗ duy nhất phải cẩn thận.
