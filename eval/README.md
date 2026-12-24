# Chấm điểm model trên tài liệu dài

Trả lời một câu hỏi: khi người dùng đính một tệp dài và hỏi về một chi tiết bên trong, model trả lời đúng bao nhiêu câu? Có con số này thì mới biết RAG giúp được bao nhiêu, và có đáng bật không.

## Có gì ở đây

| Tệp | Để làm gì |
|---|---|
| `docs/` | 4 tài liệu mẫu, 3 tệp dài hơn phần Nova đọc được và 1 tệp ngắn |
| `questions.json` | 50 câu hỏi kèm đáp án và số trang |
| `ask.ts` | Dựng đúng thứ app gửi cho model, bằng chính các hàm của app |
| `search.ts` | Phần riêng của hai cấu hình có RAG: database Docker |
| `docker-db.env` | Địa chỉ database Docker, đè lên `DATABASE_URL` của `.env.local` |
| `run.ts` | Hỏi model thật từng câu, ghi vào `results/` |
| `grade.ts` | So câu trả lời với đáp án |
| `reviews.json` | Những câu máy chấm sai, người đọc lại và sửa điểm, có lý do |
| `report.ts` | In bảng điểm |
| `hotel.ts`, `build-docs.tsx` | Dựng hai tài liệu mẫu tự làm |
| `private/` | Tài liệu riêng để thử tại máy, không lên repo |

## Bộ đề

- 40 câu `score` để chấm, 10 câu `tune` để chỉnh thông số. **Không chỉnh gì theo 40 câu `score`**: làm vậy thì điểm cao lên mà app không tốt hơn.
- Năm loại: `detail` hỏi bằng lời thường, không dùng chữ của tài liệu (18), `lookup` hỏi đích danh số điều, mã, tên (6), `multi` cần ghép hai chỗ (6), `none` tài liệu không có đáp án nên phải nói là không có (6), `short` tệp ngắn, để biết thứ đang tốt có bị hỏng không (4).
- `so-tay-khach-san.pdf` là khách sạn bịa hoàn toàn. Bộ luật Lao động thì model có thể đã thuộc sẵn, nên có thêm cấu hình `nova-khong-tep`: hỏi mà không đưa tài liệu.
- Bộ luật Lao động lấy từ Công báo số 993+994 năm 2019. Luật đã được sửa sau đó: đây là tài liệu để thử model, đừng dùng để tra luật.

## Chạy

```
docker compose up -d --wait
npm run eval -- --config nova-rag
npm run eval -- --config gemini
npm run eval:report
npm run eval:report -- --wrong
```

- Năm cấu hình: `nova` (tệp dài bị cắt từ đầu, như trước khi có RAG), `nova-rag` (như app hiện tại), `gemini` (đọc cả tệp, như app ở câu đầu tiên về một tệp), `gemini-rag` (như app ở những câu sau, khi tệp đã nạp xong; câu đầu về bộ luật chờ nạp khoảng 3 phút), `nova-khong-tep` (không đưa tài liệu).
- Hai cấu hình có RAG lưu vector vào database Docker, nên cần lệnh đầu tiên. Đừng chạy `npm test` cùng lúc: test xoá sạch các bảng đó.
- Mỗi lần chạy đủ 40 câu mất 15–20 phút và gọi model thật: Nova tốn tiền thuê GPU, Gemini tốn 40 lượt trong hạn mức ngày của app.
- Bị ngắt giữa chừng thì chạy lại đúng lệnh đó, câu đã có được bỏ qua. Muốn hỏi lại từ đầu thì xoá tệp trong `results/`.
- Script không bao giờ ghi vào database thật và không nằm trong CI.
- Đừng dựng lại tài liệu mẫu sau khi đã có điểm: tài liệu khác thì điểm cũ và mới không so được.

## Cách chấm

Máy so chữ, không nhờ AI chấm. "06 tháng", "**6** tháng" và "sáu tháng" là một. Máy có thể chấm oan câu đúng nhưng viết khác, và cũng có thể cho điểm một câu trả lời kể ra đủ thứ rồi trùng may với đáp án. Vì vậy sau mỗi lượt phải đọc lại **mọi** câu trả lời, chỗ nào máy sai thì ghi vào `reviews.json`.

## Điểm mốc, 23/12/2026 (chưa có RAG)

| Cách trả lời | detail | lookup | multi | none | short | Tổng |
|---|---|---|---|---|---|---|
| Nova (qwen3:14b), đọc phần đầu tệp như app hiện tại | 7/18 | 4/6 | 4/6 | 3/6 | 4/4 | **22/40** |
| Gemini 3.5 Flash Lite, đọc cả tệp như app lúc đó | 18/18 | 6/6 | 6/6 | 6/6 | 4/4 | **40/40** |
| Nova, không đưa tài liệu | 3/18 | 0/6 | 2/6 | 1/6 | 0/4 | **6/40** |

- **Nova hỏng vì không được đọc, không phải vì đọc sai.** Nova chỉ thấy 16/94 trang của bộ luật và 80/117 trang của sổ tay khách sạn. 22 câu có đáp án trong phần được đọc, hoặc không có đáp án để tìm: đúng 18. 18 câu nằm ở phần bị cắt: đúng 4, và cả 4 là nhớ sẵn luật.
- **Lỗi nguy hiểm hơn là nói bừa.** Trong 14 câu sai ở phần bị cắt, Nova chỉ 3 lần nói là chưa đọc tới. 11 lần còn lại trả lời sai hoặc lạc đề với giọng chắc chắn, thường kèm số điều luật.
- **Tốc độ:** câu đầu về một tệp dài chờ Nova 20–22 giây (3 câu đo được), những câu sau về cùng tệp chỉ 1–2 giây vì Ollama nhớ phần đã đọc. RAG đổi đoạn trích theo từng câu nên sẽ mất lợi thế này: khi so sánh phải tính cả câu thứ hai.
- **Token:** Gemini đọc khoảng 50.000 token mỗi câu, Nova khoảng 10.600.
- Tệp Word chỉ dài hơn mức cắt một chút, mọi đáp án của nó đều nằm trong phần Nova đọc được. RAG giúp được bao nhiêu là nhìn ở bộ luật và sổ tay khách sạn.
- Gemini đã 40/40 nên bộ đề này chỉ đo được RAG làm Gemini kém đi hay không, không đo được nó tốt lên.
- Kết quả sau khi có RAG: [`docs/danh-gia-rag.md`](../docs/danh-gia-rag.md).
- Mỗi cấu hình mới chạy một lần. Chênh nhau một hai câu có thể chỉ là may rủi.
