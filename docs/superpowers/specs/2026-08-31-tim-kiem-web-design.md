# Tìm kiếm web cho câu trả lời

Ngày 31/08/2026. Nhánh `tim-kiem-web`.

## Hiện trạng

Model chỉ biết những gì nằm trong dữ liệu huấn luyện. Hỏi giá vàng hôm nay, tin
tức tuần này, hay phiên bản mới nhất của một thư viện thì nó hoặc từ chối, hoặc
trả lời bằng thông tin cũ mà **không có gì báo cho người dùng biết là cũ**. Đó
mới là phần đắt: một con số sai trông y hệt một con số đúng.

## Đã đo, không phải phỏng đoán

Trước khi thiết kế, đã gọi API thật của dự án bằng
`google.tools.googleSearch({})` trên `@ai-sdk/google@3.0.79`:

- Hỏi "Giá vàng SJC hôm nay bao nhiêu?" → model **tự chạy 3 truy vấn**
  (`giá vàng SJC hôm nay`, `giá vàng SJC hiện tại`, `giá vàng SJC mới nhất`) và
  trả về số liệu **cập nhật lúc 16:10 cùng ngày**.
- Hỏi một câu không cần tra cứu → `webSearchQueries` rỗng. Model tự quyết, không
  cần ai bật tắt.
- `groundingChunks` trả về 3 nguồn: `giavang.org`, `pnj.com.vn`, `laodong.vn`.
- `groundingSupports` có 6 mục — đủ để làm chú thích `[1][2]` nếu sau này muốn.

Hai điều bất ngờ, cả hai đều ảnh hưởng thiết kế:

1. **5 trên 6 model trong chuỗi dự phòng trả "exceeded your current quota"** vào
   lúc đo (16:20 ngày 31/08). Chỉ `gemini-2.5-flash` còn chạy. Hạn mức ngày là
   thứ có thật và đã chạm trần trong ngày làm việc bình thường.
2. **Nguồn trả về là tên miền + link chuyển tiếp của Google**
   (`vertexaisearch.cloud.google.com/grounding-api-redirect/...`), không phải URL
   gốc. Không đổi được, nên giao diện phải chấp nhận điều đó.

## CẬP NHẬT 31/08 — hạn mức đổi hẳn thiết kế

Chủ dự án mở AI Studio và con số ở đó lật ngược một kết luận trong spec này.
Phần **Tools → Search grounding** không liệt kê theo model mà theo HỌ:

    Gemini 2      0 / 1.5K
    Gemini 2.5    3 / 1.5K
    Gemini 3      0 / 0
    Default       0 / 1.5K

**Toàn bộ Gemini 3.x có 0 hạn mức tìm kiếm.** Những dòng `0 / 500` trong cùng
bảng là của **Map grounding**, một tool khác — rất dễ nhìn nhầm.

Đã kiểm bằng thí nghiệm tách biến, cùng model cùng câu hỏi:

    OK    gemini-3.5-flash-lite KHÔNG tool  → "Chào"
    HỎNG  gemini-3.5-flash-lite CÓ tool     → "You exceeded your current quota"

Nên phần "5/6 model cạn hạn mức ngày" ở mục đo bên dưới là **kết luận sai** —
chúng không cạn, chúng chưa từng có hạn mức tìm kiếm. Giữ nguyên đoạn đó để
thấy sai ở đâu.

### Hệ quả: KHÔNG bật tool vô điều kiện

Bật cho mọi model thì mọi lượt chat trả 429, `recordCooldown` đọc 429 thành
"model này hỏng" rồi cấm lần lượt từng mắt xích cho tới khi cạn chuỗi, và người
dùng thấy `ALL_MODELS_EXHAUSTED` — app chết hoàn toàn vì đúng một dòng `tools:`.

### Thiết kế đã sửa

1. `ModelChainLink` thêm cờ `supportsSearch?: boolean`, đặt `true` cho **duy
   nhất** `gemini-2.5-flash`.
2. Chuỗi bậc **Thông minh** đưa `gemini-2.5-flash` lên **đầu**, ba model cũ lùi
   xuống làm dự phòng. Bậc Thông minh vì thế luôn tra cứu được, không cần nút.
3. Route chỉ gửi `tools` khi model được chọn có cờ đó. Chuỗi rơi xuống mắt xích
   không hỗ trợ thì lượt đó không tìm kiếm — vẫn trả lời bình thường.
4. Bậc **Nhanh** không đổi và không có tìm kiếm.

Cái giá, nói rõ: bậc Thông minh nay dùng một model cũ hơn cho **mọi** câu hỏi,
kể cả câu không cần tra cứu. Chủ dự án đã chọn đánh đổi đó để giữ được hành vi
"model tự quyết, không có nút bật/tắt".

Hạn mức 1,5K lượt tìm kiếm/ngày rộng hơn nhiều so với trần 80 lượt Thông
minh/ngày của `rate-limit.ts`, nên tìm kiếm sẽ không phải chỗ cạn trước.

## Cái bẫy lớn nhất của món này

`sendSources` trong `toUIMessageStream` **mặc định là `false`**.

Không đặt nó thì: model vẫn tìm kiếm, câu trả lời vẫn đúng và vẫn mới, nhưng
nguồn **không bao giờ tới client**. Không lỗi, không cảnh báo, không test nào
đỏ. Tính năng trông như đã xong trong khi phần kiểm chứng — lý do duy nhất
người ta tin một con số — thì không tồn tại.

Đây là cùng một hình dạng với `inlineStoredFileParts` (AGENTS.md): bỏ đi thì
đính ảnh vẫn "chạy", model chỉ trả lời về một tấm ảnh nó chưa từng nhận.

## Phạm vi

**Có:** tìm kiếm web của Google, model tự quyết khi nào dùng; hiện nguồn dưới
câu trả lời; lưu nguồn xuống database; đưa nguồn vào bản xuất PDF/Word và link
chia sẻ.

**Không:** khung tool calling tự viết, `urlContext` (đọc URL người dùng dán),
`codeExecution`, chú thích `[1][2]` trong thân bài, và nút bật/tắt tìm kiếm.
Bốn thứ đầu là tính năng riêng; cái cuối cố ý không làm vì chủ dự án muốn hành
vi giống Gemini — model tự quyết.

## Thiết kế

### 1. Bật tìm kiếm — `src/app/api/chat/route.ts`

```
streamText({ ..., tools: { google_search: google.tools.googleSearch({}) } })
toUIMessageStream({ ..., sendSources: true })
```

Tên tool **bắt buộc** là `google_search` (tài liệu của provider nói rõ). Không
thêm tool nào khác: mỗi tool thêm vào là một nhánh nữa mà `onFinish` phải hiểu.

### 2. Nguồn đi theo đường ống sẵn có

`source-url` là một loại `UIMessagePart` chuẩn của `ai@6`, ngang hàng với
`text` và `file`. Nghĩa là nguồn tự chảy qua stream, qua state của `useChat`, và
có mặt trong `responseMessage.parts` ở `onFinish` — **không cần kênh dữ liệu
riêng, không cần đụng `DefaultChatTransport`**.

Hình dạng: `{ type: "source-url", sourceId, url, title? }`.

### 3. Lưu — migration mới

Cột `sources jsonb` (cho phép NULL) trên `messages`, cùng khuôn với
`attachments`:

```ts
export type MessageSource = { url: string; title: string };
```

Export từ `src/db/schema.ts` theo đúng lệ của `MessageAttachment` — dự án không
có `src/types/`.

- **Ghi:** trong `onFinish`, lọc `responseMessage.parts` lấy `source-url`.
  Không có nguồn thì để **NULL**, không ghi mảng rỗng.

  (Bản đầu của spec này viết rằng NULL và `[]` nên mang hai nghĩa khác nhau —
  "không tìm kiếm" và "tìm mà không ra". Bỏ, vì dữ liệu không đỡ nổi lời hứa
  đó: từ danh sách part ta không phân biệt được hai trường hợp, cả hai đều cho
  ra mảng rỗng. Muốn phân biệt thì phải lưu thêm `webSearchQueries`, mà giao
  diện đã chốt là chỉ hiện chip nguồn nên chưa cần. Một cột mang hai nghĩa mà
  không ai điền đúng được nghĩa thứ hai thì tệ hơn một cột chỉ mang một nghĩa.)
- **Đọc lại:** `toUIMessage` trong `src/lib/chat-ui-message.ts` dựng lại các
  part `source-url`. Đây là hàm dùng chung cho cả tin nhắn tải lúc mở trang lẫn
  tin cũ tải khi cuộn lên — chính chú thích sẵn có của nó đã cảnh báo rằng hai
  bản chép riêng sẽ lệch nhau.
- **Chia sẻ công khai:** `SharedMessage` thêm `sources`. `shared_chats.messages`
  là bản sao đông cứng (AGENTS.md), nên nguồn phải được chép vào lúc tạo link,
  không tính lại sau.

Migration viết bằng `drizzle-kit generate`. Cột mới trên bảng sẵn có nên
**không** cần RLS viết tay, nhưng vẫn phải có mục trong `meta/_journal.json` —
drizzle-kit tự thêm cho migration nó sinh ra.

### 4. Hiện — `src/components/chat/chat-message.tsx`

Một hàng chip dưới câu trả lời, nhãn là **tên miền**, bấm mở link trong tab mới.
Hiện **hết** nguồn, không cắt bớt: đo thực tế chỉ 3 nguồn, và cắt bớt là bỏ đi
đúng thứ người ta cần để kiểm chứng.

Không có nguồn thì không dựng gì cả — không chừa chỗ trống, không hiện dòng
"không có nguồn".

### 5. Bản xuất PDF và Word

Thêm mục "Nguồn" cuối mỗi câu trả lời **có** nguồn. Cả hai bộ dựng đọc từ cùng
một mảng `MessageSource[]`, nhưng dựng riêng — theo đúng luật của dự án: chia sẻ
phần phân tích, không chia sẻ phần dựng.

### 6. Hạn mức

**Không đổi cách đếm.** `rate-limit.ts` đếm lượt gọi model, và tìm kiếm không
tạo thêm lượt gọi model nào — nó nằm trong cùng một lượt.

Nhưng Google tính grounding theo **hạn mức riêng** mà chỉ chủ dự án xem được
trên AI Studio. Nếu hạn mức đó cạn trước hạn mức chat, triệu chứng sẽ là lỗi
429 chỉ xuất hiện với những câu hỏi cần tra cứu — và `model-cooldown.ts` sẽ
hiểu nhầm thành "model này hỏng" rồi cấm nó. **Đây là rủi ro đã biết, chưa đo
được, và phải theo dõi ngay sau khi bật.**

### 7. `searchEntryPoint` — cố ý CHƯA làm

Google trả kèm một khối HTML gợi ý tìm kiếm, và điều khoản Grounding with Google
Search yêu cầu hiển thị nó. Chưa làm ở đợt này vì ba lý do: app chưa deploy công
khai nên điều khoản chưa ràng buộc ai; khối đó mang CSS riêng của Google và sẽ
lạc lõng trong giao diện hiện tại nên làm vội là làm hai lần; và agent không
đăng nhập được để nhìn nó dựng ra sao.

**Ghi thành mục CHẶN trong danh sách ngày deploy**, không phải một ghi chú mờ.

## Test

| Tầng | Kiểm gì | Môi trường |
|---|---|---|
| `chat-ui-message.ts` | `toUIMessage` dựng lại part `source-url` từ cột `sources` | node |
| route | `onFinish` ghi nguồn xuống database; không có nguồn thì để NULL | node + Postgres |
| chia sẻ | nguồn được chép vào `shared_chats` | node + Postgres |
| `chat-message.tsx` | hàng chip hiện đúng số nguồn; không có nguồn thì không dựng gì | **jsdom** |
| bản xuất | mục "Nguồn" có mặt trong PDF và Word | node |

Mỗi bài đều phải được kiểm bằng cách **phá code cho nó đỏ** trước khi tin.

Bài đáng giá nhất là bài canh `sendSources: true`: bỏ dòng đó đi thì phải có
test đỏ, vì đó là thứ duy nhất đứng giữa "tính năng chạy" và "tính năng trông
như chạy".

## Rủi ro đã biết

1. **Hạn mức grounding riêng** — mục 6. Chưa đo được từ đây.
2. **Model trong chuỗi dự phòng có thể không hỗ trợ tool này.** Lúc đo, 5/6
   model đã cạn hạn mức nên **chưa xác nhận được** model nào hỗ trợ. Phải đo lại
   vào đầu ngày, khi hạn mức đã reset, trước khi bật cho tất cả các bậc.
3. **Link nguồn đi qua redirect của Google**, không phải URL gốc — người dùng
   thấy tên miền nhưng địa chỉ thật khi bấm là của Google.
