# Chia sẻ cuộc trò chuyện bằng link công khai

Ngày 20/08/2026. Mục "Chia sẻ cuộc trò chuyện" trong menu đoạn chat.

## Hiện trạng

Mục menu đã có giao diện nhưng nối vào `notYetBuilt` — bấm vào chỉ hiện toast
"Tính năng này đang được phát triển" (`chat-menu.tsx:213`). Nó cố tình không im
lặng: comment ở đó ghi lại bài học cũ, khi repo phải gỡ nút "Thêm từ Drive" vì
bấm vào không xảy ra gì (commit `468b35b`).

## Đối chiếu với Gemini

App này dựng theo Gemini, nên thiết kế đối chiếu với tài liệu chính thức của
Google chứ không theo trí nhớ ([Share your chats from Gemini
Apps](https://support.google.com/gemini/answer/13743730?hl=en&co=GENIE.Platform%3DDesktop)).
Hai điều lấy được từ đó:

- **Trang chia sẻ của Gemini là ảnh chụp đông cứng.** Tài liệu ghi rằng nó hiện
  cuộc trò chuyện như lúc tạo link, và sửa hay nhắn tiếp thì nội dung trên đó
  không đổi. Đây cũng là lựa chọn của chủ dự án, trước khi tra tài liệu.
- **Gemini không đặt nút huỷ trong menu đoạn chat.** Nó có trang riêng
  "Your public links" dưới "Settings & help", liệt kê mọi link, mỗi dòng xoá
  được, kèm nút xoá tất cả. Thiết kế này theo đúng chỗ đó.

## Quyết định nền: chép nội dung, không trỏ về bản gốc

Cách rẻ nhất để làm "ảnh chụp" là ghi lại một mốc thời gian rồi lọc tin nhắn cũ
hơn mốc đó. **Cách đó không giữ được lời hứa đông cứng**, và đây là lý do bị loại:

Khi người dùng sửa một tin nhắn cũ, app xoá sạch mọi tin nhắn sau nó rồi tạo lại
(`truncateAfterMessageId` trong `api/chat/route.ts`). Tin nhắn mới có `created_at`
muộn hơn mốc chụp nên bị lọc ra. Kết quả: người cầm link thấy **nửa cuối cuộc trò
chuyện biến mất**, không báo trước, và chủ đoạn chat không hề biết.

Nên bản chia sẻ là một bản **chép**. Sau khi chép, hai bên không còn liên quan:
sửa, xoá tin nhắn, nhắn tiếp — link vẫn hiện đúng thứ đã gửi đi.

Cái giá: dữ liệu nhân đôi cho đoạn chat được chia sẻ. Tệp đính kèm trong app này
lưu thẳng dạng data URL trong database (xem `src/lib/attachments.ts`, trần 15MB
mỗi tin nhắn), nên một đoạn chat nhiều ảnh có thể nặng vài chục MB và bản chép
nặng y như vậy. Chấp nhận được vì chia sẻ là hành động cố ý, không tự động.

### Ngoại lệ: xoá đoạn chat thì link chết theo

Bản chép độc lập với **sửa** và **nhắn tiếp**, nhưng **không** độc lập với xoá.
Xoá đoạn chat là xoá luôn mọi link của nó.

Lý do: "xoá" mà thứ đó vẫn nằm công khai trên mạng là một cái bẫy quyền riêng tư
— người dùng tưởng đã dọn sạch, thực ra chưa. Gemini cũng vậy: link chỉ sống
chừng nào đoạn chat còn trong lịch sử.

Ghi rõ ở đây vì trong lúc bàn thiết kế điều này từng được nói ngược lại ("xoá
đoạn chat gốc, link vẫn sống"). Bản đúng là bản này.

## Dữ liệu

Bảng mới `shared_chats`, kèm migration trong `supabase/migrations/` như mọi thay
đổi schema khác.

| Cột | Kiểu | Vai trò |
|---|---|---|
| `id` | uuid, khoá chính, `defaultRandom()` | Chính là mã trong link công khai |
| `user_id` | uuid, not null | Chủ sở hữu — để liệt kê và cho phép xoá |
| `chat_id` | uuid, not null, FK → `chats.id` **ON DELETE CASCADE** | Để menu biết đoạn chat này đang có link, và để xoá chat kéo theo xoá link |
| `title` | text, not null | Chép lúc chia sẻ |
| `messages` | jsonb, not null | Chép lúc chia sẻ — toàn bộ ảnh chụp |
| `created_at` | timestamptz, not null, default now | Ngày tạo link |

`messages` để jsonb chứ không tách bảng riêng vì bản chép chỉ được đọc nguyên
khối, không bao giờ truy vấn theo từng tin nhắn. Mỗi phần tử giữ đúng những gì
trang xem cần: `id`, `role`, `content`, `attachments`, `createdAt`. **Không** chép
`feedback` và `feedbackReason` — đó là ý kiến riêng của chủ đoạn chat về câu trả
lời, không phải nội dung cuộc trò chuyện.

`id` dùng luôn làm mã link nên không cần cột slug. `defaultRandom()` sinh uuid v4,
tức 122 bit ngẫu nhiên — không dò ra được bằng cách thử.

Bảng này **phải có RLS** như mọi bảng khác trong dự án (migration 0005 bật RLS,
0006 cấp policy theo quyền sở hữu). Policy cho `authenticated`: chỉ đọc, thêm,
xoá dòng của chính mình. Role `anon` không có policy nào — khách xem trang công
khai đi qua Drizzle với role `postgres` (BYPASSRLS), không qua `anon`.

Ownership vẫn phải kiểm trong code ở mọi chỗ chạm tới bảng này
(`eq(sharedChats.userId, user.id)`), đúng quy ước đã ghi trong AGENTS.md — RLS
là lớp thứ hai, không phải lớp duy nhất.

## Trang xem công khai

Đường dẫn `/share/<id>`. Server component, không cần đăng nhập. Hiện tiêu đề,
ngày tạo link, và các tin nhắn.

**Không hiện email, tên, hay ảnh đại diện của chủ tài khoản.** Trang này ra thế
giới; danh tính người chia sẻ không phải nội dung họ chọn chia sẻ.

Ba điều về an toàn, không cái nào là tuỳ chọn:

1. **`noindex`.** Trang gắn thẻ chặn lập chỉ mục. ChatGPT từng để hàng nghìn đoạn
   chat riêng tư bị tìm thấy trên Google đúng vì thiếu bước này. Gửi link cho một
   người không có nghĩa là muốn cả thế giới tra ra.
2. **Mã link là lớp bảo vệ duy nhất.** Ai có link là xem được — đúng như đã chọn.
   Hộp thoại chia sẻ phải nói rõ điều đó bằng một câu, không để người dùng tự suy.
3. **Loại `/share` khỏi matcher của middleware.** Khách xem không có phiên đăng
   nhập, nhưng middleware vẫn gọi Supabase kiểm phiên trên mọi request — thêm
   một vòng mạng cho mỗi lượt xem, đổi lấy không gì cả. Cùng lý do `api/` đã bị
   loại ra (xem comment trong `middleware.ts`).

Không tìm thấy link thì trả 404, không phải trang lỗi chung — link đã bị xoá và
link chưa từng tồn tại phải nhìn giống hệt nhau, để không ai dò được bằng cách
đọc thông báo lỗi.

## Chỗ bấm

**Tạo link.** Mục "Chia sẻ cuộc trò chuyện" trong menu, thay `notYetBuilt` bằng
việc thật: gọi server action tạo bản chép, rồi mở hộp thoại hiện link kèm nút
chép vào bộ nhớ tạm. Dự án đã có sẵn `confirm-dialog.tsx` và
`rename-chat-dialog.tsx` để theo cùng một lối.

**Bấm chia sẻ lần nữa trên đoạn chat đã chia sẻ thì tạo link MỚI**, với ảnh chụp
mới. Link cũ vẫn sống cho tới khi bị xoá. Đây là hệ quả thẳng của mô hình ảnh
chụp: hai lần bấm ở hai thời điểm là hai nội dung khác nhau, gộp chung vào một
link thì một trong hai phải bị bóp méo. Chỗ dọn link thừa là trang quản lý.

**Quản lý và xoá.** Popup cài đặt ở đáy thanh bên (hiện có "Giao diện" và "Đăng
xuất") thêm mục "Link công khai của bạn" — đúng chỗ Gemini đặt. Nó mở một **hộp
thoại**, không phải một trang riêng, theo đúng lối `chat-files-dialog.tsx` đang
làm cho danh sách tệp: liệt kê link đã tạo kèm tiêu đề và ngày, mỗi dòng xoá
được, kèm nút xoá tất cả.

Cả ba server action (tạo, liệt kê, xoá) đều phải kiểm quyền sở hữu trước khi
chạm dữ liệu — tạo link thì kiểm đoạn chat thuộc về người gọi, xoá thì kiểm dòng
`shared_chats` thuộc về người gọi. Đây là quy ước bắt buộc của dự án, không phải
tuỳ chọn (xem AGENTS.md, mục quyền sở hữu `chats.user_id`).

## Việc phải dọn trong code sẵn có

`chat-message.tsx` dài 711 dòng và ôm bốn thứ: khung tin nhắn có nút thích/sửa/
tạo lại, bộ tô màu code, `CodeBlock`, và cấu hình markdown cho `ReactMarkdown`.
Trang chia sẻ cần **đúng phần render**, không cần bất kỳ nút nào.

Tách phần render markdown ra một module dùng chung cho cả `ChatMessage` lẫn trang
chia sẻ. **Không viết bộ render thứ hai** cho trang chia sẻ: repo này đã có bài
học từ tính năng PDF, nơi hai đường render cùng một markdown trôi khỏi nhau và
lỗi chỉ lộ khi có người dùng thật. Một nội dung, một bộ render.

Đây là refactor có mục đích, không phải dọn dẹp tuỳ hứng — trang chia sẻ không
làm được nếu không tách.

## Ngoài phạm vi (cố ý)

- **Sửa tiêu đề hay chú thích cho link.** Chia sẻ là chép nguyên trạng.
- **Đếm lượt xem, thống kê.** Chưa ai cần.
- **Link có mật khẩu, link hết hạn.** Đã cân nhắc và loại: nỗi lo thật là "lỡ
  chia sẻ nhầm, muốn giết ngay", và nút xoá giải quyết đúng nó.
- **Chia sẻ một phần cuộc trò chuyện.** Cả đoạn hoặc không.
- **Người xem tiếp tục cuộc trò chuyện từ link.** Gemini có, nhưng đó là một
  tính năng riêng, không phải phần của việc chia sẻ.

## Kiểm thế nào

Khác với việc bố cục điện thoại, phần lõi ở đây **kiểm tự động được** — dự án đã
có Vitest chạy trên Postgres thật trong Docker. Những thứ phải có test:

- Chép ảnh chụp giữ đúng số tin nhắn, đúng thứ tự, đúng tệp đính kèm, và **không**
  mang theo `feedback`.
- Sửa hoặc xoá tin nhắn trong đoạn chat gốc **không** làm đổi bản đã chia sẻ.
  Đây là lời hứa trung tâm của cả thiết kế, nên nó phải có test riêng.
- Xoá đoạn chat gốc thì link biến mất (kiểm ràng buộc CASCADE thật, không chỉ tin
  vào khai báo trong schema).
- Người dùng A không xoá được link của người dùng B.

Phần phải nhìn bằng mắt:

- Trang `/share/<id>` mở được ở cửa sổ ẩn danh, tức khi **không có phiên đăng
  nhập** — đây là điều dễ tưởng là đúng nhất, vì trên máy người phát triển thì
  lúc nào cũng đang đăng nhập sẵn.
- Ảnh đính kèm hiện được trên trang công khai.
- Xem mã nguồn trang, xác nhận có thẻ `noindex`.
- Link đã xoá trả về 404.
