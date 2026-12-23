# RAG cho Nova và bộ đánh giá model

Ngày 23/12/2026. Trạng thái: DUC đã duyệt ngày 23/12/2026.

## Vì sao làm

Nova chỉ đọc được khoảng 10.000 token tài liệu mỗi lượt. Một chương 138 trang bị cắt ở khoảng
trang 100. Hỏi thẳng "trang 120 nói gì" thì được, vì trang được nhắc tên đã được đưa lên đầu. Nhưng
hỏi về một nội dung nằm ở trang 120 mà không biết số trang thì Nova không thấy.

DUC chọn làm phần này để học cách một hệ thống AI được làm trọn vẹn, và để có số liệu thật đưa vào
CV. Vì vậy phần đo quan trọng ngang phần tính năng.

**Mục tiêu**

1. Nova và Nova Code trả lời đúng câu hỏi nằm ở bất kỳ chỗ nào trong tài liệu dài, kèm số trang.
2. Có điểm số trước và sau khi làm RAG, chạy lại được bằng một lệnh.
3. Có số để quyết định Gemini có nên dùng RAG không.

**Không làm trong đợt này**

- Kho tài liệu dùng chung cho nhiều đoạn chat.
- RAG cho Gemini trong app. Chỉ thử trong script chấm điểm.
- Đọc chữ từ bản scan (OCR). Bản scan vẫn chụp vài trang như hiện tại.
- Giao diện mới.

**Coi như hỏng nếu**

- Tệp ngắn đang trả lời tốt lại thành tệ đi.
- Model chỉ thấy vài đoạn mà nói như đã đọc cả tệp.
- Phần tìm đoạn hỏng làm hỏng luôn cả lượt chat.

## Đã đo ngày 23/12/2026

22 câu hỏi, đa số cố ý dùng từ khác tài liệu, trên 3 tệp tiếng Việt trong `docs/` (46 đoạn, mỗi đoạn
900 ký tự). Cột số là số câu có đoạn đúng trong 5 đoạn đầu.

| Model embedding | Chỉ tìm theo nghĩa | Kết hợp với từ khoá |
|---|---|---|
| `bge-m3` (Ollama, T4) | 18 | 22 |
| `gemini-embedding-2` | 17 | 22 |
| `gemini-embedding-001` | 17 | 21 |
| `qwen3-embedding:0.6b` | 10 | 21 |
| `embeddinggemma` | 18 | 19 |
| Không có, chỉ từ khoá | | 19 |

Bộ đo nhỏ, lệch 1–2 câu không nói lên gì. Kết luận dùng được: **kết hợp hai cách tìm không thua
cách tìm theo nghĩa ở model nào**.

- `bge-m3` trên T4: 46 đoạn mất 1,2 giây, một câu hỏi 0,05 giây. Lần đầu thêm khoảng 5 giây để nạp model.
- Gói miễn phí của Gemini chỉ cho **100 đoạn mỗi phút cho cả app**, mỗi đoạn tính là một request.
- Supabase có `pgvector` 0.8.0, chưa bật.

`bge-m3` nằm chung GPU T4 (15,4 GB) với từng model đang dùng, đo với đúng cấu hình của app:

| Model đang chạy | VRAM khi có thêm `bge-m3` | Model chính có bị đẩy ra không |
|---|---|---|
| `qwen3:14b` | 12,3 GB | Không |
| `qwen2.5-coder:14b` | 12,6 GB | Không |
| `qwen3-vl:8b-instruct` | 9,8 GB | Không |

Đổi qua lại giữa Nova và Nova Code thì `bge-m3` bị đẩy ra cùng model cũ, nên câu đầu sau khi đổi mất
thêm khoảng 5 giây để nạp lại. Chưa đo lúc GPU đang đọc hai tài liệu dài cùng một lúc với việc nạp
đoạn, sẽ đo ở PR 3.

## Các cách đã cân nhắc

| Cách | Được | Mất |
|---|---|---|
| **A. `bge-m3` trên GPU đang có** | Không giới hạn lượt, tệp không gửi thêm cho bên nào | Cần GPU thức |
| B. Embedding của Gemini | Không cần GPU | 100 đoạn mỗi phút, hai tệp dài là nghẽn |
| C. Chỉ tìm theo từ khoá | Đơn giản nhất | Dễ trượt khi hỏi bằng từ khác |

**DUC chọn A cho Nova**, kèm hai điều: chừa chỗ để thêm model embedding khác, và thử Gemini có RAG
trong script chấm điểm rồi mới quyết định. Nhược điểm "cần GPU thức" không đáng kể, vì RAG chỉ chạy
khi Nova trả lời, mà lúc đó GPU đã thức. GPU chết thì cả lượt sang Gemini, và Gemini đọc nguyên tệp.

## Cách chạy

```
Hỏi Nova, có tệp
  │
  ├─ Tất cả tệp cộng lại vừa 10.000 token? ──► gửi nguyên như hiện tại
  ├─ Hỏi về CẢ tệp ("tóm tắt", "nội dung chính")? ──► cắt như hiện tại, có ghi chú đọc tới trang mấy
  └─ Còn lại: RAG
        1. Tệp chưa nạp thì cắt đoạn, đổi thành vector, lưu vào database
        2. Tìm theo nghĩa + tìm theo từ khoá, gộp hai bảng xếp hạng
        3. Gửi 8 đoạn tốt nhất kèm số trang
```

### Khi nào dùng RAG

- Xét trên mọi tệp chữ còn trong lịch sử gửi cho model: PDF có lớp chữ, Word, TXT, MD, CSV.
- Tệp dưới 2.000 token luôn gửi nguyên, kể cả khi lượt đó dùng RAG cho tệp khác. Nếu tổng các tệp
  ngắn đã vượt ngân sách thì chúng cũng đi qua tìm kiếm.
- Nhận ra câu hỏi về cả tệp bằng từ khoá, cùng kiểu với `needs-web-search.ts`. Đoán sai thì ghi chú
  đầu phần trích vẫn báo cho model biết nó chỉ thấy vài đoạn.
- Trang được nhắc tên ("trang 120") luôn được gửi trọn và đứng đầu, như hiện tại.

### Cắt đoạn

- Mỗi đoạn khoảng 900 ký tự, chồng lên đoạn trước 150 ký tự, ưu tiên cắt ở cuối đoạn văn hoặc cuối câu.
- PDF: mỗi đoạn nhớ trang đầu và trang cuối. Trang dài thì cắt thành nhiều đoạn trong trang đó. Các
  trang ít chữ liền nhau (slide) thì gộp lại cho đủ cỡ, vì slide thường chỉ vài trăm ký tự một trang
  và 8 đoạn quá ngắn thì không đủ ý.
- Word, TXT, MD, CSV không có số trang, model chỉ nêu tên tệp.
- Tối đa 600 đoạn mỗi tệp (khoảng 450.000 ký tự). Vượt thì chỉ nạp phần đầu, và ghi chú nói rõ.

### Tìm đoạn

- **Theo nghĩa**: Postgres so vector (`<=>`) chỉ trong các tệp của lượt này. Không tạo index HNSW:
  mỗi lần chỉ so vài trăm hàng, quét thẳng vừa nhanh vừa không sót.
- **Theo từ khoá**: BM25 viết bằng TypeScript, chạy trên chữ của các đoạn đó. Đây là đúng cách đã đo.
  Không dùng tìm kiếm có sẵn của Postgres vì nó không có cấu hình cho tiếng Việt.
- **Gộp** bằng Reciprocal Rank Fusion (cộng `1 / (60 + thứ hạng)`).
- Tin mới có nhiều tệp thì mỗi tệp được ít nhất 2 đoạn, để câu "so sánh hai tệp" không mất hẳn một bên.
- Câu hỏi dưới 60 ký tự thì tìm kèm câu hỏi ngay trước đó, để "còn cái thứ hai thì sao?" vẫn có nghĩa.

### Gửi cho model

- Các đoạn xếp theo thứ tự trong tài liệu, giữ dấu `--- Trang N ---` đang dùng.
- Đầu phần trích ghi rõ: đây là các đoạn trích từ tệp nào, bao nhiêu trang, **không phải cả tệp**;
  trả lời thì nêu số trang; không thấy thông tin thì nói là không thấy trong các đoạn này.
- 8 đoạn là khoảng 2.100 token thay cho 10.000, nên chữ đầu tiên dự kiến hiện nhanh hơn. Sẽ đo.

### Ảnh trong tài liệu

Lượt RAG chỉ gửi ảnh khi **câu hỏi nhắc tới hình, bảng, biểu đồ** và ảnh đó nằm ở đoạn tìm được hoặc
trang được nhắc tên. Còn lại thì không gửi, để câu trả lời do `qwen3:14b` viết chứ không bị đẩy sang
model nhìn ảnh nhỏ hơn. Bản scan và tệp gửi nguyên thì giữ cách làm cũ.

### Khi hỏng

| Chuyện gì | Xử lý |
|---|---|
| Embedding lỗi hoặc quá 20 giây | Chỉ tìm theo từ khoá, ghi `error_log`, vẫn trả lời |
| Database lỗi lúc lưu hoặc đọc đoạn | Cắt tệp như hiện tại, ghi `error_log` |
| Người dùng bấm Dừng lúc đang nạp | Dừng gọi embedding, không lưu dở |
| Hai lượt cùng nạp một tệp | Lưu trong một transaction, lượt sau gặp trùng thì bỏ qua |

Lỗi embedding **không được** đi vào `recordCooldown`, cùng lý do với model Ollama khác.

## Lưu dữ liệu

| Bảng | Cột chính |
|---|---|
| `documents` | `id`, `user_id`, `chat_id`, `path`, `embedding_model`, `chunker_version`, `total_pages`, `chunk_count`, `last_used_at` |
| `document_chunks` | `id`, `document_id`, `position`, `page_from`, `page_to` (trống nếu không phải PDF), `content`, `embedding halfvec(1024)` |

- `documents` duy nhất theo (`path`, `embedding_model`, `chunker_version`). Có hàng nghĩa là đã nạp xong.
- `embedding_model` là chỗ chừa cho model khác. Vector của hai model không so được với nhau, nên mọi
  câu tìm đều lọc theo cột này. Embedding của Gemini cũng cho chọn 1.024 chiều.
- `chunker_version` tăng khi đổi cách cắt, để không dùng nhầm đoạn cũ.
- `chat_id` trỏ tới `chats` với `ON DELETE CASCADE`: xoá đoạn chat hay tài khoản là mất luôn các đoạn.
- Bật RLS và **không** khai policy nào, như các bảng hệ thống khác. Mọi câu đọc trong code đều lọc
  theo `user_id` và `chat_id`.
- Đây là **bộ nhớ đệm**, mất thì nạp lại từ tệp gốc. Mỗi người tối đa 10.000 đoạn (khoảng 35 MB),
  vượt thì xoá tệp lâu không dùng nhất. Gói miễn phí của Supabase chỉ có 500 MB database.
- Migration bật `vector` trong schema `extensions` như các extension khác. Postgres dùng cho test và
  CI đổi sang image `pgvector/pgvector:pg17`.

Lượt gọi embedding được đếm vào `token_usage` với `kind` mới là `embed`.

## Đánh giá

### Bộ đề

- **50 câu có đáp án**: 10 câu để chỉnh, 40 câu để chấm. Không được chỉnh theo 40 câu chấm, nếu không
  điểm chỉ nói rằng mình đã học thuộc đề.
- 40 câu chấm chia ra:

| Loại | Số câu | Ví dụ |
|---|---|---|
| Tra một chi tiết, hỏi bằng từ khác tài liệu | 18 | "nghỉ đẻ được mấy tháng" |
| Tra theo số, mã, tên riêng | 6 | "Điều 139 nói gì" |
| Cần gom từ nhiều chỗ | 6 | "so sánh hai loại hợp đồng" |
| Tài liệu không có đáp án | 6 | Để xem model có bịa không |
| Tệp ngắn | 4 | Để chắc phần đang tốt không tệ đi |

- Mỗi câu ghi sẵn: câu hỏi, các ý bắt buộc phải có, trang đúng, loại câu.
- Đáp án rải đều từ đầu tới cuối tài liệu dài. Dồn vào phần đầu thì Nova hiện tại được lợi, dồn vào
  phần cuối thì RAG được lợi.
- **Tài liệu**: Bộ luật Lao động 2019 (văn bản luật không thuộc diện bảo hộ quyền tác giả), tài liệu
  trong `docs/` của dự án, và một tệp Word cùng một tệp kiểu slide do tui tự soạn. Repo đang công
  khai nên **không** đưa giáo trình hay tệp của người dùng vào.
- Muốn thử với slide thật của DUC thì để trong `eval/private/`, thư mục này không lên GitHub.

### Bốn cấu hình được so

| | Đọc tài liệu cách nào |
|---|---|
| Nova hiện tại | Cắt ở 10.000 token |
| Nova có RAG | `bge-m3` + từ khoá |
| Gemini hiện tại (bậc Nhanh) | Nguyên tệp |
| Gemini có RAG (bậc Nhanh) | `gemini-embedding-2` + từ khoá, chỉ trong script |

Thêm một lần chạy phụ: **Nova không được đưa tài liệu**. Model có thể đã học Bộ luật Lao động từ trước,
nên phải biết bao nhiêu câu nó trả lời đúng bằng trí nhớ. (Bổ sung lúc viết kế hoạch.)

### Chấm

- **Tìm đúng trang**: trang đúng có nằm trong các đoạn gửi đi không.
- **Trả lời đúng**: máy so các ý bắt buộc, rồi người đọc lại **mọi** câu bị chấm sai và 6 câu không có
  đáp án. Không dùng AI chấm AI ở đợt này: bản thân giám khảo cũng phải được kiểm chứng, và nó tốn
  hạn mức Gemini.
- **Nêu đúng trang** trong câu trả lời.
- **Thời gian** tới chữ đầu tiên, **token** vào và ra.

Mỗi câu chạy một lần. Model không trả lời giống hệt nhau mỗi lần, nên lệch 1–2 câu coi như bằng nhau.

Script gọi đúng các hàm app đang dùng, không viết lại, nếu không điểm số sẽ nói về một thứ khác app.
Nó chạy bằng tay, **không** nằm trong CI, vì tốn GPU và hạn mức Gemini. Nó tự giãn nhịp dưới 100 đoạn
mỗi phút. Hạn mức Gemini dùng chung với app, nên chạy lúc không có ai chat.

### Quyết định bằng số nào (chốt trước khi đo)

- **Bật RAG cho Nova** khi: đúng thêm ít nhất 6 trên 40 câu, và 4 câu tệp ngắn không câu nào từ đúng
  thành sai.
- **Đáng cân nhắc RAG cho Gemini** khi: đúng không kém quá 2 câu so với đọc nguyên tệp, và tốn không
  quá nửa số token.

Không đạt thì ghi đúng như vậy vào báo cáo.

## Chia thành 4 PR

| PR | Nội dung | Người dùng thấy gì |
|---|---|---|
| 1 | Bộ đề, script chấm, điểm của Nova và Gemini hiện tại | Không đổi |
| 2 | Cắt đoạn, hai bảng mới, nạp và tìm đoạn, có test | Không đổi |
| 3 | Gắn vào chat cho Nova và Nova Code | Hỏi được mọi trang của tệp dài |
| 4 | Chấm lại đủ 4 cấu hình, viết `docs/danh-gia-rag.md` | Có báo cáo cho CV |

**Việc cần DUC đồng ý lúc tới nơi**: chạy migration trên Supabase thật (PR 2), thêm `bge-m3` vào GPU
trên Modal (trước khi merge PR 3).

## Để người viết code tự quyết

- Tên tệp, tên hàm, cách chia module. Phần cắt đoạn, BM25 và gộp xếp hạng nên là hàm thuần để dễ test.
- Danh sách từ khoá nhận ra câu hỏi về cả tệp.
- Số 8 đoạn, 900 ký tự, 60 ký tự là điểm bắt đầu, được chỉnh bằng 10 câu dành riêng.
- `bge-m3` mới được đo qua `/api/embed` của Ollama. App đi qua `/v1`, nên phải thử lại đường đó trước.
