# Lưu phản hồi thích / không thích của tin nhắn

Ngày 17/08/2026. Tương ứng mục 4 trong backlog sau đợt production-readiness.

## Vấn đề hiện tại

Nút thích và không thích đã có trên mỗi câu trả lời của AI, nhưng không nối vào
đâu cả.

`chat-message.tsx:149` giữ trạng thái trong `useState<boolean | null>(null)`.
Đó là bộ nhớ của một lần render: bấm thích rồi tải lại trang là dấu mất, nút trở
về như chưa từng bấm. Người dùng thấy được điều này và nó trông như lỗi.

Thứ hai, và ít ai để ý hơn: khi bấm không thích, app mở hộp thoại hỏi lý do với
bốn lựa chọn (`feedback-dialog.tsx`). Người dùng chọn một cái, app hiện lời cảm
ơn, rồi **quăng lý do đó đi** — `chat-message.tsx:491` nhận callback `onSelect`
nhưng bỏ trống tham số `reason`. Lý do là phần dữ liệu có giá trị hơn cả con số
thích/không thích, vì nó nói *tại sao*.

Việc này trước đây bị chặn vì id tin nhắn đổi ở mỗi lượt, nên không có gì để gắn
phản hồi vào. Đợt viết lại tầng lưu tin nhắn đã cho id ổn định, nên rào đó không
còn.

## Kỳ vọng cần đúng ngay từ đầu

**Lưu phản hồi xuống database KHÔNG làm model đọc được nó.** Model chỉ thấy đúng
mảng `messages` được gửi ở mỗi lượt. Một cột trong Postgres nằm ngoài tầm nó.

Cụ thể là việc này **không** huấn luyện được Gemini (model đóng, dữ liệu không đi
vào đó), và **không** làm câu trả lời sau khá hơn. Đưa phản hồi vào prompt thì
làm được nhưng đã bị loại: tốn token ở mọi lượt chat trong khi trần TPM 250K là
dùng chung cho cả app, và hiệu quả rất đáng ngờ.

Giá trị thật của đợt này gồm hai thứ: nút giữ được trạng thái sau khi tải lại
trang, và lý do dislike thôi bị mất. Không hơn.

## Thiết kế

### Schema

Hai cột nullable trên bảng `messages`:

| Cột | Kiểu | Ý nghĩa |
| --- | --- | --- |
| `feedback` | `text`, enum `up` \| `down` | `null` = chưa bấm |
| `feedback_reason` | `text` | chỉ có nghĩa khi `feedback = 'down'` |

Đặt trên `messages` chứ không tách bảng riêng: mỗi đoạn chat có đúng một chủ, nên
không có nhu cầu nhiều người đánh giá cùng một tin nhắn, cũng không cần lịch sử
đổi ý. Bảng riêng chỉ thêm một phép join cho thứ chưa ai cần.

Kiểu `"up" | "down"` được dùng ở bốn file (schema, action, `ChatClient`,
`ChatMessage`), nên phải export từ `src/db/schema.ts` thay vì khai lại ở từng
chỗ — đúng tiền lệ của `MessageAttachment` trong file đó.

Migration sinh bằng `drizzle-kit` vào `supabase/migrations/`, tiếp số sau `0006`.

**RLS không cần sửa.** Policy `messages_update_own` trong `0006_rls_policies.sql`
đã cho phép UPDATE trên tin nhắn thuộc đoạn chat của chính mình; thêm cột không
làm policy hẹp đi.

### Đưa trạng thái đã lưu về được component

Đây là phần khó thật sự của đợt này, không phải phần schema.

Đường dữ liệu hiện tại:

```
DB → getChatMessages → ChatClient (DBMessage[]) → chuyển thành UIMessage
   → chat-messages.tsx dựng lại object Message → ChatMessage
```

Phản hồi **chết ở bước chuyển thành `UIMessage`**. Kiểu đó của AI SDK không có
chỗ cho dữ liệu này, và `chat-messages.tsx:219` dựng lại object `Message` hoàn
toàn từ `msg.parts` — thứ gì không nằm trong `parts` thì không đi qua được.

**Đã loại: nhét vào `UIMessage.metadata`.** Trường đó đi theo mỗi request lên
server, nên một lượt bấm thích sẽ chui vào payload gọi model — trả tiền token cho
dữ liệu model buộc phải bỏ qua. Thêm nữa `useChat` sở hữu state đó, tự sửa nó khi
người dùng click là đánh nhau với SDK.

**Cách làm: một map phản hồi đi song song, không trộn vào messages.**

- `ChatClient` dựng `Record<messageId, { value, reason }>` một lần từ
  `initialMessages`, giữ trong state của mình.
- Truyền map đó cùng **một** callback xuống qua `ChatMessages` tới `ChatMessage`:

  ```ts
  onFeedback(messageId: string, value: "up" | "down" | null, reason?: string)
  ```

  `value` nhận `null` cho trường hợp bấm lại để bỏ dấu. `reason` để trống ở lượt
  ghi đầu của dislike và ở mọi lượt `up`; chỉ lượt ghi thứ hai (sau khi chọn trong
  hộp thoại) mới truyền nó.
- `ChatMessage` bỏ `useState` cục bộ, đọc trạng thái từ prop.

`DBMessage` trong `chat-client.tsx` là interface viết tay, không suy ra từ schema
Drizzle, nên thêm cột vào database sẽ **không** tự động làm nó thấy hai trường
mới — phải thêm tay vào interface đó, nếu không map dựng ra sẽ rỗng và không có
lỗi biên dịch nào báo.

Đặt map ở `ChatClient` vì đó là chỗ duy nhất thấy `initialMessages`. `ChatMessages`
chỉ chuyển tiếp, không sở hữu gì.

**Cái bẫy phải xử lý cùng lúc:** bộ so sánh `memo` ở `chat-message.tsx:520` liệt
kê tường minh từng prop nó quan tâm. Không thêm giá trị feedback vào đó thì nút
sẽ **không đổi màu khi bấm** — React thấy props không đổi nên không render lại.
Đây là loại lỗi im lặng: không có thông báo nào, chỉ là nút trông như bị kẹt.

### Lúc nào ghi

- **Thích:** click → ghi ngay.
- **Không thích:** click → ghi `down` ngay, chưa kèm lý do → hộp thoại mở → chọn
  lý do → ghi lần hai điền lý do.
- **Bấm lại cùng nút:** ghi `null`, xoá cả hai cột.

Hai lần ghi cho một lượt dislike là **có chủ ý**. Nếu đợi hộp thoại mới ghi, người
dùng bấm X hoặc Escape sẽ để lại nút đang đỏ mà dưới database không có gì — tải
lại trang là mất dấu, đúng cái lỗi đợt này đi sửa. Việc họ không thích là sự thật
ngay lúc bấm, độc lập với chuyện có nói lý do hay không.

### Server action

`setMessageFeedback(messageId, value, reason)` đặt trong `src/app/chat/actions.ts`
cạnh các action khác, gác bằng `getRequiredUser()` đúng mẫu hiện có.

`messageId` đến từ client nên **không được tin**: câu UPDATE phải join qua `chats`
và khớp `userId`, nếu không bất kỳ ai cũng đặt được phản hồi lên tin nhắn của
người khác. Cùng mẫu với chỗ tra `truncateAfterMessageId` trong
`api/chat/route.ts`.

Action này **không** trùng lặp với đường ghi tin nhắn trong `route.ts`: nó cập
nhật một cột trên hàng đã tồn tại, không tạo tin nhắn. Đây là hai việc khác nhau.

Cố tình **không** kiểm tra `role = 'assistant'`: giao diện chỉ hiện nút trên câu
trả lời của AI, và nếu có cách nào đặt phản hồi lên tin nhắn của chính mình thì
cũng vô hại. Thêm ràng buộc đó chỉ để chặn một việc không ai làm được và không
gây thiệt hại gì.

### Lỗi

Cập nhật lạc quan: nút đổi màu ngay, rồi mới ghi. Ghi hỏng thì trả màu về trạng
thái trước và hiện toast — `useToast` đã có sẵn.

Không đặt spinner hay trạng thái loading lên nút thumbs. Nó là thao tác phụ, một
vòng chờ nhìn thấy được sẽ nặng hơn giá trị của chính thao tác.

## Xác minh

Project chưa có test framework nào, nên từng bước phải kiểm thủ công:

1. Bấm thích một câu trả lời → tải lại trang → dấu tím còn nguyên.
2. Bấm không thích → chọn một lý do → mở Table Editor của Supabase → hàng đó có
   `feedback = 'down'` và `feedback_reason` đúng lựa chọn.
3. Bấm không thích → đóng hộp thoại bằng Escape → tải lại trang → dấu đỏ vẫn còn,
   `feedback_reason` để trống.
4. Bấm lại đúng nút đang sáng → tải lại trang → hết dấu, cả hai cột về `null`.
5. Tạo lại một phản hồi đã được thích → hàng cũ bị xoá cùng phản hồi của nó, câu
   trả lời mới không thừa hưởng dấu.
6. `npm run lint` không thêm vấn đề nào, `npm run build` vẫn qua.

## Cách đọc dữ liệu

Mở Table Editor của Supabase, lọc theo cột `feedback`. Với khoảng năm người dùng
thì số hàng đủ ít để đọc bằng mắt.

**Không làm trang xem phản hồi trong app.** Nó đòi thêm route, kiểm quyền, phân
trang, và trước hết là một quyết định về việc ai được xem — thuộc sub-project
khác.

## Ngoài phạm vi (có chủ ý)

- **Đưa phản hồi vào prompt.** Đã loại ở trên, kèm lý do.
- **Trang xem phản hồi trong app.** Đã loại ở trên.
- **Ô gõ tự do khi chọn "Khác".** Dữ liệu giàu hơn, nhưng phải sửa hộp thoại và
  quyết định giới hạn độ dài. Bốn lựa chọn có sẵn là đủ cho đợt này.
- **Thống kê, đếm, biểu đồ.** Không có gì để vẽ khi dữ liệu chỉ vài chục hàng.
