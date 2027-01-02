# NovaChat: chức năng và kiến trúc

Cập nhật ngày 02/01/2027, viết từ code. Tài liệu này mô tả những gì hệ thống **đang có**, không kể lịch
sử thay đổi. Riêng mục 19 viết để học: giải thích kỹ năm phần mới nhất. Muốn biết mỗi nút bấm gọi vào route hay server action nào, xem [duong-di.md](duong-di.md).

## Mục lục

**Kiến trúc**

1. [Hệ thống gồm những phần nào](#1-hệ-thống-gồm-những-phần-nào)
2. [Code được chia ra sao](#2-code-được-chia-ra-sao)
3. [Đường đi của một tin nhắn](#3-đường-đi-của-một-tin-nhắn)
4. [Dữ liệu nằm ở đâu](#4-dữ-liệu-nằm-ở-đâu)

**Chức năng**

5. [Tài khoản](#5-tài-khoản)
6. [Chat với AI](#6-chat-với-ai)
7. [Tìm web](#7-tìm-web)
8. [Tệp đính kèm](#8-tệp-đính-kèm)
9. [Hỏi đáp trên tệp dài (RAG)](#9-hỏi-đáp-trên-tệp-dài-rag)
10. [Quản lý, chia sẻ, xuất tệp](#10-quản-lý-chia-sẻ-xuất-tệp)
11. [Giao diện](#11-giao-diện)
12. [Trang của chủ app](#12-trang-của-chủ-app)

**Giới hạn, bảo mật, vận hành**

13. [Tất cả giới hạn](#13-tất-cả-giới-hạn)
14. [Bảo mật](#14-bảo-mật)
15. [Xử lý khi có lỗi](#15-xử-lý-khi-có-lỗi)
16. [Kiểm thử, đóng gói, deploy](#16-kiểm-thử-đóng-gói-deploy)
17. [Những chỗ còn thiếu](#17-những-chỗ-còn-thiếu)
18. [Nên đọc code theo thứ tự nào](#18-nên-đọc-code-theo-thứ-tự-nào)
19. [Nghiên cứu sâu: năm phần làm ngày 02/01/2027](#19-nghiên-cứu-sâu-năm-phần-làm-ngày-02012027)

---

# Kiến trúc

## 1. Hệ thống gồm những phần nào

```
                         ┌──────────────── Trình duyệt ────────────────┐
                         │                                             │
              trang, chat, nút bấm                          tải tệp lên thẳng
                         │                                             │
                         ▼                                             ▼
                 Nginx (khi tự host)                           Supabase Storage
                 HTTPS, chặn gửi dồn                           kho tệp riêng tư
                         │                                             ▲
                         ▼                                             │
                 Next.js (app NovaChat) ── đọc tệp để đưa cho AI ──────┘
                         │
     ┌───────────────┬───┴───────────┬────────────────────┐
     ▼               ▼               ▼                    ▼
 Supabase        Gemini API      GPU trên Modal        Tavily
 Auth +          Nhanh,          Ollama chạy Nova,     tìm web
 Postgres        Thông minh      Nova Code
```

| Phần | Dùng gì | Lo việc gì |
|---|---|---|
| Web | Next.js 16, React 19, Tailwind CSS 4 | Giao diện và toàn bộ phần server, chung một project |
| Đăng nhập | Supabase Auth | Tài khoản, phiên đăng nhập, Google. Email xác nhận gửi qua Resend |
| Database | Supabase Postgres + pgvector, đọc ghi bằng Drizzle | Đoạn chat, tin nhắn, bộ đếm, vector của tệp |
| Kho tệp | Supabase Storage | Tệp đính kèm |
| AI của Google | Gemini qua Vercel AI SDK | Bậc Nhanh, Thông minh, tạo vector cho tệp dài |
| AI tự host | Ollama trên GPU T4 thuê của Modal | Bậc Nova, Nova Code, đọc ảnh, tạo vector |
| Tìm web | Tavily | Thông tin mới: giá, tin tức, thời tiết |
| Lớp ngoài | Nginx + Docker | HTTPS, giới hạn theo IP, chuyển request vào app |
| Tự động hoá | GitHub Actions + GHCR | Kiểm tra code, đóng gói image, deploy |

Hai ý quan trọng:

- **Không có server backend riêng.** Trang, API và phần gọi database đều nằm trong Next.js.
- **GPU chỉ bật khi có người hỏi.** Tắt sau 5 phút rảnh để đỡ tốn tiền, đổi lại lượt đầu phải chờ
  khoảng 30 giây.

## 2. Code được chia ra sao

| Thư mục | Chứa gì |
|---|---|
| [src/app](../src/app) | Trang, API route và server action |
| [src/components](../src/components) | Giao diện: chat, đăng nhập, tài khoản, trang chủ |
| [src/hooks](../src/hooks) | Logic dùng lại phía trình duyệt: gửi tin, phím tắt, tải tin cũ |
| [src/lib](../src/lib) | Phần xử lý chính: chọn model, giới hạn, tệp, tìm web, RAG, xuất tệp |
| [src/db](../src/db) | Kết nối database và định nghĩa bảng |
| [supabase/migrations](../supabase/migrations) | Từng bước thay đổi database, gồm cả quyền truy cập |
| [deploy](../deploy) | Docker, Nginx, script máy chủ, server GPU |
| [tests](../tests) | Test tự động |
| [eval](../eval) | Bộ chấm điểm model trên tài liệu dài |
| [scripts](../scripts) | Việc chạy tay: dọn tệp mồ côi, chuyển tệp cũ lên Storage, tạo icon |

Trình duyệt nói chuyện với server theo ba cách:

| Cách | Dùng cho | Ví dụ |
|---|---|---|
| **API route** | Thứ cần gửi dần hoặc trả về tệp | Chat, xuất PDF, xem ảnh |
| **Server action** | Gần như mọi nút bấm còn lại | Đăng nhập, đổi tên, ghim, chia sẻ |
| **Thẳng tới Supabase** | Tải tệp lên | Quyền ghi do Supabase kiểm tra |

[proxy.ts](../src/proxy.ts) chạy trước mỗi lần mở trang: làm mới phiên đăng nhập, đưa người chưa đăng
nhập về `/login`. API và trang chia sẻ không đi qua nó. API tự kiểm tra đăng nhập, còn trang chia sẻ
vốn công khai.

## 3. Đường đi của một tin nhắn

Các bước chạy lần lượt trong [api/chat/route.ts](../src/app/api/chat/route.ts):

1. Kiểm tra dữ liệu gửi lên. Thiếu hoặc hỏng thì trả 400.
2. Kiểm tra đã đăng nhập chưa. Chưa thì trả 401.
3. Kiểm tra độ dài tin nhắn. Quá 20.000 ký tự thì trả 413.
4. Kiểm tra đoạn chat có phải của người này không, lấy luôn lời dặn riêng. Không phải thì trả 404.
5. Kiểm tra hạn mức. Hết thì trả 429.
6. Chọn model còn dùng được trong bậc, bỏ qua model đang tạm nghỉ.
7. Loại tệp có địa chỉ lạ, kiểm tra tổng dung lượng.
8. Nếu là sửa tin hoặc tạo lại câu trả lời thì xoá các tin phía sau.
9. Lưu tin nhắn của người dùng. Từ đây đóng tab cũng không mất câu hỏi.
10. Nếu câu hỏi cần thông tin mới và còn lượt tìm thì bắt đầu tìm web, chạy song song với bước 11. Câu
    nối tiếp thì được viết lại cho đủ nghĩa trước khi tìm.
11. Nếu dùng Nova thì chờ GPU khởi động. GPU không dậy được thì cả lượt chuyển sang bậc Nhanh.
12. Cắt bớt lịch sử, tải nội dung tệp, chuyển sang dạng AI đọc được. Tệp dài thì có thể chỉ gửi các
    đoạn hợp với câu hỏi (mục 9).
13. Chốt model trả lời: có ảnh thì Nova đổi sang model đọc ảnh.
14. Gọi AI, gửi chữ về trình duyệt từng đoạn. Bấm Dừng hoặc đóng tab thì AI dừng thật.
15. Lưu câu trả lời, đặt tiêu đề nếu đoạn chat chưa có tên, ghi số token đã tốn.
16. Với Gemini và tệp dài chỉ có chữ: trả lời xong, app chuẩn bị tệp ngầm cho các câu sau.

## 4. Dữ liệu nằm ở đâu

| Bảng | Chứa gì | Ai được đụng tới |
|---|---|---|
| `chats` | Đoạn chat: chủ, tiêu đề, có ghim không | Chủ đoạn chat |
| `messages` | Tin nhắn, đường dẫn tệp, nguồn web, đánh giá, tên model | Chủ đoạn chat |
| `shared_chats` | Bản chụp của các đoạn chat đã chia sẻ | Chủ quản lý, ai có link thì xem được |
| `user_settings` | Lời dặn riêng | Chính người đó |
| `usage_counters` | Bộ đếm của các giới hạn theo lượt | Chỉ hệ thống |
| `model_cooldowns` | Model nào đang tạm nghỉ, tới khi nào | Chỉ hệ thống |
| `error_log` | Lỗi của app | Chỉ hệ thống, chủ app xem qua trang Lỗi |
| `token_usage` | Token đã tốn, mỗi lần gọi AI một hàng | Chỉ hệ thống, chủ app xem qua trang Token |
| `documents` | Tệp dài đã chuẩn bị xong cho RAG | Chỉ hệ thống |
| `document_chunks` | Từng đoạn chữ của tệp, kèm vector | Chỉ hệ thống |

- **Tệp không nằm trong database.** Tệp ở Supabase Storage, bảng `messages` chỉ giữ đường dẫn.
- **Xoá là xoá theo.** Xoá đoạn chat thì tin nhắn, link chia sẻ và phần RAG của nó mất theo, app dọn
  luôn tệp trong kho. Xoá tài khoản thì mất tất cả những thứ đó, chỉ còn số liệu token (không gắn với ai
  nữa) và nhật ký lỗi.
- **Hai bảng RAG chỉ là bản lưu tạm.** Mất thì app tạo lại được từ tệp gốc.
- **Phía trình duyệt** chỉ nhớ lựa chọn giao diện: sáng/tối, bậc model, thanh bên thu gọn hay không.

Code: [schema.ts](../src/db/schema.ts), [migrations](../supabase/migrations)

---

# Chức năng

## 5. Tài khoản

- Đăng ký, đăng nhập bằng email hoặc Google. Mật khẩu tối thiểu 6 ký tự.
- CAPTCHA (Cloudflare Turnstile) ở đăng nhập, đăng ký, quên và đổi mật khẩu. Chỉ có khi đã đặt khoá.
- Đăng ký bằng email thì có thư xác nhận. Bấm link trong thư, tab đang chờ cũng tự vào chat.
- Link trong thư mở ở máy nào cũng được. Link hỏng thì trang đăng nhập nói lý do.
- Xác thực 2 lớp, tự bật ở trang tài khoản: sau mật khẩu hoặc Google phải nhập thêm mã 6 số trên điện thoại.
  Mất cả điện thoại lẫn mã khoá thì nhờ chủ app gỡ trong Supabase dashboard.
- Quên mật khẩu, đặt lại qua email. Đổi mật khẩu phải nhập đúng mật khẩu cũ.
- Lời dặn riêng cho AI, tối đa 2.000 ký tự, áp dụng cho mọi đoạn chat.
- Xem hạn mức Nova còn lại trong trang Tài khoản.
- Đăng xuất, xoá toàn bộ đoạn chat, xoá tài khoản.

Code: [(auth)/actions.ts](<../src/app/(auth)/actions.ts>),
[auth/callback/route.ts](../src/app/auth/callback/route.ts) (Google),
[auth/confirm/route.ts](../src/app/auth/confirm/route.ts) (link trong thư),
[two-factor.ts](../src/lib/two-factor.ts) (xác thực 2 lớp),
[captcha.tsx](../src/components/auth/captcha.tsx) (CAPTCHA),
[account-settings.tsx](../src/components/account/account-settings.tsx)

## 6. Chat với AI

### Bốn bậc để chọn

| Bậc | Model chính | Khi không dùng được |
|---|---|---|
| Nhanh (mặc định) | Gemini 3.5 Flash Lite | Gemini 3.1 Flash Lite |
| Thông minh | Gemini 3.6 Flash | Gemini 3 Flash Preview |
| Nova | Qwen3 14B trên GPU riêng | Chuyển sang bậc Nhanh |
| Nova Code | Qwen2.5 Coder 14B trên GPU riêng | Chuyển sang bậc Nhanh |

- Bảng chọn chia hai nhóm: Gemini tính theo lượt, Nova tính theo phần trăm còn lại trong ngày. App nhớ
  bậc đã chọn.
- Nova và Nova Code tự đổi sang Qwen3 VL 8B khi 2 lượt gần nhất có ảnh.
- Nova Code đổi sang Qwen3 14B khi có kết quả tìm web, vì model này khó bị trang web đánh lừa hơn.
- Dưới câu trả lời luôn ghi đúng model đã trả lời.

### Trong lúc trò chuyện

- Chữ hiện dần. Đang chờ thì có dòng cho biết app đang khởi động GPU, tìm web hay đọc tệp.
- Dừng giữa chừng: model dừng thật, phần chữ đã có được giữ lại.
- Sửa tin đã gửi, tạo lại câu trả lời, sao chép.
- Thích hoặc không thích, kèm lý do.
- Hiển thị Markdown, bảng, công thức toán, code có màu và nút copy.
- Nhập giọng nói tiếng Việt (Chrome, Edge).
- AI tự đặt tiêu đề đoạn chat, không ghi đè tên người dùng đã đổi.

Code: [models.ts](../src/lib/models.ts), [model-provider.ts](../src/lib/model-provider.ts),
[model-wakeup.ts](../src/lib/model-wakeup.ts), [system-prompt.ts](../src/lib/system-prompt.ts),
[chat-client.tsx](../src/components/chat/chat-client.tsx),
[model-picker.tsx](../src/components/chat/model-picker.tsx)

## 7. Tìm web

- Dùng được ở cả 4 bậc. App tự nhận ra câu cần tra cứu bằng từ khoá (giá, tin tức, thời tiết...).
- Chỉ tìm khi câu hỏi dài tối đa 300 ký tự và không kèm tệp.
- Hiểu câu hỏi nối tiếp: vừa hỏi giá vàng hôm nay mà nhắn "còn hôm qua?" thì Gemini viết lại thành
  "giá vàng hôm qua" rồi mới tìm. Chỉ áp dụng cho câu tối đa 150 ký tự, khi 2 câu trả lời gần nhất có
  tìm web. Cả 4 bậc đều nhờ Gemini, nên đoạn trò chuyện gần đó được gửi cho Google kể cả khi dùng Nova.
- **Server tìm rồi đưa kết quả cho AI đọc**, AI không tự lên mạng được. Tối đa 5 kết quả mỗi câu.
- Câu cần tin trong ngày được tìm hai lần rồi gộp lại, ưu tiên bài mới.
- Nguồn hiện dưới câu trả lời, có cả ở trang chia sẻ và tệp xuất.
- Hết lượt tìm hoặc Tavily lỗi thì AI vẫn trả lời, và được dặn nói rõ là không tra cứu được.

Code: [web-search.ts](../src/lib/web-search.ts), [needs-web-search.ts](../src/lib/needs-web-search.ts),
[search-rewrite.ts](../src/lib/search-rewrite.ts)

## 8. Tệp đính kèm

- Nhận JPG, PNG, WebP, PDF, Word (.docx), TXT, MD, CSV.
- Chọn tệp, kéo thả hoặc dán ảnh. Xem ảnh phóng to tới 5 lần.
- Xem danh sách tệp của từng đoạn chat.
- Trình duyệt tải tệp thẳng lên Supabase, không đi qua server của app.

Mỗi loại AI nhận tệp theo một cách:

| Tệp | Gemini | Nova, Nova Code |
|---|---|---|
| Ảnh | Ảnh gốc | Ảnh thu nhỏ còn tối đa 1.280 px |
| PDF | Tệp gốc | Chữ của từng trang, kèm ảnh chụp tối đa 4 trang có hình hay biểu đồ |
| Word | Chữ và ảnh bóc ra từ tệp | Chữ và ảnh bóc ra, ảnh được đánh số |
| TXT, MD, CSV | Nguyên văn | Nguyên văn |

Tệp dài thì cả hai bên có thể chỉ nhận các đoạn liên quan, xem mục 9.

- Slide có ảnh nền ở mọi trang thì không chụp trang nào, trừ khi hỏi về hình ở một trang cụ thể.
- Nova chưa đọc hết tệp thì app tự ghi ở đầu câu trả lời là đã đọc tới trang mấy.

Code: [attachments.ts](../src/lib/attachments.ts),
[upload-attachment.ts](../src/lib/upload-attachment.ts),
[attachment-bytes.ts](../src/lib/attachment-bytes.ts), [docx-text.ts](../src/lib/docx-text.ts),
[pdf-text.ts](../src/lib/pdf-text.ts), [local-attachments.ts](../src/lib/local-attachments.ts)

## 9. Hỏi đáp trên tệp dài (RAG)

Tệp quá dài thì không nhét hết vào một câu hỏi được. RAG là cách tìm đúng vài đoạn liên quan rồi chỉ gửi
các đoạn đó cho AI:

1. **Cắt** chữ trong tệp thành đoạn khoảng 900 ký tự, hai đoạn cạnh nhau trùng một ít.
2. **Tạo vector** cho từng đoạn. Vector là dãy số thể hiện nghĩa, đoạn gần nghĩa thì số gần nhau.
3. **Tìm** bằng hai cách rồi gộp lại: gần nghĩa (vector) và trùng từ khoá (BM25).
   Nova còn tìm thêm bằng câu hỏi được Gemini viết lại theo từ của tài liệu, ví dụ "ô sin" thành "người giúp
   việc gia đình".
4. **Gửi** 8 đoạn hợp nhất, kèm số trang để AI dẫn lại.

| | Nova, Nova Code | Gemini |
|---|---|---|
| Khi nào dùng | Các tệp cộng lại quá 10.000 token (khoảng 16 trang chữ dày) | Như Nova, và tệp đã được chuẩn bị sẵn |
| Câu đầu tiên về tệp | Chuẩn bị ngay, người dùng chờ | Đọc cả tệp, xong mới chuẩn bị ngầm vài phút |
| Model tạo vector | bge-m3 trên GPU | gemini-embedding-2 |
| Vector lỗi | Vẫn tìm bằng từ khoá | Đọc cả tệp như thường |

- Câu hỏi nêu số trang thì trang đó được gửi nguyên và đứng đầu.
- Câu "tóm tắt cả tệp" không dùng RAG, vì 8 đoạn không tóm được cả tệp. Khi đó Nova chỉ đọc phần đầu,
  còn Gemini đọc hết.
- Với Gemini, tệp có hình và câu hỏi về hình hay bảng vẫn đọc cả tệp. Muốn chắc chắn thì viết thêm "đọc
  cả tệp" vào câu hỏi.
- Đôi khi vẫn tìm sót đoạn, AI nói không thấy dù tệp có. Hỏi lại bằng từ giống trong tệp, hoặc nêu số trang.
- Kết quả chấm trên 40 câu hỏi: Nova từ 22 lên 37 câu đúng khi có RAG. Gemini được 40 khi đọc cả tệp, 39
  khi dùng RAG nhưng nhanh hơn nhiều. Chi tiết: [danh-gia-rag.md](danh-gia-rag.md).

Code: [rag/turn.ts](../src/lib/rag/turn.ts) quyết định gửi gì, [rag/chunk.ts](../src/lib/rag/chunk.ts) cắt
đoạn, [rag/embed.ts](../src/lib/rag/embed.ts) tạo vector, [rag/store.ts](../src/lib/rag/store.ts) lưu và
tìm, [rag/rank.ts](../src/lib/rag/rank.ts) xếp hạng,
[rag/rephrase.ts](../src/lib/rag/rephrase.ts) viết lại câu hỏi, [rag/background.ts](../src/lib/rag/background.ts)
chuẩn bị ngầm cho Gemini

## 10. Quản lý, chia sẻ, xuất tệp

- Tạo, đổi tên, ghim, xoá đoạn chat.
- Tìm theo tiêu đề và nội dung tin nhắn, kết quả hiện đoạn chữ quanh chỗ khớp. Phải gõ đúng dấu.
- **Link công khai** là bản chụp cố định: chat tiếp thì link cũ không đổi. Người xem không cần tài khoản.
  Xoá được từng link hoặc tất cả. Google không đưa trang này vào kết quả tìm kiếm.
- **Xuất tệp**, tối đa 500 tin nhắn:

| | PDF, Word | Markdown |
|---|---|---|
| Ảnh đính kèm | Có | Chỉ ghi tên |
| Chữ trong tệp Word, TXT, MD, CSV | Có, tối đa 4.000 ký tự mỗi tệp | Chỉ ghi tên |
| Tệp PDF đính kèm | Chỉ ghi tên | Chỉ ghi tên |
| Công thức toán | Đổi thành chữ đọc được | Giữ nguyên LaTeX |

Danh sách dài được tải từng phần:

| Chỗ | Mỗi lần tải | Cách tải |
|---|---|---|
| Danh sách đoạn chat | 40 | Cuộn xuống tự tải |
| Tin nhắn | 200 | Cuộn lên tự tải, có nút tải toàn bộ |
| Kết quả tìm kiếm | 30 | Không có trang sau |

Danh sách đoạn chat dùng **con trỏ** (nhớ mục cuối đã tải) thay vì số trang. Nhờ vậy có đoạn chat mới chen
vào đầu danh sách cũng không bị lặp hay sót mục.

Code: [chat/actions.ts](../src/app/chat/actions.ts),
[share-actions.ts](../src/app/chat/share-actions.ts),
[share/[shareId]/page.tsx](<../src/app/share/[shareId]/page.tsx>), [lib/pdf](../src/lib/pdf),
[lib/docx](../src/lib/docx), [lib/markdown](../src/lib/markdown),
[chat-paging.ts](../src/lib/chat-paging.ts), [use-older-messages.ts](../src/hooks/use-older-messages.ts)

## 11. Giao diện

- Sáng/tối, mặc định tối.
- Ba bố cục: máy tính, tablet, điện thoại. Thanh bên thu gọn được, trên điện thoại thành ngăn kéo.
- Cài lên điện thoại như một app.
- Phím tắt: Ctrl+K để tìm, Ctrl+Shift+O để tạo chat mới.
- Trang chủ giới thiệu, sitemap, robots, ảnh xem trước khi dán link.
- Trang báo lỗi và trang không tìm thấy riêng, có nút quay lại.

Code: [chat-shell.tsx](../src/components/chat/chat-shell.tsx),
[chat-sidebar.tsx](../src/components/chat/chat-sidebar.tsx), [theme.ts](../src/lib/theme.ts),
[app/page.tsx](../src/app/page.tsx), [manifest.ts](../src/app/manifest.ts)

## 12. Trang của chủ app

Chỉ chủ app mở được, người khác thấy trang 404.

| Trang | Xem được gì |
|---|---|
| Phản hồi | 100 lượt thích và không thích mới nhất, kèm lý do và câu trả lời |
| Lỗi | Lỗi giống nhau gom thành một nhóm, tối đa 200 nhóm, giữ 30 ngày. Menu báo số lỗi chưa xem |
| Token | Token đã tốn hôm nay, 7 ngày, 30 ngày, theo model và theo người dùng |

Trang Token đếm cả 4 bậc, lượt đặt tiêu đề và lượt tạo vector. Câu bị dừng giữa chừng thì số token là ước
tính.

Code: [error-log.ts](../src/lib/error-log.ts), [token-count.ts](../src/lib/token-count.ts),
[token-usage.ts](../src/lib/token-usage.ts), [owner.ts](../src/lib/owner.ts)

---

# Giới hạn, bảo mật, vận hành

## 13. Tất cả giới hạn

### Lượt gọi AI

| | Nhanh | Thông minh | Nova + Nova Code |
|---|---|---|---|
| Mỗi người/phút | Không có | Không có | 6 lượt |
| Mỗi người/ngày | 90 lượt | 5 lượt | 100.000 token quy đổi |
| Chủ app/ngày | 100 lượt | 15 lượt | 100.000 token quy đổi |
| Toàn app/giờ | 200 lượt | 12 lượt | Không có |
| Toàn app/ngày | 800 lượt | 20 lượt | 1.000.000 token quy đổi |

- **Gemini tính theo lượt** vì Google giới hạn số lượt miễn phí của cả app. Đặt tiêu đề cũng tốn 1 lượt
  Nhanh.
- **Nova tính theo token** vì tốn tiền thuê GPU. Công thức: **token đọc mới + 10 × token viết**, viết tốn
  GPU hơn đọc nhiều. Phần Nova còn nhớ từ câu trước thì không trừ. GPU tắt thì Nova quên, câu sau phải đọc
  lại cả tệp.
- **Mức toàn app** không tính chủ app. Với Nova, mức này giữ tiền thuê GPU khi có người lập nhiều tài khoản.
- Nova không trừ: đặt tiêu đề, tạo vector, lượt đã chuyển sang Gemini. Câu đang trả lời không bao giờ bị
  cắt vì hết token.
- Một ngày tính theo giờ Thái Bình Dương, khớp với Google. Ở Việt Nam mở lại lúc 15:00, mùa hè là 14:00.
- Hết lượt thì thông báo hiện ngay trên ô nhập: mức nào đã hết, mức nào còn, mấy giờ mở lại. Đổi mức rồi
  bấm **Thử lại** là gửi lại đúng câu vừa bị chặn.

### Tìm web và RAG

| Giới hạn | Mỗi người/ngày | Toàn app/ngày |
|---|---|---|
| Tìm web | 30 lần | 100 credit |
| Viết lại câu hỏi (nối tiếp khi tìm web, và khi Nova tìm trong tệp) | 60 lần | Tính chung vào lượt Nhanh của app |
| Chuẩn bị tệp dài cho Gemini | 450 đoạn | 900 đoạn |

- Câu thường tốn 1 credit, câu cần tin trong ngày tốn 2. Tavily miễn phí 1.000 credit mỗi tháng.
- Mỗi trang chữ khoảng 3 đoạn. Hết mức này thì Gemini đọc cả tệp như thường.
- Mỗi tệp chuẩn bị tối đa 600 đoạn. Mỗi người lưu tối đa 10.000 đoạn, vượt thì bỏ bản chuẩn bị của tệp lâu
  không dùng nhất, tệp gốc vẫn còn.

### Tin nhắn và tệp

| Giới hạn | Mức |
|---|---|
| Mỗi tin nhắn | 20.000 ký tự |
| Tệp mỗi tin nhắn | 10 tệp, 5 MB/tệp, tổng 15 MB |
| Tệp mỗi người | 50 MB trong 24 giờ gần nhất, tính cuốn chiếu |
| Số tin lịch sử gửi cho AI | Khoảng 30 tin gần nhất |
| Tổng chữ lịch sử gửi cho AI | 120.000 ký tự, với Nova là 20.000 |
| Tệp cũ gửi lại cho AI | Tin gần nhất có tệp: đủ tệp. Các tin cũ hơn: 4 MB. Cộng tệp mới tối đa 15 MB |

### Ngữ cảnh của Nova

Nova chỉ đọc được 16.384 token mỗi lượt. Tràn thì mất phần đầu mà không báo lỗi, nên app tự chia trước:

| Phần | Mức |
|---|---|
| Chừa cho câu trả lời | 2.000 token |
| Chữ trong tất cả tệp | 10.000 token, khoảng 35.000 ký tự. Bảng số thì được ít ký tự hơn |
| Mỗi ảnh | Khoảng 1.150 token, gần như không phụ thuộc kích thước |
| Số ảnh | Tuỳ phần còn lại, chỉ lấy ảnh trong 2 lượt gần nhất |

Tệp mới dài thì lịch sử cũ nhường chỗ, luôn giữ lượt ngay trước.

### Hạ tầng

| Giới hạn | Mức |
|---|---|
| Nginx, chat | 12 lượt/phút mỗi IP, dồn thêm được 6 |
| Nginx, phần còn lại | 20 request/giây mỗi IP, dồn thêm được 60 |
| Nginx, kích thước gửi lên | 20 MB |
| Đăng nhập, đăng ký, quên và đổi mật khẩu, nhập mã 2 lớp | 20 lần mỗi IP, 10 lần mỗi email, trong 15 phút |
| Báo lỗi ẩn danh | 20 lần/giờ mỗi IP |
| GPU | 1 máy, 2 câu cùng lúc |

Giới hạn của Nginx chỉ có tác dụng khi chạy app bằng Docker.

### Đổi các giới hạn ở đâu

- Số lượt, token Nova, số lần tìm web, số đoạn RAG: biến môi trường `RATE_LIMIT_...` trong
  [.env.example](../.env.example), không cần sửa code.
- Độ dài tin nhắn: [message-limits.ts](../src/lib/message-limits.ts).
- Mức 50 MB: [supabase-storage-setup.sql](supabase-storage-setup.sql), sửa xong phải chạy lại trên
  Supabase.

Code: [rate-limit.ts](../src/lib/rate-limit.ts), [nova-quota.ts](../src/lib/nova-quota.ts),
[rate-limit-notice.ts](../src/lib/rate-limit-notice.ts),
[history-window.ts](../src/lib/history-window.ts), [local-context.ts](../src/lib/local-context.ts),
[http.conf](../deploy/nginx/shared/http.conf), [app.conf](../deploy/nginx/shared/app.conf)

## 14. Bảo mật

Dữ liệu được chặn hai lớp. **Code** kiểm tra chủ sở hữu mỗi khi đọc hay ghi đoạn chat. **RLS** (quyền theo
từng hàng trong Postgres) chặn người gọi thẳng vào Supabase bằng khoá công khai. App kết nối database bằng
quyền cao hơn RLS, nên lớp kiểm tra trong code là bắt buộc. Riêng tệp đính kèm thì ngược lại: Supabase quyết
định ai xem được, vì người mở link chia sẻ cũng phải thấy ảnh dù không đăng nhập.

| Kiểu tấn công | Cách chặn |
|---|---|
| Xem trộm dữ liệu người khác | Kiểm tra chủ sở hữu trong code, thêm RLS ở database |
| Xem trộm tệp | Kho riêng tư, link tạm sống 60 giây |
| SQL injection | Truy vấn có tham số |
| XSS (chèn mã vào trang) | Không hiển thị HTML thô từ AI |
| CSRF (trang khác gửi lệnh thay bạn) | Next.js so địa chỉ gửi với địa chỉ server |
| Chèn script lạ vào trang | CSP: chỉ script mang mã ngẫu nhiên của đúng lượt tải đó mới chạy |
| Biết mật khẩu rồi đăng nhập | Xác thực 2 lớp nếu người dùng bật; chặn cả trong app lẫn RLS |
| Nhúng trang vào web khác | CSP và `X-Frame-Options` |
| Bắt server tải địa chỉ nội bộ (SSRF) | Không nhận địa chỉ tệp lạ từ trình duyệt |
| Lệnh độc cài trong trang web | Đánh dấu là không đáng tin, AI không có công cụ để bị lợi dụng |
| Dò email qua quên mật khẩu | Luôn trả cùng một câu |
| Dò mật khẩu | Giới hạn số lần theo IP và theo email |
| Tạo tài khoản hàng loạt | CAPTCHA: trình duyệt xin mã của Cloudflare, Supabase kiểm mã. Cách bật: [deploy-lan-dau.md](deploy-lan-dau.md) |
| Gửi dồn để vượt giới hạn mỗi phút | Kiểm tra và cộng trong một câu SQL |
| Gửi dữ liệu nhỏ giọt để giữ kết nối | Nginx ngắt sau 15 giây không nhận thêm dữ liệu |
| Giả IP | Nginx ghi đè bằng IP thật |
| Chuyển hướng ra trang lạ sau đăng nhập | Chỉ nhận đường dẫn nội bộ |
| Ghi đè tệp cũ để né mức 50 MB | Không ai có quyền ghi đè trong kho tệp |
| Lộ khoá trong log | Tự che khoá, token, mật khẩu |
| Dò trang quản trị | Người lạ chỉ thấy 404 |

Cách chặn lệnh độc trong trang web chỉ giảm rủi ro, không loại bỏ hoàn toàn.

Code: [next.config.ts](../next.config.ts), [request-origin.ts](../src/lib/request-origin.ts),
[storage-paths.ts](../src/lib/storage-paths.ts), [auth-attempt-gate.ts](../src/lib/auth-attempt-gate.ts),
[0006_rls_policies.sql](../supabase/migrations/0006_rls_policies.sql),
[supabase-storage-setup.sql](supabase-storage-setup.sql)

## 15. Xử lý khi có lỗi

| Chuyện xảy ra | App làm gì |
|---|---|
| Model Gemini hết hạn mức hoặc quá tải | Cho model đó tạm nghỉ, tự gửi lại bằng model kế tiếp, tối đa 2 lần |
| GPU không khởi động được trong 75 giây | Chuyển cả lượt sang bậc Nhanh |
| GPU mất kết nối giữa câu | Giữ phần chữ đã có, hiện nút Thử lại. Câu sau kiểm tra lại GPU trước |
| Tavily lỗi hoặc hết credit | Trả lời không có nguồn web |
| Viết lại câu tìm bị lỗi hoặc quá 3 giây | Tìm bằng câu gốc |
| Tạo vector lỗi | Nova tìm bằng từ khoá, Gemini đọc cả tệp |
| Mất mạng, đóng tab | Câu hỏi và phần trả lời đã gửi về vẫn được lưu |
| Supabase Auth lỗi | Trang công khai vẫn mở được, trang chat thì về màn hình đăng nhập |

Model tạm nghỉ bao lâu tuỳ lỗi Google trả về:

| Lỗi từ Gemini | Thời gian nghỉ |
|---|---|
| Gọi quá nhanh | Theo thời gian Google báo |
| Quá tải | 15 phút |
| Hết lượt trong ngày | Tới lúc Google mở lại |
| Model không còn tồn tại | 24 giờ |

**Ghi lỗi:** lỗi ở server và ở trình duyệt đều vào bảng `error_log`. Hết lượt, chưa đăng nhập, chuyển trang
hay lỗi của tiện ích trình duyệt thì không ghi, vì không phải lỗi của app.

Code: [chat-retry.ts](../src/lib/chat-retry.ts), [model-cooldown.ts](../src/lib/model-cooldown.ts),
[model-wakeup.ts](../src/lib/model-wakeup.ts), [logged-action.ts](../src/lib/logged-action.ts),
[uncaught-error.ts](../src/lib/uncaught-error.ts)

## 16. Kiểm thử, đóng gói, deploy

```
Mở PR ──► GitHub chạy lint, kiểm tra kiểu, test, build
Merge ──► kiểm tra lại ──► đóng gói Docker image ──► cất lên GHCR ──► báo máy chủ chạy bản mới
                                                                      (lỗi thì quay về bản cũ)
```

- **Test tự động**: hơn 100 tệp, chạy với Postgres thật trong Docker, không đụng database thật.
- **Chấm điểm model** trên tài liệu dài: 50 câu hỏi (10 câu để chỉnh, 40 câu tính điểm), 4 tài liệu mẫu,
  chạy bằng tay vì gọi AI thật.
- **Docker image** chạy được trên chip thường và chip ARM. GitHub đóng gói và chạy thử, máy chủ chỉ tải về.
- **Nginx** tự xin và gia hạn chứng chỉ HTTPS của Let's Encrypt. Vào bằng http thì chuyển sang https.
- **Script cài máy chủ** chạy một lệnh trên Ubuntu trống: cài Docker, tự vá lỗi bảo mật, SSH chỉ nhận
  khoá, bật tường lửa.
- **Tự deploy** dùng khoá SSH chỉ chạy được đúng script deploy. Chưa có máy chủ thì bước này tự bỏ qua.
- **GPU** deploy riêng lên Modal, tối đa 1 máy.

Phần máy chủ đã diễn tập, chưa chạy trên máy chủ thật. Các bước cài lần đầu:
[deploy-lan-dau.md](deploy-lan-dau.md).

Code: [ci.yml](../.github/workflows/ci.yml), [image.yml](../.github/workflows/image.yml),
[Dockerfile](../Dockerfile), [compose.yml](../deploy/compose.yml) (chạy thử trên máy),
[compose.prod.yml](../deploy/compose.prod.yml) (máy chủ), [https.conf](../deploy/nginx/https.conf),
[setup-server.sh](../deploy/setup-server.sh), [deploy.sh](../deploy/deploy.sh),
[ollama_app.py](../deploy/modal/ollama_app.py), [eval/README.md](../eval/README.md)

## 17. Những chỗ còn thiếu

- **Máy chủ thật**: cấu hình đã viết và diễn tập, chưa có VPS để chạy.
- **Credit và thanh toán thử**: là các bước tiếp theo, giờ mới có hạn mức miễn phí cho Nova.
- **CAPTCHA và mức toàn app cho Nova**: cần khi mở cho người lạ, vì tạo nhiều tài khoản là né được giới hạn
  mỗi người.
- **Tách Supabase**: hiện dùng chung một project cho cả thử nghiệm lẫn chạy thật.
- **Sao lưu database và cảnh báo khi app sập.**

## 18. Nên đọc code theo thứ tự nào

1. [api/chat/route.ts](../src/app/api/chat/route.ts): đi theo một tin nhắn từ lúc gửi tới lúc lưu. Đọc
   cùng mục 3.
2. [schema.ts](../src/db/schema.ts) và
   [0006_rls_policies.sql](../supabase/migrations/0006_rls_policies.sql): dữ liệu nằm đâu, ai được đọc.
3. [rate-limit.ts](../src/lib/rate-limit.ts) và [nova-quota.ts](../src/lib/nova-quota.ts): cách đếm lượt và
   đếm token.
4. [rag/turn.ts](../src/lib/rag/turn.ts): khi nào gửi cả tệp, khi nào chỉ gửi vài đoạn.
5. [app.conf](../deploy/nginx/shared/app.conf) và [https.conf](../deploy/nginx/https.conf): lớp đứng trước
   app, cần hiểu trước khi lên VPS.

Muốn biết một phần code phải làm đúng những gì, cách nhanh nhất là đọc tên các bài test trong
[tests](../tests).

## 19. Nghiên cứu sâu: năm phần làm ngày 02/01/2027

Mục này viết để học, nên nói cả **vì sao** chứ không chỉ **có gì**. Mỗi phần đi theo cùng một thứ tự: vấn đề,
ý tưởng, code chạy ra sao, chỗ dễ sai, rồi cách tự thử. Xem toàn bộ thay đổi trên GitHub:
[PR #114](https://github.com/duc150905/NovachatAI/pull/114) (phần 19.1 tới 19.4) và
[PR #115](https://github.com/duc150905/NovachatAI/pull/115) (phần 19.5).

| Phần | Học được gì | Độ khó |
|---|---|---|
| [19.1 CSP](#191-csp-chặn-script-lạ) | Trình duyệt chặn script lạ nhờ mã dùng một lần | Vừa |
| [19.2 Xác thực 2 lớp](#192-xác-thực-2-lớp) | Đăng nhập nhiều bước, và vì sao phải chặn ở nhiều nơi | Khó |
| [19.3 Mức 50 MB](#193-mức-50-mb-tính-cả-tệp-đang-tới) | Đặt giới hạn ở chỗ người dùng không đi vòng được | Vừa |
| [19.4 Tìm trong tệp](#194-tìm-trong-tệp-tốt-hơn) | Gộp nhiều cách tìm, nhận ra biểu đồ trong PDF | Khó |
| [19.5 Giữ tệp khi hỏi tiếp](#195-giữ-tệp-khi-hỏi-tiếp) | Chia một phần chỗ có hạn theo thứ tự ưu tiên | Dễ, nên đọc đầu tiên |

### 19.1. CSP chặn script lạ

**Vấn đề.** XSS là khi kẻ xấu chèn được một đoạn script vào trang, script đó chạy với quyền của người đang
đăng nhập. App đã không hiển thị HTML thô từ AI, nhưng chỉ cần sót một chỗ là thủng. CSP là lớp chặn cuối:
script có lọt vào trang thì trình duyệt cũng không chạy.

**Ý tưởng.** Mỗi lượt tải trang, server sinh một mã ngẫu nhiên gọi là **nonce**. Script của app mang mã đó,
script bị chèn thì không, vì kẻ chèn không đoán được mã.

```
Trình duyệt xin trang
   → proxy.ts sinh nonce, ghép thành chuỗi CSP
       ├─ gắn vào header của REQUEST  → Next đọc ra nonce, gắn vào các thẻ <script> của nó
       └─ gắn vào header của RESPONSE → trình duyệt đọc và thi hành
```

**Vài dòng đáng chú ý** trong [csp.ts](../src/lib/csp.ts):

- `'nonce-…'`: chỉ script mang đúng mã mới chạy.
- `'strict-dynamic'`: script đã được tin thì được tải tiếp script khác. Next cần nó để tải từng phần của app.
- `style-src … 'unsafe-inline'`: CSS viết thẳng trong thẻ thì vẫn cho, vì app và công thức toán dùng khắp nơi.
  CSS không chạy được lệnh nên rủi ro thấp hơn nhiều.
- `frame-ancestors 'none'`: không trang nào khác nhúng được app vào khung.

**Chỗ dễ sai.**

- Trang dựng sẵn lúc build thì không có nonce, mọi script của nó bị chặn và trang trắng. Vì vậy
  [layout.tsx](../src/app/layout.tsx) đọc header ở mỗi request, việc đó buộc Next dựng trang theo từng request.
- Thêm dịch vụ ngoài (font, ảnh, script) mà quên khai trong `buildCsp` thì trình duyệt chặn. Mở Console của
  trình duyệt sẽ thấy dòng báo "Content Security Policy".

**Tự thử.** Mở app, bấm F12, vào tab Network, chọn dòng đầu tiên, xem header `content-security-policy`. Tải lại
trang thì mã nonce đổi. Test: [csp.test.ts](../tests/csp.test.ts), [proxy.test.ts](../tests/proxy.test.ts).

### 19.2. Xác thực 2 lớp

**Vấn đề.** Lộ mật khẩu là mất tài khoản. Lớp thứ hai đòi thêm một thứ người dùng **đang cầm**: điện thoại.

**Mã 6 số từ đâu ra (TOTP).** Lúc bật, server và điện thoại cùng giữ một mã bí mật (nằm trong mã QR). Sau đó hai
bên tự tính: mã bí mật cộng giờ hiện tại ra 6 số, cứ 30 giây đổi một lần. Điện thoại không cần mạng, và server
không gửi gì cho nó.

**Chỗ quan trọng nhất.** Supabase cho đăng nhập **ngay sau lớp đầu**, và chỉ ghi vào token một chữ:

- `aal1`: phiên này mới qua một lớp.
- `aal2`: đã qua đủ hai lớp.

Chặn phiên `aal1` của người đã bật 2 lớp là việc của app. Quên chặn thì màn hình nhập mã chỉ để trang trí.

```
Mật khẩu đúng (hoặc Google) → phiên aal1
   → proxy thấy người này đã bật 2 lớp → chuyển sang /verify-code
       → nhập mã đúng → Supabase đổi phiên thành aal2 → vào chat
```

**Chặn ở ba nơi**, vì có ba đường tới dữ liệu:

| Đường vào | Ai chặn |
|---|---|
| Mở trang, gọi API, bấm nút trong app | `getSignedInUser` trong [two-factor.ts](../src/lib/two-factor.ts) |
| Gọi thẳng database của Supabase bằng khoá công khai | RLS, [0028_two_factor_rls.sql](../supabase/migrations/0028_two_factor_rls.sql) |
| Gọi thẳng kho tệp | Policy trong [supabase-storage-setup.sql](supabase-storage-setup.sql) |

**RLS loại `RESTRICTIVE`.** Các policy thường được nối bằng "hoặc": thoả một cái là qua. Policy `RESTRICTIVE` được
nối bằng "và": phải thoả **thêm** nó. Nhờ vậy chỉ cần thêm một policy mỗi bảng, không phải sửa các policy cũ.

**Chỗ dễ sai.**

- Supabase có sẵn hàm `getAuthenticatorAssuranceLevel()`, nhưng nó đọc danh sách thiết bị từ cookie. Cookie thì
  người gửi sửa được, xoá danh sách đi là qua. App lấy danh sách từ `getUser()`, tức là hỏi máy chủ Supabase.
- Đổi mật khẩu phải đăng nhập lại để kiểm mật khẩu cũ, việc đó kéo phiên từ `aal2` xuống `aal1`. Nên form có thêm
  ô mã 6 số, và gõ sai mã thì app trả lại phiên cũ.
- Mã chỉ có một triệu khả năng, nên đoán mã cũng bị giới hạn số lần như đoán mật khẩu.
- Tắt 2 lớp cũng cần mã, để người ngồi vào máy đang mở sẵn không gỡ được.

**Đọc theo thứ tự.** [two-factor.ts](../src/lib/two-factor.ts) → [session.ts](../src/lib/supabase/session.ts)
(chỗ chuyển hướng) → [two-factor-actions.ts](<../src/app/(auth)/two-factor-actions.ts>) (bật, tắt, nhập mã) →
migration 0028. Test: [two-factor.test.ts](../tests/two-factor.test.ts) và
[two-factor-rls.test.ts](../tests/two-factor-rls.test.ts), tệp sau hỏi thẳng database như một kẻ bỏ qua app.

### 19.3. Mức 50 MB tính cả tệp đang tới

**Vấn đề.** Trước đây chỉ cộng các tệp **đã có**. Đang dùng 49 MB thì vẫn "chưa tới 50", nên tệp 5 MB vẫn qua,
thành 54 MB.

**Vì sao giới hạn nằm trong database.** Trình duyệt tải tệp thẳng lên Supabase, không qua server của app. Kiểm
trong code của app thì ai gọi thẳng Supabase là né được. Policy của kho tệp thì không né được.

**Cách chạy.** Với mỗi tệp, Storage hỏi policy hai lần:

1. **Trước khi nhận tệp:** chưa biết tệp nặng bao nhiêu, nên tính là 1 byte. Hết sạch chỗ thì từ chối luôn, khỏi
   tải.
2. **Lúc ghi vào bảng:** đã biết số byte thật sự nhận được, không phải số người gửi khai. Lần này mới quyết định.

```sql
select coalesce(sum((metadata->>'size')::bigint), 0) + coalesce(new_size, 1) <= 52428800
```

`coalesce(x, y)` nghĩa là "x, nếu x trống thì lấy y". Số 52428800 là 50 × 1024 × 1024.

**Chỗ dễ sai.**

- Ghi đè tệp cũ cũng là một cách né: tải nhiều tệp tí hon, chờ qua 24 giờ rồi ghi đè thành tệp 5 MB. Vì vậy kho
  tệp không có quyền UPDATE.
- Nhiều tệp xong đúng cùng vài mili giây vẫn có thể lọt thêm một chút, vì chưa tệp nào thấy tệp kia. Chấp nhận
  được, vì chặn hẳn thì phải khoá, và khoá làm mọi lượt tải lên phải chờ nhau.

**Tự thử.** Đọc [storage-upload-quota.test.ts](../tests/storage-upload-quota.test.ts), nó chạy đúng tệp SQL thật.

### 19.4. Tìm trong tệp tốt hơn

Đọc mục 9 trước. Phần này có hai việc riêng.

**a) Viết lại câu hỏi.** Người dùng hỏi "ô sin", còn bộ luật viết "người giúp việc gia đình". Tìm theo từ khoá thì
không trùng chữ nào. Tìm theo nghĩa cũng hụt, vì model vector không biết hai từ đó là một. Nên Nova nhờ Gemini viết
lại câu hỏi, rồi tìm bằng **cả hai** câu.

```
câu gốc       → xếp hạng theo nghĩa, xếp hạng theo từ khoá  ┐
câu viết lại  → xếp hạng theo nghĩa, xếp hạng theo từ khoá  ┴→ gộp 4 bảng xếp hạng → 8 đoạn
```

**Gộp bằng thứ hạng, không bằng điểm.** Điểm của hai cách tìm khác thang đo, cộng vào nhau là vô nghĩa. Nên mỗi
bảng chỉ góp `1 / (60 + thứ hạng)`, đếm từ 0. Ví dụ:

- Đoạn A đứng đầu ở 2 bảng, không có trong 2 bảng kia: 1/60 + 1/60 = **0,033**.
- Đoạn B đứng thứ ba ở cả 4 bảng: 4 × 1/62 = **0,065**.

B thắng: được nhiều cách tìm đồng ý thì đáng tin hơn là đứng đầu ở vài cách.

**Vì sao giữ câu gốc.** Chỉ dùng câu viết lại thì vài câu khác bị đẩy xuống. Dùng cả hai thì trên 26 câu hỏi kiểu
nói thường, số câu tìm trúng đoạn từ 23 lên 25, không mất câu nào.

**Hỏng thì sao.** Quá 3 giây, hết lượt hay lỗi mạng thì hàm trả về `null` và chỉ tìm bằng câu gốc như trước. Bước
làm thêm cho tốt hơn thì không được phép làm hỏng câu trả lời.

Code: [quick-text.ts](../src/lib/quick-text.ts) → [rephrase.ts](../src/lib/rag/rephrase.ts) → `searchDocuments`
trong [store.ts](../src/lib/rag/store.ts) → `fuseRanks` trong [rank.ts](../src/lib/rag/rank.ts).

**b) Nhận ra biểu đồ vẽ bằng nét.** Ảnh chụp trong PDF là một tấm ảnh, đếm được. Nhưng nhiều biểu đồ chỉ là hàng
loạt lệnh "kẻ từ đây tới kia", nên trang đó trông như chỉ có chữ. Khó ở chỗ bảng và khung cũng vẽ bằng nét.
[pdf-drawings.ts](../src/lib/pdf-drawings.ts) dựa vào hai dấu hiệu:

- **Nét chéo hoặc cong:** đường biểu diễn, miếng bánh, mũi tên. Bảng chỉ có nét ngang và dọc.
- **Từ 3 cột trở lên**, cùng bề rộng, chung một vạch đáy, mà **cao khác nhau**. Ô của bảng trong cùng một hàng thì
  cao bằng nhau.

Hình phải phủ ít nhất 3% trang, nhỏ hơn thường là logo. Biểu đồ chỉ toàn chấm rời thì chưa nhận ra: chấm quá nhỏ,
mà hạ ngưỡng xuống thì chữ vẽ bằng nét cũng bị tính là hình.

### 19.5. Giữ tệp khi hỏi tiếp

**Vấn đề.** AI không tự nhớ gì, mỗi câu hỏi app phải gửi lại cả lịch sử kèm tệp. Để khỏi gửi quá nhiều, tệp cũ từng
chung nhau trần 4 MB. Hậu quả: gửi PDF 4,5 MB, câu đầu AI đọc được, câu sau tệp thành "cũ", vượt 4 MB nên bị bỏ.
Trên màn hình tệp vẫn hiện, nên rất khó nhận ra.

**Cách sửa.** Đi từ tin mới về tin cũ, chia chỗ theo ba mức:

| Mức | Tệp của | Được bao nhiêu |
|---|---|---|
| 1 | Tin vừa gửi | Luôn đủ |
| 2 | Tin gần nhất trước đó có tệp | Đủ, miễn cộng với mức 1 không quá 15 MB |
| 3 | Các tin cũ hơn nữa | Chung 4 MB, trong phần còn lại của 15 MB |

Mấu chốt chỉ là một dòng trong `windowAttachments` của [history-window.ts](../src/lib/history-window.ts):

```ts
const room = isMostRecent ? totalLeft : Math.min(olderLeft, totalLeft);
```

`totalLeft` là phần còn lại của 15 MB, `olderLeft` là phần còn lại của 4 MB.

**Chỗ dễ sai.**

- Một tin không vừa thì bỏ luôn tệp của mọi tin cũ hơn, dù chúng nhẹ. Nhặt tiếp cái nào vừa thì AI sẽ còn tệp cũ mà
  mất tệp mới hơn, rất khó hiểu.
- Bỏ tệp thì phải để lại một dòng ghi chú cho AI. Không thì AI thấy câu "cái này là gì?" mà không thấy gì kèm theo,
  và dễ bịa.
- Vẫn mất tệp nếu tin trước và tin mới cộng lại quá 15 MB.

### Cách học nhanh nhất: sửa hỏng rồi xem test nào đỏ

Chạy một test trước để thấy nó xanh, sửa một dòng, chạy lại, đọc tên bài test bị đỏ. Tên bài test nói đúng điều
dòng đó đang giữ. Xong thì bấm Ctrl + Z để trả lại như cũ. Test có dấu * cần Docker đang chạy.

| Sửa thử | Chạy |
|---|---|
| `csp.ts`: xoá `'nonce-${nonce}'` | `npx vitest run tests/csp.test.ts` |
| `two-factor.ts`: đổi `!== "aal2"` thành `=== "aal2"` | `npx vitest run tests/two-factor.test.ts` * |
| `supabase-storage-setup.sql`: xoá `+ coalesce(new_size, 1)` | `npx vitest run tests/storage-upload-quota.test.ts` * |
| `store.ts`: xoá `options.alsoSearch` khỏi `[query, options.alsoSearch]` | `npx vitest run tests/rag-turn.test.ts` * |
| `history-window.ts`: đổi dòng `const room` thành `const room = Math.min(olderLeft, totalLeft);` | `npx vitest run tests/history-window.test.ts` |

Chỉ sửa trên máy để học. Đừng chạy tệp SQL đã sửa hỏng lên Supabase thật.

### Câu hỏi tự kiểm

1. Vì sao nonce phải đổi ở mỗi lượt tải trang, không dùng một mã cố định?
2. Nếu chỉ chặn ở app mà không có migration 0028, kẻ biết mật khẩu vào được bằng đường nào?
3. Vì sao mức 50 MB không đặt trong code của app?
4. Vì sao gộp kết quả tìm bằng thứ hạng chứ không cộng điểm?
5. Gửi 3 tệp tổng 14 MB, rồi gửi tiếp một ảnh 2 MB. AI còn thấy 3 tệp kia không?

<details>
<summary>Đáp án</summary>

1. Mã cố định thì kẻ xấu chỉ cần mở trang, đọc mã, rồi gắn vào script của mình.
2. Gọi thẳng Supabase bằng mật khẩu và khoá công khai, không mở app. Ở đó chỉ có RLS chặn.
3. Trình duyệt tải tệp thẳng lên Supabase, code của app không thấy tệp đi qua.
4. Hai cách tìm chấm theo hai thang khác nhau, nên điểm không so được, còn thứ hạng thì so được.
5. Không. 14 + 2 = 16 MB, quá 15 MB. Ảnh thuộc tin vừa gửi nên được giữ, 3 tệp kia bị bỏ.

</details>
