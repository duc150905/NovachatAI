# Tải cuộc trò chuyện xuống dạng PDF

Ngày 18/08/2026. Mục "Tải bản PDF xuống" trong menu đoạn chat.

## Vấn đề hiện tại

Mục menu đã có giao diện nhưng nối vào `notYetBuilt` — bấm vào chỉ hiện toast
"Tính năng này đang được phát triển" (`chat-menu.tsx`). Nó cố tình không im lặng:
comment ở đó ghi lại bài học cũ, khi repo phải gỡ nút "Thêm từ Drive" vì bấm vào
không xảy ra gì (commit `468b35b`).

## Quyết định nền: tải thẳng file, KHÔNG qua hộp thoại in

Phương án rẻ hơn nhiều là một stylesheet `@media print` cộng `window.print()`:
tận dụng lại toàn bộ phần render đã có, không thêm dependency nào, chữ chọn được,
dấu tiếng Việt chắc chắn đúng vì chính trình duyệt render trang thật. Cái giá là
người dùng phải qua hộp thoại in rồi chọn "Save as PDF" — thêm hai cú bấm.

Chủ dự án đã cân nhắc và chọn tải thẳng, sau khi được trình bày rằng nó tốn
khoảng gấp năm lần công sức. **Thiết kế stylesheet in vì vậy bị bỏ hẳn, không
phải mở rộng thêm.** Ghi lại ở đây để sau này không ai tưởng nó là việc còn dang dở.

## Kiến trúc

Một route handler sinh PDF ở server rồi trả về kèm `Content-Disposition:
attachment`, để trình duyệt tự tải xuống.

```
GET /api/chat/[chatId]/pdf
  → kiểm đăng nhập, kiểm quyền sở hữu đoạn chat
  → đọc tiêu đề, ngày tạo, và toàn bộ tin nhắn
  → parse markdown thành mdast
  → duyệt mdast, dựng cây component của @react-pdf/renderer
  → renderToBuffer
  → trả về application/pdf
```

Mục menu chỉ điều hướng tới URL đó; `Content-Disposition` lo phần còn lại. Không
cần state, không cần dialog. Middleware đã loại trừ `/api/` khỏi matcher nên route
tự xác thực — đúng như `api/chat/route.ts` đang làm.

### Bảo mật

Endpoint này trả về **toàn bộ nội dung một cuộc trò chuyện**, nên phần kiểm quyền
là bắt buộc, không phải tuỳ chọn. `messages` không giữ `user_id` và `chats.user_id`
không có khoá ngoại tới `auth.users`, nên quyền sở hữu phải tra bằng cách join qua
`chats` và khớp người đang đăng nhập — cùng mẫu với `setMessageFeedback`.

Thiếu bước này thì bất kỳ ai đăng nhập cũng đọc được mọi cuộc trò chuyện của mọi
người, chỉ bằng cách đổi `chatId` trên URL.

### Dùng lại đúng parser của màn hình

`unified`, `remark-parse` và `remark-gfm` đã có sẵn trong `node_modules` — chính bộ
mà `react-markdown` dùng để render trên màn hình. Bản PDF parse bằng đúng bộ đó,
nên hai bản không thể hiểu markdown khác nhau.

`unified` và `remark-parse` hiện là dependency **gián tiếp** (qua `react-markdown`).
Phải khai chúng thành dependency trực tiếp trong `package.json`: dựa vào cây phụ
thuộc của gói khác sẽ vỡ lặng lẽ khi nâng cấp `react-markdown`. Chúng đã được cài
sẵn nên việc này không tải thêm gì.

## Bố cục bản PDF

Theo mẫu bản in của Gemini, do chủ dự án chọn:

- Tên đoạn chat, cỡ lớn, đầu trang đầu tiên
- Ngày ngay dưới đó
- Từng lượt trao đổi, mỗi lượt gồm nhãn rồi nội dung:
  - `Người dùng:` — nội dung **in nghiêng**
  - `NovaChat:` — nội dung chữ thường
- Một đường kẻ ngang sau mỗi lượt trả lời của trợ lý

Nhãn để tiếng Việt và để chung chung. Không dùng tên hay email của chủ tài khoản:
PDF là thứ đem gửi cho người khác, không nên nhồi thông tin cá nhân vào.

Cố tình **không** in URL của đoạn chat dưới tiêu đề. Gemini in URL của nó vì link
đó mở được; còn `/chat/<uuid>` của NovaChat thì người nhận không mở được — nó đòi
đăng nhập và thuộc về chủ tài khoản. Ngày có ích hơn.

## Font

`@react-pdf/renderer` nhúng font vào file PDF, không dùng font hệ thống. Không có
font phủ tiếng Việt thì `ệ`, `ỉ`, `Đ` ra ô vuông — đúng lỗi đã gặp khi làm ảnh
Open Graph.

Màn hình dùng Geist qua `next/font/google`, tải lúc build nên không có file `.ttf`
để lấy. Bản PDF vì vậy kèm theo repo font **Noto Sans**, chọn vì nó phủ đầy đủ
dấu tiếng Việt và có giấy phép cho phép đóng gói lại.

Bốn file static (thường, đậm, nghiêng, đậm nghiêng), tổng khoảng 2.5MB. Phải là
bản static chứ không phải variable: bản variable đã được thử và react-pdf vẽ ra
instance mặc định thay vì đọc trục weight, nên chữ đậm ra y hệt chữ thường. Lấy
từ repo của chính dự án Noto, vì `google/fonts` chỉ còn phát hành bản variable. **Chữ trong PDF sẽ không giống hệt trên màn hình.** Với một tài
liệu thì chấp nhận được, và đã được nêu rõ với chủ dự án trước khi chốt.

## Bốn chỗ xuống cấp, đã biết và chấp nhận

1. **Chỉ JPEG và PNG hiện được thành ảnh.** `@react-pdf/renderer` chỉ render hai
   định dạng đó, trong khi `ACCEPTED_FILE_TYPES` cho phép bảy loại:
   `image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `text/plain`,
   `text/markdown`, `text/csv`. Năm loại còn lại — kể cả webp — phải được thay
   bằng một dòng chữ nêu tên tệp, dạng
   `[Tệp đính kèm không hiển thị được trong PDF: <tên tệp>]`.
   Tuyệt đối không được để một tệp lạ làm hỏng cả file PDF.
2. **Bảng dựng tay** bằng flexbox của react-pdf. Được, nhưng lắt nhắt và không
   bằng bảng HTML.
3. **Khối code không có tô màu.** Bộ tô màu tự viết của project là component React
   cho DOM, không dùng lại được ở đây. Khối code là chữ monospace trên nền xám —
   giống đúng bản in của Gemini.
4. **Ảnh nặng.** `renderToBuffer` giữ cả file trong bộ nhớ. Giới hạn hiện tại cho
   phép 5MB/tệp, 10 tệp và 15MB mỗi tin nhắn (`attachments.ts`), nên một đoạn chat
   dài có thể vượt xa mức đó khi cộng dồn. Ngưỡng chốt: **tổng 10MB ảnh nhúng cho
   mỗi PDF**. Chạm ngưỡng thì mọi ảnh sau đó được thay bằng
   `[Ảnh bị bỏ qua vì PDF đã đạt giới hạn dung lượng: <tên tệp>]`, và phần chữ vẫn
   đủ nguyên. Thà ra một PDF thiếu ảnh còn hơn một request chết không rõ lý do.

## Tên file

Ghép từ tên đoạn chat và ngày. Tên đoạn chat là tiếng Việt có dấu, mà header HTTP
chỉ an toàn với ASCII — nên phải dùng dạng `filename*=UTF-8''...` theo RFC 5987,
kèm một `filename=` ASCII đã bỏ dấu để trình duyệt cũ vẫn tải được.

## Xác minh

Project chưa có test tự động, nên từng bước kiểm thủ công:

1. Tải PDF từ một đoạn chat có bảng, khối code, danh sách lồng nhau, ảnh và chữ
   tiếng Việt đủ dấu.
2. Mở file: chữ **bôi đen copy được** (không phải ảnh chụp), dấu tiếng Việt đúng.
3. Đoạn chat dài tràn nhiều trang: không có lượt nào bị cắt giữa chừng một cách khó đọc.
4. Đoạn chat có tệp đính kèm KHÔNG phải JPEG hay PNG (webp, hoặc một tệp `.txt`,
   `.csv`, `.pdf`): file PDF vẫn ra bình thường, chỗ đó là dòng ghi chú nêu tên tệp.
5. Đổi `chatId` trên URL sang đoạn chat của tài khoản khác: phải bị từ chối.
6. `npm run lint` không thêm vấn đề, `npm run build` vẫn qua.

Mục 5 là mục quan trọng nhất và không được bỏ qua.

## Ngoài phạm vi (có chủ ý)

- **Stylesheet in.** Đã bị thay bằng phương án tải thẳng, xem phần đầu.
- **Chia sẻ cuộc trò chuyện và xuất Google Docs.** Hai project riêng.
- **Tô màu cú pháp trong PDF.**
- **Chặn tải khi AI đang trả lời.** In giữa chừng ra câu trả lời dở, nhưng đó là
  đúng — bạn tải cái đang có.
- **Tải hàng loạt nhiều đoạn chat.**
