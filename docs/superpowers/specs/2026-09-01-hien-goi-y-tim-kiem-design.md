# Hiển thị gợi ý tìm kiếm của Google

Ngày 01/09/2026. Nhánh `hien-goi-y-tim-kiem`.

## Hiện trạng

Khi model tra web, Google gửi về một khối `groundingMetadata` chứa HAI thứ khác
nhau:

- `groundingChunks` — **nguồn**: những trang đã được dùng để trả lời. App đang
  dùng cái này, chính là dãy chip tên miền dưới câu trả lời.
- `searchEntryPoint.renderedContent` — một đoạn **HTML dựng sẵn** chứa các ô
  "Google Search Suggestions": chính những câu tìm kiếm mà model đã gõ vào
  Google, bấm được để mở kết quả gốc.

Thứ hai chưa bao giờ được đọc tới. `grep` toàn bộ `src/` không ra một dòng nào
nhắc tới `searchEntryPoint`.

Grounding là Google cho dùng kết quả Google Search trong một hạn mức. Đổi lại,
điều khoản của họ buộc hiển thị khối gợi ý đó mỗi khi hiện một câu trả lời có tra
web — nó là phần ghi công cho Google.

**Không có gì hỏng khi thiếu nó.** Không lỗi, không cảnh báo, không test nào đỏ.
Đó chính là lý do `AGENTS.md` phải ghi nó lại bằng tay như một việc chặn deploy
công khai: nó vô hình với mọi công cụ tự động.

> Lưu ý về nguồn của yêu cầu này: nội dung điều khoản được lấy theo dòng ghi sẵn
> trong `AGENTS.md`, chưa mở lại trang điều khoản hiện hành của Google để đối
> chiếu. Nếu sau này cần lý lẽ chắc chắn thì phải đọc lại bản mới nhất.

## Đã kiểm, không phải phỏng đoán

Trước khi thiết kế, đã mở định nghĩa kiểu trong `node_modules` (`ai@6.0.191`,
`@ai-sdk/google@3.0.79`):

- `StreamTextResult.providerMetadata` là `PromiseLike<ProviderMetadata | undefined>`
  — đọc được ngay trong `onFinish` sẵn có, không cần thêm callback nào.
- `@ai-sdk/google` export sẵn kiểu `GoogleGenerativeAIProviderMetadata`, trong đó
  `groundingMetadata.searchEntryPoint.renderedContent` là `string`.
- App **chưa** dùng class `container`, `chip`, `carousel` ở đâu cả, nên nguy cơ
  đụng CSS hiện tại thấp — nhưng xem phần "Hiển thị" bên dưới, thấp không phải
  là không.
- Nguồn còn được sao chép vào `shared_chats` (`share-actions.ts:48`), nên đây là
  **4 nơi** phải chạm, không phải 3.

## Phạm vi

Lưu và hiển thị nguyên bản khối gợi ý tìm kiếm cho mỗi lượt trả lời có tra web,
ở cả trang chat lẫn trang chia sẻ.

**Không làm:** tự vẽ lại chip từ `webSearchQueries`, lưu cả cụm
`groundingMetadata`, làm chú thích `[1][2]` từ `groundingSupports`.

Việc tự vẽ chip bị loại vì một lý do dứt khoát: đẹp hơn và hợp tone app hơn thật,
nhưng khi đó nó không còn là thứ Google yêu cầu hiển thị nữa — làm xong mà vẫn
không đạt đúng mục đích đã bỏ công ra làm.

## Quyết định đã chốt

**1. Lưu vào một cột riêng, không phải chỉ hiện ở lượt đang chạy.** Điều kiện áp
dụng MỖI LẦN hiển thị câu trả lời, không phải chỉ lần đầu. Không lưu thì mở lại
đoạn chat cũ là mất khối đó, và trang chia sẻ — nơi người lạ xem, tức nơi điều
khoản quan trọng nhất — sẽ không bao giờ có nó.

**2. Cột `text`, không phải `jsonb` chứa cả `groundingMetadata`.** Lưu cả cụm thì
sau này làm chú thích `[1][2]` sẽ tiện, nhưng đó là thứ chưa ai cần, và nó phình
bảng lớn nhất hệ thống vì một khả năng chưa chắc dùng tới.

**3. Hiện luôn, không gập.** Nội dung giấu sau một cú bấm có thể không được tính
là "đã hiển thị". Đây là chỗ không đáng tiết kiệm diện tích.

**4. Dựng trong shadow DOM, không chèn thẳng vào trang.** Xem phần Hiển thị.

**5. Giữ NGUYÊN BẢN HTML của Google.** Không sửa, không lọc, không đổi style.

## Thiết kế

### 1. Dữ liệu và migration

Cột mới trên `messages`:

- `search_entry_point` text, nullable. `NULL` khi lượt đó không tra web.

**NULL chứ không phải chuỗi rỗng**, cùng luật với cột `sources`: từ dữ liệu không
phân biệt được "không tra cứu" với "có tra mà Google không trả về gì", nên cột
chỉ mang đúng một nghĩa.

Một migration duy nhất, do `drizzle-kit generate` sinh ra. Khác hẳn một bảng mới:
**không** cần RLS viết tay và **không** cần thêm tay mục journal, vì `messages`
đã có policy từ `0006` và thêm một cột không đổi gì về quyền.

`shared_chats.messages` là bản sao **đông lạnh** dạng jsonb, nên trường mới phải
được thêm vào lúc sao chép (`share-actions.ts`). Quên chỗ này thì mọi link đã
chia sẻ đều thiếu khối đó — đúng nơi cần nó nhất.

### 2. Lấy dữ liệu — `src/app/api/chat/route.ts`

Trong `onFinish` của `toUIMessageStream` đang có, ngay cạnh chỗ đã tính
`messageSources(responseMessage)`:

```ts
const meta = await result.providerMetadata.catch(() => undefined);
```

**`.catch` không phải tuỳ chọn.** Trên nhánh 429 → `MODEL_EXHAUSTED`, promise này
reject. Một unhandled rejection ở runtime serverless có thể giết tiến trình trước
khi lệnh ghi tin nhắn kịp chạm database — đúng cái bẫy mà `await cooldownWrite`
ngay phía trên đã phải xử lý một lần rồi.

Việc rút chuỗi ra khỏi metadata nằm trong một hàm THUẦN riêng,
`src/lib/search-entry-point.ts`:

```ts
export function searchEntryPointFrom(meta: ProviderMetadata | undefined): string | null
```

Tách ra vì cùng lý do với `messageSources`: đây là chỗ quyết định người dùng CÓ
THẤY khối đó hay không, mà route thì không kiểm được bằng một bài test nhỏ.

Hàm phải chịu được mọi hình dạng thiếu: không có `meta`, không có khoá `google`,
không có `groundingMetadata`, không có `searchEntryPoint`, và `renderedContent`
là chuỗi rỗng — tất cả đều trả `null`.

### 3. Hiển thị — shadow DOM

Một component client nhỏ, `src/components/chat/search-entry-point.tsx`: dựng một
shadow root rồi đặt HTML của Google vào đó.

Vì sao không `dangerouslySetInnerHTML` thẳng vào trang: HTML của Google đi kèm
thẻ `<style>` của chính họ, và CSS chèn vào trang là **toàn cục**. Hôm nay chưa
đụng vì app không dùng tên class chung chung như `container` hay `chip` — nhưng
đó là may, không phải thiết kế. Google đổi đoạn HTML đó lúc nào không ai báo, và
khi đụng thì triệu chứng sẽ hiện ra ở một chỗ hoàn toàn không liên quan. Shadow
DOM đóng hẳn cửa đó với khoảng 15 dòng, và vẫn giữ nguyên bản nên vẫn đúng điều
khoản.

Đặt ngay **dưới khối chip nguồn**, ở CẢ HAI nơi:

- `src/components/chat/chat-message.tsx`
- `src/app/share/[shareId]/page.tsx`

Khối chip nguồn vốn đã tồn tại hai bản — cố ý, vì trang chia sẻ không được kéo
theo bộ máy phản hồi/tạo lại/sửa. Khối mới này đi theo đúng luật đó: sửa một bên
thì phải sửa bên kia.

Tin nhắn cũ không có dữ liệu nên không hiện gì. Không cần chuyển đổi dữ liệu cũ.

### 4. Test

- `tests/search-entry-point.test.ts` — hàm thuần, mọi hình dạng thiếu ở trên đều
  phải ra `null`, và hình dạng đủ phải ra đúng chuỗi.
- Bài kiểm route: chuỗi thật sự được lưu xuống cột, theo khuôn
  `tests/chat-route-sources.test.ts` đã có.
- `tests/search-entry-point-render.test.tsx` (jsdom) — HTML vào đúng shadow root
  và **không** rò ra document. Bài này canh đúng thứ mà quyết định số 4 mua về;
  không có nó thì ai đó "dọn dẹp" shadow DOM đi cũng không có gì đỏ.

Theo luật của dự án, bài test component phải được chứng minh bằng cách phá code
sản xuất rồi xem nó đỏ, trước khi được tin.

## Rủi ro đã biết

- **Bốn nơi phải khớp nhau**: cột, route, hai chỗ hiển thị, và bản sao đông lạnh
  của trang chia sẻ. Chỗ dễ quên nhất là bản sao — nó không có test nào của giao
  diện canh, và nó lại đúng là nơi điều khoản quan trọng nhất.
- **Khối của Google mang style riêng** nên sẽ nhìn hơi lệch tông với phần còn lại
  của app. Đó là cái giá đã chấp nhận ở quyết định số 5, không phải lỗi cần sửa.
- **Yêu cầu này đến từ `AGENTS.md`, chưa đối chiếu lại điều khoản gốc.**
