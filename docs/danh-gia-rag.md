# Đánh giá RAG trên tài liệu dài

Đo ngày 23/12/2026, dòng "Nova, có RAG" đo lại ngày 24/12 sau khi đổi cách ghi số trang. Cách chạy lại và bộ đề: [`eval/README.md`](../eval/README.md).

## Vấn đề

Nova chạy trên GPU tự thuê, mỗi lượt chỉ đọc được khoảng 10.000 token tài liệu. Tệp dài hơn thì bị cắt từ đầu: với Bộ luật Lao động 94 trang, Nova chỉ thấy 16 trang. Hỏi về trang 65 thì Nova không có gì để đọc, và thường trả lời bừa với giọng chắc chắn.

## Cách làm

1. **Cắt** tài liệu thành đoạn khoảng vài trăm chữ, giữ số trang.
2. **Đổi** mỗi đoạn thành một vector bằng `bge-m3`, chạy trên cùng GPU với Nova, lưu vào Postgres (pgvector).
3. **Tìm** 8 đoạn hợp với câu hỏi nhất, bằng hai cách rồi gộp thứ hạng: gần nghĩa (vector) và trùng từ khoá (BM25).
4. **Gửi** cho Nova các đoạn đó kèm số trang, và nói rõ đây không phải cả tệp.

Tệp ngắn vẫn gửi nguyên. Câu "tóm tắt cả tệp" vẫn theo cách cũ, vì vài đoạn rời không tóm tắt được một cuốn sách. Gemini đọc được cả tệp nên trong app không dùng RAG.

## Kết quả

40 câu hỏi, 4 tài liệu, gọi model thật. Máy so chữ, sau đó đọc lại từng câu và sửa chỗ máy chấm sai.

| Cách trả lời | Đúng | Gửi đúng trang | Nêu đúng trang | Chờ chữ đầu, câu hỏi tiếp | Token vào mỗi câu |
|---|---|---|---|---|---|
| Nova, trước khi có RAG | 22/40 | 7/25 | 3/11 | 1,1 giây | 10.607 |
| **Nova, có RAG** | **37/40** | 24/25 | 21/24 | 4,5 giây | 2.353 |
| Gemini, đọc cả tệp (app đang dùng) | 40/40 | cả tệp | 4/25 | 8,3 giây | 50.276 |
| Gemini, có RAG (chỉ thử) | 40/40 | 25/25 | 25/25 | 2,0 giây | 2.289 |
| Nova, không đưa tài liệu | 6/40 | – | – | – | 295 |

Thời gian và token là số ở giữa. "Chờ chữ đầu" tính cả lúc đọc tệp và tìm đoạn. Hai cột trang chỉ tính những câu có số trang; cột "Nêu đúng trang" chỉ tính trong các câu trả lời đúng.

Theo từng loại câu:

| | Hỏi chi tiết | Hỏi đích danh | Ghép hai chỗ | Tài liệu không có | Tệp ngắn |
|---|---|---|---|---|---|
| Nova, trước | 7/18 | 4/6 | 4/6 | 3/6 | 4/4 |
| Nova, có RAG | 16/18 | 6/6 | 5/6 | 6/6 | 4/4 |

Cột "tài liệu không có" đáng chú ý: Nova giờ nói thẳng là không thấy, thay vì tự nghĩ ra một con số.

## Quyết định

Hai ngưỡng dưới đây chốt trước khi đo.

- **Nova: bật.** Cần đúng thêm ít nhất 6 câu và không hỏng câu tệp ngắn nào. Thực tế thêm 15 câu, tệp ngắn 4/4.
- **Gemini: đạt ngưỡng "đáng cân nhắc", nhưng chưa nên bật.** RAG không làm Gemini kém đi và chỉ tốn khoảng 1/20 số token. Nhưng Gemini đang đúng 40/40 nên không có gì để cải thiện, còn gói miễn phí chỉ cho đổi 100 đoạn mỗi phút: câu đầu tiên về bộ luật phải chờ hơn 3 phút. Nên xem lại khi app trả tiền cho Gemini theo token, hoặc khi cần nêu số trang (Gemini đọc cả tệp chỉ nêu đúng 4/25).

## Cái giá

- **Câu đầu tiên về một tệp dài vẫn chờ lâu**: khoảng 23 giây với bộ luật (298 đoạn, tính cả lúc nạp `bge-m3`), 9 giây với sổ tay 117 trang. Trước đây là 20–22 giây.
- **Câu hỏi tiếp chậm hơn trước**: 4,5 giây thay vì 1,1 giây. Trước đây Ollama nhớ sẵn phần đầu tệp nên trả lời nhanh, chỉ là hay sai. Giờ mỗi câu một bộ đoạn khác nhau nên không nhớ được.
- **Trong app thật còn chậm hơn số trong bảng.** Đo một lần ngày 23/12/2026, app chạy ở máy, database và Storage thật: câu hỏi tiếp chờ 9,7 giây, gồm 4,9 giây app chuẩn bị (kiểm tra đăng nhập, tải lại tệp, tìm đoạn qua mạng) và 4,8 giây model. Script chấm điểm đọc tệp từ đĩa và dùng database ngay trên máy nên không có phần mạng đó. Câu đầu tiên lúc GPU đang ngủ mất khoảng 85 giây.

## Sửa ngày 24/12: Nova nêu lệch một trang

Khi thử trong app thật, đáp án ở trang 65 mà Nova ghi 66. Mỗi trang trong đoạn trích khi đó chỉ có một dòng `--- Trang 65 ---` ở trên. Đáp án nằm cuối trang thì ngay dưới nó là dòng của trang 66, và Nova hay lấy số đứng gần hơn. Giờ số trang nằm ở cả hai đầu: `<trang 65>` … `</trang 65>`.

Đo bằng câu riêng để chỉnh, không dùng 40 câu chấm điểm. Mỗi câu hỏi lặp lại nhiều lần, vì cùng một prompt mà lượt này đúng 4/9, lượt sau đúng 8/9:

| | Cách cũ | Cách mới |
|---|---|---|
| Hai câu có đáp án sát ranh giới trang | 11/18 | 12/12 |
| Sáu câu thường, mỗi câu 4 lần | 18/24 | 24/24 |

Chưa hết hẳn: một câu thử vẫn ra trang 12 thay vì 11 ở cả 6 lần. Trong bộ chấm, một câu còn lệch 63 thành 64 và hai câu không nêu trang nào.

Một cách khác là ghi số trang vào đầu từng dòng. Nêu trang cũng đúng, nhưng Nova trả lời sai một câu khác ở cả 8/8 lần, nên không dùng.

Cũng ngày đó sửa một lỗi của máy chấm: nó bỏ sót số trang in đậm. Đếm lại thì lượt 23/12 của Nova là 23/24 chứ không phải 21/24, các dòng khác không đổi. Lượt mới là 21/24: một câu sai trang và hai câu không nêu, còn lượt cũ có hai câu nêu sai (một câu máy vẫn tính đúng vì còn nêu trang khác). Chênh hai câu ở một lượt chạy nằm trong mức may rủi, nên bảng lặp lại ở trên đáng tin hơn.

## Ba câu Nova còn sai

- **"Ô sin muốn nghỉ làm thì phải báo trước mấy ngày?"** Không tìm ra trang 65, vì luật viết là "người giúp việc gia đình". Nova có nói là không thấy trong các đoạn. Embedding của Gemini thì tìm ra.
- **"Nên thuê máy chủ đặt ở đâu?"** Không tìm ra đoạn nhắc Singapore, rồi Nova đưa lời khuyên chung chung thay vì nói không thấy.
- **"Mỗi người được hỏi Nova bao nhiêu lượt một ngày?"** Có đúng bảng trước mặt nhưng đọc nhầm sang hàng "mỗi phút", trả lời 6 thay vì 60. Câu này trước khi có RAG thì đúng.

## Những gì con số này chưa nói được

- Mỗi câu chỉ chạy một lần. Lệch một hai câu có thể là may rủi; lệch 15 câu thì không.
- Trong lượt Gemini có RAG, hai câu bị ngừng giữa chừng lúc mới viết 0 và 36 token. Lúc đó script chưa ghi lý do. Hỏi lại thì cả hai đều đúng, và 40/40 là tính sau khi hỏi lại. Không tính lại thì là 38/40, vẫn đạt ngưỡng.
- Câu s14 (so sánh thời hạn báo trước) được chấm đúng cho cả hai bên có RAG vì con số đúng, nhưng cả hai lấy 45 ngày từ điều luật dành cho phía công ty, trùng số với điều dành cho người lao động.
- Trong sổ tay khách sạn mỗi trang chỉ có một đoạn văn ngắn, 8 đoạn trải ra tới 30 trang, nên "gửi đúng trang" ở tệp này dễ đạt hơn tệp thật.
- Bộ đề chỉ có câu hỏi đơn. Câu hỏi tiếp kiểu "vì sao vậy?" được tìm kèm câu trước; phần này mới đo việc tìm trang trên bộ câu để chỉnh: ghép với câu trước khác chủ đề, vẫn ra đúng trang 18/18 lần.
