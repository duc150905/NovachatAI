# NovaChat: toàn bộ chức năng

Cập nhật ngày 25/12/2026, viết từ code.

Dấu 🆕 là phần mới thêm từ ngày 16/12/2026. Tất cả đã merge vào `main`:

| Ngày | Thêm gì | PR |
|---|---|---|
| 16/12 | Giới hạn lượt Nova, tìm web, độ dài tin nhắn, 50 MB tệp mỗi người. Chặn giả IP và chuyển hướng ra ngoài | [#80](https://github.com/duc150905/NovachatAI/pull/80), [#81](https://github.com/duc150905/NovachatAI/pull/81) |
| 17/12 | Sửa tin nhắn không để sót tin cũ. Gửi đủ tệp cho AI, giữ Nova trong giới hạn ngữ cảnh, đọc PDF dạng slide | [#82](https://github.com/duc150905/NovachatAI/pull/82), [#83](https://github.com/duc150905/NovachatAI/pull/83), [#84](https://github.com/duc150905/NovachatAI/pull/84), [#85](https://github.com/duc150905/NovachatAI/pull/85), [#86](https://github.com/duc150905/NovachatAI/pull/86) |
| 21/12 | Tự đóng gói Docker image, HTTPS cho Nginx, script cài máy chủ. Sửa robots.txt cho trang chia sẻ, màu thanh bên và nút. Tài liệu đường đi | [#87](https://github.com/duc150905/NovachatAI/pull/87), [#88](https://github.com/duc150905/NovachatAI/pull/88), [#89](https://github.com/duc150905/NovachatAI/pull/89), [#90](https://github.com/duc150905/NovachatAI/pull/90), [#91](https://github.com/duc150905/NovachatAI/pull/91), [#92](https://github.com/duc150905/NovachatAI/pull/92), [#93](https://github.com/duc150905/NovachatAI/pull/93), [#94](https://github.com/duc150905/NovachatAI/pull/94) |
| 22/12 | Chống dò mật khẩu, tự deploy khi merge | [#95](https://github.com/duc150905/NovachatAI/pull/95), [#96](https://github.com/duc150905/NovachatAI/pull/96) |
| 23/12 | Đếm token, nút Dừng dừng thật, xử lý GPU đứt giữa câu | [#97](https://github.com/duc150905/NovachatAI/pull/97), [#98](https://github.com/duc150905/NovachatAI/pull/98) |
| 23/12 | Bộ chấm điểm model và RAG cho Nova | [#99](https://github.com/duc150905/NovachatAI/pull/99), [#100](https://github.com/duc150905/NovachatAI/pull/100), [#101](https://github.com/duc150905/NovachatAI/pull/101) |
| 24/12 | Báo khi chưa đọc hết tệp, nêu đúng trang hơn. RAG cho Gemini | [#102](https://github.com/duc150905/NovachatAI/pull/102), [#103](https://github.com/duc150905/NovachatAI/pull/103) |
| 25/12 | Thông báo hết lượt nói đủ các mức, nằm ngay trên ô nhập | [#105](https://github.com/duc150905/NovachatAI/pull/105) |

Muốn biết mỗi nút bấm gọi vào route hay server action nào, xem [duong-di.md](duong-di.md).

## Mục lục

1. [Nên đọc code theo thứ tự nào](#1-nên-đọc-code-theo-thứ-tự-nào)
2. [Đường đi của một tin nhắn](#2-đường-đi-của-một-tin-nhắn)
3. [Tài khoản](#3-tài-khoản)
4. [Chat với AI](#4-chat-với-ai)
5. [Tệp đính kèm](#5-tệp-đính-kèm)
6. [Quản lý, chia sẻ, xuất](#6-quản-lý-chia-sẻ-xuất)
7. [Phân trang](#7-phân-trang)
8. [Tất cả giới hạn](#8-tất-cả-giới-hạn)
9. [Chống tấn công](#9-chống-tấn-công)
10. [Giao diện và vận hành](#10-giao-diện-và-vận-hành)
11. [Cơ sở dữ liệu](#11-cơ-sở-dữ-liệu)
12. [Những chỗ còn thiếu](#12-những-chỗ-còn-thiếu)

## 1. Nên đọc code theo thứ tự nào

1. [api/chat/route.ts](../src/app/api/chat/route.ts): đi theo một tin nhắn từ lúc gửi tới lúc lưu.
   Đọc cùng mục 2 bên dưới.
2. [rate-limit.ts](../src/lib/rate-limit.ts): cách đếm lượt và lý do tách riêng từng bậc.
3. [schema.ts](../src/db/schema.ts) và
   [0006_rls_policies.sql](../supabase/migrations/0006_rls_policies.sql): dữ liệu nằm đâu, ai được đọc.
4. [app.conf](../deploy/nginx/shared/app.conf) và [https.conf](../deploy/nginx/https.conf): lớp đứng
   trước app, cần hiểu trước khi lên VPS.

Mỗi tính năng đều có test trong thư mục [tests](../tests). Đọc tên các bài test là cách nhanh nhất
để biết một phần code phải làm đúng những gì.

## 2. Đường đi của một tin nhắn

Các bước chạy lần lượt trong [api/chat/route.ts](../src/app/api/chat/route.ts):

1. 🆕 Kiểm tra dữ liệu gửi lên. Thiếu hoặc hỏng thì trả 400, không ghi vào bảng lỗi.
2. Kiểm tra đã đăng nhập chưa. Chưa thì trả lỗi 401.
3. 🆕 Kiểm tra độ dài tin nhắn. Quá 20.000 ký tự thì trả 413.
4. Kiểm tra đoạn chat có phải của người này không. Không phải thì trả 404.
5. Kiểm tra và trừ lượt. Hết lượt thì trả 429.
6. Chọn model còn dùng được trong bậc, bỏ qua model đang tạm nghỉ.
7. Loại tệp có địa chỉ lạ, kiểm tra tổng dung lượng.
8. Nếu là sửa tin hoặc tạo lại câu trả lời thì xoá các tin phía sau.
9. Lưu tin nhắn của người dùng. Từ đây đóng tab cũng không mất câu hỏi.
10. Nếu câu hỏi cần thông tin mới thì tìm web, 🆕 miễn là còn lượt tìm.
11. Nếu dùng Nova thì chờ GPU khởi động. GPU không dậy được thì chuyển sang bậc Nhanh.
12. Cắt bớt lịch sử, tải nội dung tệp, chuyển sang dạng AI đọc được. 🆕 Tệp dài thì tìm các đoạn hợp với
    câu hỏi và chỉ gửi các đoạn đó (RAG, xem mục 5).
13. Gọi AI, gửi chữ về trình duyệt từng đoạn. 🆕 Bấm Dừng hoặc đóng tab thì AI dừng thật.
14. Lưu câu trả lời, đặt tiêu đề nếu đoạn chat chưa có tên. 🆕 Ghi số token đã tốn của từng lần gọi AI.
15. 🆕 Với Gemini và tệp dài chỉ có chữ, chưa chuẩn bị: sau khi trả lời xong, app cắt tệp và tạo vector ngầm cho các
    câu sau.

## 3. Tài khoản

- Đăng ký, đăng nhập bằng email hoặc Google. Mật khẩu tối thiểu 6 ký tự, có email xác nhận.
- Quên mật khẩu, đặt lại mật khẩu. Đổi mật khẩu phải nhập đúng mật khẩu cũ.
- Đăng xuất, xoá tài khoản, xoá toàn bộ đoạn chat.
- Lời dặn riêng cho AI, tối đa 2.000 ký tự, áp dụng cho mọi đoạn chat.

Code: [(auth)/actions.ts](<../src/app/(auth)/actions.ts>),
[auth/callback/route.ts](../src/app/auth/callback/route.ts),
[account-settings.tsx](../src/components/account/account-settings.tsx)

## 4. Chat với AI

| Bậc | Model chính | Dự phòng |
|---|---|---|
| Nhanh | Gemini 3.5 Flash Lite | Gemini 3.1 Flash Lite |
| Thông minh | Gemini 3.6 Flash | Gemini 3 Flash Preview |
| Nova | Qwen3 14B (GPU thuê) | Bậc Nhanh |
| Nova Code | Qwen2.5 Coder 14B (GPU thuê) | Bậc Nhanh |

- Chữ hiện dần, có tên model dưới câu trả lời.
- 🆕 Dừng giữa chừng thì model dừng thật, GPU rảnh ngay cho người khác. Trước đây chữ chỉ ngừng hiện
  trên màn hình, còn model vẫn viết tiếp tới hết.
- Sửa tin đã gửi, tạo lại câu trả lời, sao chép.
- Thích hoặc không thích, kèm lý do.
- AI tự đặt tiêu đề đoạn chat.
- Hiển thị Markdown, bảng, công thức toán, code có màu và nút copy.
- Nhập giọng nói tiếng Việt (Chrome, Edge).
- Tìm web bằng Tavily: tự nhận ra câu cần tra cứu, hiện nguồn dưới câu trả lời.
- Nova và Nova Code tự chuyển sang Qwen3 VL 8B khi có ảnh.
- Nova Code chuyển sang Qwen3 14B khi có kết quả tìm web.
- 🆕 Tin dài gửi từ màn hình chào không còn lỗi 431.

Code: [models.ts](../src/lib/models.ts), [model-provider.ts](../src/lib/model-provider.ts),
[model-wakeup.ts](../src/lib/model-wakeup.ts), [web-search.ts](../src/lib/web-search.ts),
[needs-web-search.ts](../src/lib/needs-web-search.ts), [system-prompt.ts](../src/lib/system-prompt.ts)

## 5. Tệp đính kèm

- Nhận JPG, PNG, WebP, PDF, Word (.docx), TXT, MD, CSV.
- Chọn tệp, kéo thả hoặc dán ảnh. Xem ảnh phóng to tới 5 lần.
- Xem danh sách tệp của từng đoạn chat.
- 🆕 Hỏi được mọi trang của tệp dài với Nova và Nova Code (RAG): app tìm 8 đoạn hợp với câu hỏi nhất
  rồi gửi kèm số trang. Câu "tóm tắt cả tệp" vẫn chỉ đọc phần đầu, và app tự ghi ở đầu câu trả lời là đã đọc tới trang mấy.
  "Đoạn" dài khoảng 900 ký tự. App tìm bằng hai cách rồi gộp lại: gần nghĩa (vector) và trùng từ khoá.
- 🆕 Với Gemini, câu đầu về một tệp dài đọc cả tệp, rồi app chuẩn bị ngầm vài phút. Các câu sau chỉ gửi
  các đoạn liên quan: nhanh hơn, ít token hơn, có số trang. Tệp có hình, câu hỏi về hình hay bảng, câu
  "tóm tắt" vẫn đọc cả tệp. Muốn chắc chắn thì viết thêm "đọc cả tệp" vào câu hỏi.
- Trình duyệt tải tệp thẳng lên Supabase, không đi qua server của app.
- Word được server bóc chữ và ảnh ra trước khi gửi cho AI.
- Với Nova, PDF được bóc chữ và chụp lại tối đa 4 trang có hình. 🆕 Slide có ảnh nền ở mọi trang thì không chụp trang nào, trừ khi hỏi về hình ở một trang cụ thể.
- 🆕 Trong lúc chờ câu trả lời về một tệp, cạnh ba dấu chấm có dòng chữ nói app đang đọc tệp.

Code: [attachments.ts](../src/lib/attachments.ts),
[upload-attachment.ts](../src/lib/upload-attachment.ts),
[attachment-bytes.ts](../src/lib/attachment-bytes.ts), [docx-text.ts](../src/lib/docx-text.ts),
[pdf-text.ts](../src/lib/pdf-text.ts). Phần RAG: [rag/turn.ts](../src/lib/rag/turn.ts) quyết định gửi gì,
[rag/store.ts](../src/lib/rag/store.ts) lưu và tìm đoạn,
[rag/background.ts](../src/lib/rag/background.ts) chuẩn bị ngầm cho Gemini

## 6. Quản lý, chia sẻ, xuất

- Tạo, đổi tên, ghim, xoá đoạn chat.
- Tìm theo tiêu đề và nội dung, tối đa 30 kết quả.
- Link công khai là bản chụp cố định: chat tiếp thì link cũ không đổi. Xoá được từng link hoặc tất cả.
- Xuất PDF, Word, Markdown, tối đa 500 tin nhắn.

Code: [chat/actions.ts](../src/app/chat/actions.ts),
[share-actions.ts](../src/app/chat/share-actions.ts),
[share/[shareId]/page.tsx](<../src/app/share/[shareId]/page.tsx>),
[lib/pdf](../src/lib/pdf), [lib/docx](../src/lib/docx)

## 7. Phân trang

| Chỗ | Mỗi lần tải | Cách tải |
|---|---|---|
| Danh sách đoạn chat | 40 (trần 100) | Cuộn xuống tự tải |
| Tin nhắn | 200 | Cuộn lên tự tải, có nút tải toàn bộ |
| Trang Phản hồi | 100 mục mới nhất | Không có trang sau |
| Trang Lỗi | 200 nhóm mới nhất | Không có trang sau |

Danh sách đoạn chat dùng **con trỏ** (nhớ mục cuối đã tải) thay vì số trang. Nhờ vậy có đoạn chat
mới chen vào đầu danh sách cũng không bị lặp hay sót mục.

Code: [chat-paging.ts](../src/lib/chat-paging.ts),
[use-older-messages.ts](../src/hooks/use-older-messages.ts)

## 8. Tất cả giới hạn

### Lượt gọi AI

| | Nhanh | Thông minh | 🆕 Nova + Nova Code |
|---|---|---|---|
| Mỗi người/phút | Không có | Không có | 6 |
| Mỗi người/ngày | 90 | 5 | 100.000 token quy đổi |
| Chủ app/ngày | 100 | 15 | 100.000 token quy đổi |
| Toàn app/giờ | 200 | 12 | Không có |
| Toàn app/ngày | 800 | 20 | Không có |

- Nova và Nova Code dùng chung một mức vì chạy trên cùng một GPU.
- 🆕 Nova tính bằng token chứ không bằng lượt: **token đọc mới + 10 × token viết**, vì viết tốn GPU hơn
  nhiều. Phần Nova còn nhớ từ câu trước thì không trừ. Được khoảng 20 tới 30 câu trở lên mỗi ngày.
- 🆕 GPU tắt sau 5 phút không ai hỏi, lúc đó Nova quên và câu sau phải đọc lại cả tệp.
- 🆕 Không trừ: đặt tên đoạn chat, tạo vector cho tệp, lượt đã chuyển sang Gemini. Câu đang trả lời
  không bao giờ bị cắt vì hết token.
- 🆕 Phần còn lại hiện trong bảng chọn model và trang Tài khoản, tính bằng phần trăm. Mã:
  [nova-quota.ts](../src/lib/nova-quota.ts),
  [nova-usage-bar.tsx](../src/components/nova-usage-bar.tsx)
- Với Gemini, đặt tiêu đề cũng tốn 1 lượt Nhanh.
- Một ngày tính theo giờ Thái Bình Dương, khớp với lúc Google reset hạn mức. Ở Việt Nam lượt mới mở
  lại lúc 15:00, mùa hè là 14:00.
- 🆕 Hết lượt thì thông báo hiện ngay trên ô nhập, nêu đủ những mức đã hết và chỉ mời sang mức còn
  lượt. Đổi mức xong bấm **Thử lại** là gửi lại đúng câu vừa bị chặn. Hết tất cả thì ghi rõ giờ mở lại.
- 🆕 Chọn Nova mà GPU không khởi động được, lượt Nhanh cũng hết, thì thông báo nói cả hai chuyện.
- 🆕 Hết lượt không tính là lỗi nên không ghi vào trang Lỗi. Mã:
  [rate-limit-notice.ts](../src/lib/rate-limit-notice.ts),
  [chat-notice.tsx](../src/components/chat/chat-notice.tsx)

### Tìm web (tính chung cả 4 bậc)

| Giới hạn | Mức |
|---|---|
| 🆕 Mỗi người/ngày | 30 lần |
| 🆕 Toàn app/ngày | 100 credit |

Câu thường tốn 1 credit, câu cần tin trong ngày tốn 2. Gói miễn phí của Tavily có 1.000 credit mỗi
tháng. Hết lượt thì AI vẫn trả lời, chỉ là không tra cứu.

### Tin nhắn và tệp

| Giới hạn | Mức |
|---|---|
| 🆕 Mỗi tin nhắn | 20.000 ký tự |
| 🆕 Tổng chữ lịch sử gửi cho AI | 120.000 ký tự, với Nova là 20.000 |
| 🆕 Ngữ cảnh của Nova | 16.384 token cho cả lượt, chừa 2.000 cho câu trả lời. Tràn thì mất phần đầu prompt mà không báo lỗi |
| 🆕 Chữ trong tệp gửi cho Nova | Khoảng 35.000 ký tự (10.000 token) cho tất cả tệp, bảng số thì ít hơn. Tệp mới dài thì lịch sử cũ nhường chỗ, luôn giữ lượt ngay trước. Tệp dài hơn thì chỉ gửi các đoạn liên quan |
| 🆕 Ảnh gửi cho Nova | Khoảng 1.150 token mỗi ảnh, gần như không phụ thuộc kích thước. Chỉ ảnh trong 2 lượt gần nhất, số ảnh tuỳ phần token còn lại sau chữ, luôn ít nhất 1. Ảnh lớn hơn 1.280 px được thu nhỏ để trả lời nhanh hơn, không bớt token |
| 🆕 Trang PDF chụp thành ảnh cho Nova | Tối đa 4 trang, tính như ảnh |
| 🆕 Khi nào tìm đoạn thay vì gửi cả tệp | Các tệp của lượt cộng lại quá 10.000 token (khoảng 16 trang chữ dày). Gửi 8 đoạn, mỗi tệp chuẩn bị tối đa 600 đoạn |
| 🆕 Chuẩn bị tệp dài cho Gemini | 450 đoạn mỗi người mỗi ngày, cả app 900 (khoảng 3 đoạn mỗi trang chữ). Hết thì Gemini đọc cả tệp như thường |
| Số tin lịch sử gửi cho AI | Khoảng 30 tin gần nhất |
| 🆕 Tệp cũ gửi lại cho AI | 4 MB riêng, không tính tệp của tin vừa gửi. Cũ + mới tối đa 15 MB |
| Tệp mỗi tin nhắn | 10 tệp, 5 MB/tệp, tổng 15 MB |
| 🆕 Tệp mỗi người | 50 MB trong 24 giờ gần nhất |

Mức 50 MB tính cuốn chiếu. Tệp cũ hơn 24 giờ không tính nữa nhưng vẫn được giữ nguyên.

Các mức **MB** giới hạn dung lượng tải lên và tải về, áp dụng cho mọi model. Gemini nhận tệp gốc
(hoặc các đoạn liên quan) nên chỉ cần qua lớp này. Các mức **token** trong bảng, trừ hai dòng về tìm đoạn, chỉ dành cho Nova và tính chung cho cả lượt, không tính
riêng từng tệp: chữ trong tệp dùng ngân sách 10.000 token, ảnh dùng phần token còn lại. Mã:
[local-context.ts](../src/lib/local-context.ts).

### Hạ tầng

| Giới hạn | Mức |
|---|---|
| Nginx, chat | 12 lượt/phút mỗi IP, dồn thêm được 6 |
| Nginx, phần còn lại | 20 request/giây mỗi IP, dồn thêm được 60 |
| Nginx, kích thước gửi lên | 20 MB |
| Báo lỗi ẩn danh | 20 lần/giờ mỗi IP |
| GPU | 1 máy, 2 câu cùng lúc, tự tắt khi rảnh |

Giới hạn của Nginx chỉ có tác dụng khi chạy app bằng Docker.

### Model bị lỗi thì tạm nghỉ bao lâu

| Lỗi từ Gemini | Thời gian nghỉ |
|---|---|
| Gọi quá nhanh | Theo thời gian Google báo |
| Quá tải | 15 phút |
| Hết lượt trong ngày | Tới lúc Google reset |
| Model không còn tồn tại | 24 giờ |

### Đổi các giới hạn ở đâu

Số lượt, số lần tìm web và số đoạn chuẩn bị cho Gemini đổi bằng biến môi trường, không cần sửa code. Danh sách nằm trong
[.env.example](../.env.example), phần `RATE_LIMIT_...`. Độ dài tin nhắn nằm trong
[message-limits.ts](../src/lib/message-limits.ts). Mức 50 MB nằm trong
[supabase-storage-setup.sql](supabase-storage-setup.sql), sửa xong phải chạy lại trên Supabase.

Code: [rate-limit.ts](../src/lib/rate-limit.ts), [model-cooldown.ts](../src/lib/model-cooldown.ts),
[history-window.ts](../src/lib/history-window.ts), [http.conf](../deploy/nginx/shared/http.conf),
[app.conf](../deploy/nginx/shared/app.conf)

## 9. Chống tấn công

| Kiểu tấn công | Cách chặn |
|---|---|
| Xem trộm dữ liệu người khác | Kiểm tra chủ sở hữu trong code, thêm RLS ở database |
| Xem trộm tệp | Kho riêng tư, link tạm sống 60 giây |
| SQL injection | Truy vấn có tham số |
| XSS (chèn mã vào trang) | Không hiển thị HTML thô từ AI |
| CSRF (trang khác gửi lệnh thay bạn) | Next.js so địa chỉ gửi với địa chỉ server |
| Nhúng trang vào web khác | CSP và `X-Frame-Options` |
| Bắt server tải địa chỉ nội bộ (SSRF) | Không nhận địa chỉ tệp lạ từ trình duyệt |
| Lệnh độc cài trong trang web | Đánh dấu là không đáng tin, AI không có công cụ để bị lợi dụng |
| Dò email qua quên mật khẩu | Luôn trả cùng một câu |
| 🆕 Dò mật khẩu | Mỗi IP 20 lần, mỗi email 10 lần trong 15 phút |
| Gửi dữ liệu nhỏ giọt để giữ kết nối | Nginx ngắt sau 15 giây không nhận thêm dữ liệu |
| Lộ khoá trong log | Tự che khoá, token, mật khẩu |
| Dò trang quản trị | Người lạ chỉ thấy 404 |
| 🆕 Gửi dồn để vượt giới hạn mỗi phút của Nova và tìm web | Kiểm tra và cộng trong một câu SQL |
| 🆕 Giả IP | Nginx ghi đè bằng IP thật |
| 🆕 Chuyển hướng ra trang lạ sau đăng nhập | Chỉ nhận đường dẫn nội bộ |
| 🆕 Ghi đè tệp cũ để né mức 50 MB | Gỡ quyền ghi đè trong Supabase |

Cách chặn lệnh độc trong trang web chỉ giảm rủi ro, không loại bỏ hoàn toàn.

Code: [next.config.ts](../next.config.ts), [proxy.ts](../src/proxy.ts),
[request-origin.ts](../src/lib/request-origin.ts), [storage-paths.ts](../src/lib/storage-paths.ts),
[auth-attempt-gate.ts](../src/lib/auth-attempt-gate.ts),
[supabase-storage-setup.sql](supabase-storage-setup.sql)

## 10. Giao diện và vận hành

- Sáng/tối. Bố cục riêng cho máy tính, tablet, điện thoại. Cài lên điện thoại được.
- Phím tắt: Ctrl+K để tìm, Ctrl+Shift+O để tạo chat mới.
- Trang chủ giới thiệu, sitemap, robots, ảnh xem trước khi dán link.
- Chủ app có trang Phản hồi và trang Lỗi. Lỗi giống nhau được gom lại, giữ 30 ngày.
- 🆕 GPU mất kết nối giữa câu thì giữ phần chữ đã có, báo lỗi kèm nút Thử lại và ghi vào trang Lỗi.
  Câu sau app hỏi thăm GPU trước, GPU chết thì chuyển sang Gemini.
- 🆕 Chủ app có trang Token: số token đã tốn hôm nay, 7 ngày, 30 ngày, theo model và theo người dùng.
  Đếm cả 4 bậc, lượt đặt tiêu đề và lượt tạo vector cho RAG. Câu bị dừng giữa chừng thì số token là ước tính. Hạn mức của Nova
  cộng từ chính bảng này.
- 🆕 Bộ chấm điểm model trên tài liệu dài: 50 câu hỏi, 4 tài liệu mẫu, chạy bằng tay. Nova
  được 22/40 khi chỉ đọc phần đầu tệp, 37/40 khi có RAG. Gemini được 40/40 khi đọc cả tệp, 39/40 khi có RAG. Chi tiết:
  [danh-gia-rag.md](danh-gia-rag.md).
- CI chạy lint, kiểm tra kiểu, test, build cho mỗi PR.
- 🆕 Merge vào `main` và CI xanh thì GitHub tự đóng gói Docker image cho cả chip ARM lẫn chip thường,
  chạy thử, rồi cất lên GHCR (kho image của GitHub). Máy chủ chỉ tải về chạy, không phải build.
- Docker + Nginx cho web, Modal cho GPU.
- 🆕 Bản cho máy chủ có HTTPS: Nginx tự xin chứng chỉ Let's Encrypt và tự gia hạn, vào bằng http thì
  chuyển sang https, gọi bằng IP hay tên miền lạ thì bị cắt. Chưa chạy trên máy chủ thật.
- 🆕 Script cài máy chủ mới, chạy một lệnh trên Ubuntu trống: cài Docker, tự vá lỗi bảo mật, thêm swap
  cho máy ít RAM, tạo người dùng `deploy`, SSH chỉ nhận khoá, tường lửa chỉ mở cổng 22, 80, 443.
- 🆕 Tự deploy: merge vào `main` thì sau khi có image, GitHub báo máy chủ chạy bản mới. Bản mới hỏng
  (Nginx không trả lời đúng) thì tự quay về bản trước. Khoá GitHub dùng chỉ chạy được đúng script
  deploy, không mở được shell. Chưa có máy chủ thì bước này tự bỏ qua. Các bước cài lần đầu:
  [deploy-lan-dau.md](deploy-lan-dau.md).

Code: [ci.yml](../.github/workflows/ci.yml), [image.yml](../.github/workflows/image.yml),
[smoke-test.sh](../deploy/smoke-test.sh), [Dockerfile](../Dockerfile),
[compose.yml](../deploy/compose.yml), [compose.prod.yml](../deploy/compose.prod.yml),
[https.conf](../deploy/nginx/https.conf), [acme.conf](../deploy/nginx/acme.conf),
[setup-server.sh](../deploy/setup-server.sh), [deploy.sh](../deploy/deploy.sh), [ollama_app.py](../deploy/modal/ollama_app.py),
[error-log.ts](../src/lib/error-log.ts), [token-count.ts](../src/lib/token-count.ts),
[token-usage.ts](../src/lib/token-usage.ts)

## 11. Cơ sở dữ liệu

| Bảng | Chứa gì |
|---|---|
| `chats` | Đoạn chat: chủ, tiêu đề, có ghim không |
| `messages` | Tin nhắn, tệp đính kèm, nguồn web, đánh giá, tên model |
| `shared_chats` | Bản chụp của các đoạn chat đã chia sẻ |
| `user_settings` | Lời dặn riêng |
| `usage_counters` | Bộ đếm lượt của mọi giới hạn |
| `model_cooldowns` | Model nào đang tạm nghỉ, tới khi nào |
| `error_log` | Lỗi của app |
| 🆕 `token_usage` | Token đã tốn, mỗi lần gọi AI một hàng |
| 🆕 `documents` | Tệp dài đã chuẩn bị xong cho RAG |
| 🆕 `document_chunks` | Từng đoạn chữ của tệp, kèm số trang và vector |

Sáu bảng cuối là bảng hệ thống: người dùng không đọc hay ghi trực tiếp được. Hai bảng của RAG chỉ là bản
lưu tạm, mất thì app tạo lại được từ tệp gốc. Tệp đính kèm nằm trong
Supabase Storage, bảng `messages` chỉ giữ đường dẫn.

Code: [schema.ts](../src/db/schema.ts), [migrations](../supabase/migrations)

## 12. Những chỗ còn thiếu

- **Máy chủ thật**: cấu hình HTTPS đã viết và diễn tập, chưa có VPS để chạy.
- **CAPTCHA và mức toàn app cho Nova**: cần khi mở cho người lạ, vì tạo nhiều tài khoản là né được
  giới hạn mỗi người.
- **Giới hạn số lần** xuất PDF/Word, tạo đoạn chat, tạo link.
- **Tách Supabase**: hiện dùng chung một project cho cả thử nghiệm lẫn chạy thật.
- **Sao lưu database và cảnh báo khi app sập.**
- **CSP chặn script lạ, xác thực 2 lớp**: để sau được.
- **RAG có thể tìm sót đoạn**: khi đó AI nói không thấy dù tệp có. Với Gemini thì viết "đọc cả tệp". Biểu đồ
  vẽ bằng nét (Excel xuất ra) không được nhận ra là hình.
- **Credit và thanh toán thử**: là các bước tiếp theo, giờ mới có hạn mức miễn phí cho Nova.
- **Mức 50 MB không tuyệt đối**: tệp cuối có thể vượt 5 MB, tải song song thì vượt thêm vài tệp.
