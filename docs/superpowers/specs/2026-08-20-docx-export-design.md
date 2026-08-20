# Xuất cuộc trò chuyện sang tệp Word (.docx)

Ngày 20/08/2026. Mục "Xuất sang Tài liệu" trong menu đoạn chat.

## Hiện trạng

Đây là mục **cuối cùng** còn nối vào `notYetBuilt` (`chat-menu.tsx`). Sau việc này,
mọi mục trong menu đều làm việc thật, và hàm `notYetBuilt` cùng comment giải thích
nó sẽ bị gỡ hẳn.

## Quyết định nền: tệp .docx tải về, KHÔNG phải Google Doc thật

Ba phương án đã được cân nhắc, ghi lại đủ ba để sau này không ai mở lại cuộc bàn
này từ đầu.

**Google Doc thật trong Drive** — giống Gemini nhất, và bị loại. App đang đăng
nhập Google qua Supabase, nhưng Supabase không giữ refresh token có quyền Drive,
nên phải dựng một luồng OAuth thứ hai: tự lưu token, tự làm mới, cộng với việc
khai báo trong Google Cloud và qua màn duyệt ứng dụng của Google. Phần lớn công
việc đó nằm ngoài repo và chỉ chủ dự án làm được.

**Tệp `.md`** — rẻ nhất, và cũng bị loại. Mục menu ghi "Xuất sang **Tài liệu**".
Một tệp markdown mở ra là văn bản thô; người dùng bình thường không gọi đó là tài
liệu. Repo này đã phải gỡ nút "Thêm từ Drive" vì bấm vào không đúng như hứa
(commit `468b35b`) — xuất ra `.md` là phiên bản nhẹ hơn của cùng lỗi đó.

**Tệp `.docx`** — chọn cái này. Nó là tài liệu thật, mở được bằng Word, WPS, và
**Google Docs cũng mở trực tiếp** — nên vẫn tới được đúng đích, chỉ thêm một bước
tải lên. Nó dùng lại gần hết phần đắt nhất mà tính năng PDF đã làm.

Nếu sau này làm tích hợp Google Docs thật, tầng phân tích markdown và bộ dựng
docx ở đây đều dùng lại được; chỉ bước cuối đổi từ "trả tệp về" thành "đẩy lên
Drive".

## Chia sẻ bộ PHÂN TÍCH, không chia sẻ bộ DỰNG

Đây là quyết định kiến trúc quan trọng nhất, và nó dễ bị hiểu ngược.

Bài học của repo từ tính năng PDF là "một nội dung, một bộ render". Nhưng bài học
đó nói về việc **hiểu markdown**, không phải việc dựng đầu ra. Comment sẵn có
trong `markdown-to-pdf.tsx` nói đúng điều này: *dùng ĐÚNG bộ parser mà
react-markdown dùng trên màn hình (unified + remark-parse + remark-gfm)* — vì nếu
mỗi bên tự parse một kiểu, hai bên sẽ hiểu khác nhau về cùng một đoạn chữ.

Hàm parse đó hiện là hàm riêng nằm trong `markdown-to-pdf.tsx`. Tách nó ra
`src/lib/markdown/parse-markdown.ts` để cả ba đường — màn hình, PDF, docx — cùng
một nguồn.

**Bộ dựng thì tách hẳn.** Cây cú pháp → component `@react-pdf` và cây cú pháp →
đối tượng `docx` không có gì chung ngoài hình dạng vòng lặp: kiểu dữ liệu đầu ra,
cách xếp chồng, cách đặt kiểu chữ đều khác nhau hoàn toàn. Gộp chúng sau một tầng
trừu tượng chung sẽ đẻ ra thứ khó hiểu hơn cả hai bộ cộng lại, và mỗi lần sửa một
định dạng lại phải lo mình vừa làm hỏng định dạng kia.

## Nội dung: giống hệt bản PDF, trừ đúng một chỗ

Không phát minh lại quyết định nào — bản PDF đã cân nhắc từng cái:

- Trần **500 tin nhắn** mỗi lần xuất (`MAX_EXPORTED_MESSAGES`). Lý do trong route
  PDF: cột `attachments` chứa data URL, không có trần thì một cuộc trò chuyện
  nhiều ảnh đủ làm chết tiến trình Node, kéo theo cả request của người khác.
- Nhúng ảnh với trần **10MB** cho toàn tài liệu (`MAX_EMBEDDED_IMAGE_BYTES`).
  Ảnh vượt trần hiện dưới dạng chú thích chữ, như bản PDF.
- Nhãn lượt nói **"Người dùng:" / "NovaChat:"**.
- Tiêu đề và ngày ở đầu tài liệu. **Không đánh số trang** — bản PDF cố tình bỏ.
- Tên tệp theo đúng cách route PDF ghép: hai dạng trong `Content-Disposition`,
  `filename=` đã bỏ dấu cho trình duyệt cũ và `filename*` (RFC 5987) giữ nguyên
  tiếng Việt, cùng múi giờ với ngày in trong thân tài liệu.

**Chỗ khác duy nhất: emoji.** Bản PDF gọi `stripEmoji` vì font nhúng không có
glyph cho emoji, để lại ô vuông trắng. Word có sẵn font emoji, nên bản docx
**giữ nguyên emoji**. Ghi rõ ở đây vì nhìn hai bộ dựng cạnh nhau, chỗ này trông
như quên gọi một hàm — nó không phải quên.

## Một cái bẫy nhỏ ở phía client

`filenameFromContentDisposition` trong `chat-menu.tsx` đọc tên tệp từ header, và
giá trị dự phòng của nó là chuỗi cứng `"cuoc-tro-chuyen.pdf"`. Dùng lại nguyên si
cho docx thì mọi lần header lỗi định dạng sẽ cho ra một tệp Word **mang đuôi
.pdf** — thứ Windows sẽ mở bằng trình đọc PDF rồi báo hỏng. Giá trị dự phòng phải
thành tham số.

## Tệp

| Tệp | Việc |
|---|---|
| `src/lib/markdown/parse-markdown.ts` (**tạo**) | Bộ phân tích dùng chung, tách từ `markdown-to-pdf.tsx` |
| `src/lib/pdf/markdown-to-pdf.tsx` (**sửa**) | Dùng bộ phân tích tách ra, bỏ bản riêng |
| `src/lib/docx/markdown-to-docx.ts` (**tạo**) | Cây cú pháp → đối tượng `docx` |
| `src/lib/docx/chat-document.ts` (**tạo**) | Khung tài liệu: tiêu đề, ngày, từng lượt nói, tệp đính kèm |
| `src/app/api/chat/[chatId]/docx/route.ts` (**tạo**) | Route tải xuống |
| `src/components/chat/chat-menu.tsx` (**sửa**) | Nối mục menu, tham số hoá tên tệp dự phòng, gỡ `notYetBuilt` |

Thêm một phụ thuộc: **`docx`** (dolanmiu). API của nó — `Document`, `Paragraph`,
`HeadingLevel`, `Table`/`TableRow`/`TableCell`, `ImageRun`, `Packer.toBuffer` —
khớp gần một-một với những gì `@react-pdf/renderer` đang làm, kể cả việc trả về
`Buffer` để route gửi thẳng đi.

## Phạm vi của bộ dựng markdown

Bản PDF xử lý các loại nút sau; bản docx phải phủ đúng chừng đó, không hơn:

đoạn văn, tiêu đề, danh sách (có thứ tự và không), khối code, trích dẫn, bảng,
đường kẻ ngang, chữ đậm, chữ nghiêng, gạch ngang, code trong dòng, liên kết, ảnh,
xuống dòng cứng.

Chú thích cuối trang (`footnote`) và tham chiếu (`definition`, `linkReference`,
`imageReference`) bản PDF có xử lý; bản docx **cũng phải xử lý**, vì cùng một
đoạn chat có thể chứa chúng và người dùng sẽ so hai tệp với nhau.

## Kiểm

Khác việc bố cục điện thoại, phần lõi ở đây **kiểm tự động được và phải kiểm**:
hàm cây-cú-pháp → docx là hàm thuần, không chạm database, không cần trình duyệt.

Bài học từ tính năng PDF: ba lỗi nặng nhất đều lọt qua tsc/lint/build và chỉ lộ
khi có người dùng thật. Nên test phải đi theo **từng loại nút markdown** — tiêu
đề, danh sách lồng nhau, bảng, khối code, liên kết, chữ đậm — chứ không phải một
test "chạy không lỗi".

Và một bước không có gì thay thế được: **mở tệp `.docx` thật bằng Word hoặc
Google Docs**. Một buffer hợp lệ về mặt zip không có nghĩa là tài liệu mở ra đúng;
đây chính là loại lỗi mà tsc và lint không bao giờ bắt được.

## Ngoài phạm vi (cố ý)

- **Tích hợp Google Docs thật** — lý do ở phần đầu.
- **Chọn khoảng tin nhắn để xuất.** Cả đoạn hoặc không, như bản PDF.
- **Tuỳ chọn kiểu chữ, khổ giấy, mục lục.** Tài liệu xuất ra để đọc và sửa tiếp,
  không phải để in ấn chuyên nghiệp.
- **Xuất nhiều đoạn chat cùng lúc.** Chưa ai cần.
