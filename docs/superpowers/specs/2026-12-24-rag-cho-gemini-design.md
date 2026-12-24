# RAG cho Gemini: thiết kế

Ngày 24/12/2026. Trạng thái: **đã duyệt và đã làm**, chấm lại 39/40.

## Vì sao

Gemini đang đọc cả tệp ở mọi câu hỏi. Đúng 40/40, nhưng mỗi câu về tệp dài tốn khoảng 50.000 token, chờ khoảng 8 giây, và hiếm khi nêu số trang (4/25). Gửi vài đoạn liên quan thì còn khoảng 2.300 token và 2 giây, vẫn 40/40, nêu đúng trang 25/25 (`docs/danh-gia-rag.md`).

**Mục tiêu:** câu hỏi tiếp về tệp dài nhanh hơn, tốn ít token hơn, có số trang.

**Không được đánh đổi:**
- Không ai phải chờ lâu hơn bây giờ.
- Tệp có hình không bị đọc thiếu hình.
- Hết hạn mức embedding thì app vẫn trả lời như hiện nay.

**Không làm:** đổi cách Nova tìm đoạn, thêm giao diện mới.

## Các cách đã xét

| Cách | Được | Mất |
|---|---|---|
| **A. Embedding của Gemini, tạo vector ngầm (chọn)** | Không cần GPU, tìm đúng trang 25/25 | Hạn mức miễn phí, vector không dùng chung với Nova |
| B. `bge-m3` như Nova | Không vướng hạn mức, dùng chung vector | Đánh thức GPU, tốn tiền Modal, tìm sót câu "ô sin" |
| C. Embedding của Gemini, bắt người dùng chờ | Ít code nhất | Câu đầu về tệp 94 trang chờ hơn 3 phút |

DUC chọn A.

## Hạn mức (AI Studio, 24/12/2026)

`gemini-embedding-2`, gói miễn phí, tính chung cả app: **100 đoạn mỗi phút, 30.000 token mỗi phút, 1.000 đoạn mỗi ngày**. Mỗi câu hỏi cũng tốn 1.

Bộ luật 94 trang là 298 đoạn, khoảng 3 đoạn mỗi trang chữ. Vậy cả app nạp được khoảng 300 trang mỗi ngày. Nhiều hơn thì đọc cả tệp như hiện nay.

## Khi nào Gemini dùng đoạn trích

Phải đủ TẤT CẢ các điều sau, thiếu một điều là đọc cả tệp:

1. Các tệp của lượt cộng lại trên 10.000 token (khoảng 16 trang chữ dày). Cùng ngưỡng với Nova.
2. Câu hỏi không phải về cả tệp ("tóm tắt").
3. Câu hỏi không nhắc tới hình, biểu đồ hay bảng.
4. Tệp không có hình: PDF không có trang nào bị ảnh phủ từ 15%, không phải bản scan, không phải bộ slide có ảnh nền; Word không có ảnh.
5. Mọi tệp cần tìm đều đã có vector, và đổi được câu hỏi thành vector.

Điều 5 khác Nova. Nova thiếu vector thì tìm theo từ khoá, vì không đọc nổi cả tệp. Gemini đọc được cả tệp, nên thiếu là đọc cả tệp.

**Lối thoát:** người dùng viết "đọc cả tệp" thì luôn đọc cả tệp, kể cả khi có "Điều 115" trong câu. Khi không thấy câu trả lời trong đoạn trích, Gemini được dặn nói vậy và gợi ý câu này.

## Tạo vector ngầm

- Lượt nào thiếu điều 5 (nhưng đủ 1 và 4) thì đăng ký việc nạp bằng `after()` của Next, chạy sau khi câu trả lời đã gửi xong.
- Mỗi phút nạp tối đa 80 đoạn và 24.000 token, chừa 20 đoạn cho câu hỏi. Tệp 30 trang xong trong khoảng 2 phút, tệp 94 trang khoảng 4 phút.
- Mỗi ngày: cả app 900 đoạn, mỗi người 450. Đếm trong `usage_counters`. Không đủ chỗ cho TRỌN tệp thì không bắt đầu.
- Hai câu hỏi liền nhau không nạp một tệp hai lần: nhớ trong bộ nhớ máy chủ những tệp đang nạp.
- Xong hết mới lưu, trong một giao dịch, như hiện nay. Máy chủ khởi động lại giữa chừng thì lượt sau nạp lại từ đầu.
- Người dùng xoá đoạn chat lúc đang nạp: bỏ, không ghi lỗi.
- Gặp 429 thì chờ một phút rồi thử lại một lần. Vẫn hỏng thì thôi và ghi `error_log`. Không bao giờ gọi `recordCooldown`, kẻo model trả lời bị khoá oan.

## Sửa ở đâu

- `src/lib/rag/embed.ts`: chuyển embedding Gemini từ `eval/search.ts` vào, `eval/` dùng lại.
- `src/lib/rag/turn.ts`: luật chọn tệp của Gemini, trả về cả danh sách tệp cần nạp.
- `src/lib/rag/background.ts` (mới): nạp ngầm.
- `src/lib/pdf-text.ts`: hàm cho biết một tệp có hình không.
- `src/lib/rate-limit.ts`: bộ đếm embedding.
- `src/app/api/chat/route.ts`: nối vào cho bậc Nhanh và Thông minh, kể cả khi Nova tụt xuống Gemini.

Không cần migration: `documents.embedding_model` đã phân biệt vector của hai model. Token embedding vẫn ghi vào `token_usage`. Làm trong một PR.

## Kiểm tra

- Test cho từng điều 1–5, mỗi điều phá code phải đỏ. Test nạp ngầm: hết hạn mức, 429, xoá đoạn chat, hai câu hỏi liền nhau.
- Chấm lại Gemini có RAG trên 40 câu, vì từ lần chấm trước đã đổi cách ghi số trang và sẽ thêm lời gợi ý "đọc cả tệp". Tốn 40 lượt Gemini. **Chỉ bật khi đúng từ 39/40 và không bịa câu nào.**
- Thử trong app thật: câu đầu không chậm hơn, vài phút sau câu tiếp nhanh và có số trang, tệp có hình vẫn được đọc cả tệp.

## Giới hạn biết trước

- Biểu đồ vẽ bằng nét (Excel xuất ra) không được tính là ảnh, nên luật 4 bỏ sót. Hỏi mà không nhắc tới "biểu đồ" hay "bảng" thì có thể Gemini nói không thấy. Lối thoát là "đọc cả tệp".
- Bộ slide có ảnh nền luôn đọc cả tệp, nên không được lợi gì.
- Tìm sót đoạn thì câu trả lời thiếu, điều mà đọc cả tệp không gặp.
