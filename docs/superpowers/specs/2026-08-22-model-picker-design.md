# Chọn model cho cuộc trò chuyện

Ngày 22/08/2026. Trang `/chat`, `/chat/[id]` và `POST /api/chat`.

## Vấn đề

NovaChat chạy cứng một model duy nhất: `GEMINI_MODEL` trong `api/chat/route.ts:23`,
mặc định `gemini-3.5-flash-lite`, dùng cho cả câu trả lời lẫn việc đặt tiêu đề.

Hai hệ quả:

1. **Người dùng không đổi được chất lượng câu trả lời.** Mọi câu hỏi, dễ hay khó,
   đều chạy trên model rẻ nhất.
2. **Model đó hết lượt là app chết.** Không có đường lui. Đây là rủi ro thật với
   một dự án dùng để xin việc: link gửi cho nhà tuyển dụng có thể mở ra một trang
   báo lỗi.

Tài liệu này giải quyết cả hai bằng một tính năng: hai bậc chất lượng để người dùng
chọn, mỗi bậc là một **chuỗi model có thứ tự** tự tụt xuống khi model đầu hết lượt.

## Đã đo, đừng đo lại

Toàn bộ số liệu dưới đây lấy từ dashboard Google AI Studio của chủ dự án và từ
những lượt gọi API thật vào ngày 22/08/2026. Đừng suy lại từ trí nhớ, đừng lấy từ
kiểu dữ liệu của `@ai-sdk/google` (kiểu đó kết thúc bằng `(string & {})` nên nhận
mọi chuỗi — sai không báo lỗi lúc build, chỉ nổ lúc chạy).

### Hạn mức là của PROJECT, không phải của API key

Tài liệu Google ghi nguyên văn: *"Rate limits are applied per project, not per API
key."* Tạo thêm key trong cùng project **không** được thêm lượt nào. Chỉ project
khác mới có hạn mức riêng.

Hạn mức cũng tính **theo từng model**. Đây chính là thứ tính năng này khai thác.

### Bảy model đã gọi thật và trả lời được

| Model id | RPD | RPM | TPM |
|---|---|---|---|
| `gemini-3.5-flash-lite` | 500 | 15 | 250K |
| `gemini-3.1-flash-lite` | 500 | 15 | 250K |
| `gemini-3.7-flash` | 20 | 5 | 250K |
| `gemini-3.6-flash` | 20 | 5 | 250K |
| `gemini-3.5-flash` | 20 | 5 | 250K |
| `gemini-2.5-flash` | 20 | 5 | 250K |
| `gemini-3-flash-preview` | 20 | 5 | 250K |

### `gemini-2.5-flash-lite` đã chết — đây là bài học chính

Model này **có trong dashboard** (ghi hạn mức 20 RPD) và **có trong danh sách trả
về từ `GET /v1beta/models`**, nhưng gọi thật thì:

```
HTTP 404 NOT_FOUND
"This model models/gemini-2.5-flash-lite is no longer available to new users.
 Please update your code to use models/gemini-3.5-flash-lite"
```

Cả hai nguồn tra cứu đều sai; chỉ lượt gọi thật là đúng. **Thêm bất kỳ model nào
vào chuỗi mà chưa gọi thử một lần là làm sai quy trình này.**

### Model tạo ảnh: gói free được cấp 0 lượt

`gemini-3.1-flash-lite-image` trả về `HTTP 429 RESOURCE_EXHAUSTED`, không phải 404.
Model có thật, key thấy nó, nhưng free tier không được gọi. Nano Banana, Nano Banana
Pro, Veo, Lyria đều hiện `0 / 0` trong dashboard.

Điều này khép lại mục "image generation" trong backlog: nó cần **trả tiền**, không
phải cần đổi model.

### Dòng Flash tiêu token gấp 4,4 lần dòng Flash Lite

Cùng một prompt tầm thường, đo `usageMetadata`:

| | Flash Lite | Flash |
|---|---|---|
| Tổng token cho câu trả lời 1 chữ | 17 | 74–76 |

Chênh lệch là **thinking token** — dòng Flash suy nghĩ thầm trước khi trả lời, và
phần đó vẫn tính vào TPM. Vì vậy bậc "Thông minh" chạm trần TPM sớm hơn bậc "Nhanh"
dù hai bên cùng trần 250K. Đây là một lý do nữa để Flash Lite làm mặc định.

Khi gọi thử với `maxOutputTokens: 64`, `gemini-3.7-flash` và `gemini-2.5-flash` trả
về **chuỗi rỗng** vì tiêu hết ngân sách vào phần suy nghĩ. NovaChat không đặt giới
hạn output nên không dính lỗi này — **nhưng đừng thêm `maxOutputTokens` nhỏ vào
`streamText` cho dòng Flash.**

### Alias `-latest` tồn tại nhưng cố ý không dùng

`gemini-flash-latest` và `gemini-flash-lite-latest` có thật. Không dùng, vì thiết kế
này định tuyến theo hạn mức của từng model, mà alias hôm nay trỏ vào model A, tháng
sau trỏ vào model B — hệ thống sẽ không biết nó vừa tiêu quota của ai.

### `gemini-3.7-flash` đã bị rút, dù nó gọi được và mạnh nhất

Rút ngày 22/08/2026 sau khi chạy thật. Nó **không hỏng** — nó chỉ quá đông. Model
mới nhất là model nhiều người dùng nhất: ba trên bốn lượt gọi liên tiếp trả 503
*"experiencing high demand"*, và chủ dự án dùng thật thì thấy rõ là ì.

Vì sao chuỗi dự phòng không cứu nổi: nó nằm ở **mắt xích đầu**, nên mọi người chọn
bậc Thông minh đều đâm vào nó trước. Và mỗi lần nó bận thì `streamText` còn tự thử
lại hai lần với backoff trước khi chịu tụt xuống mắt xích kế — người dùng ngồi chờ
thật, không phải chờ trên lý thuyết. Một model chịu tải kém đứng đầu chuỗi thì làm
hỏng cảm giác của cả bậc, kể cả khi cơ chế dự phòng hoạt động đúng.

**Cái giá đã biết và đã chấp nhận:** bậc Thông minh mất 20 lượt/ngày (100 → 80).

Tên của nó vẫn được giữ trong `RETIRED_MODEL_NAMES`: những câu trả lời nó đã viết
vẫn nằm trong `messages.model`, và nhãn phải nói đúng model nào đã viết chứ không
tụt xuống id thô. **Rút một model khỏi chuỗi không xoá được lịch sử của nó.**

Muốn đưa nó về sau này thì thêm vào **cuối** mảng, đừng thêm vào đầu.

### Ngân sách thật mỗi ngày

1.000 lượt cho bậc Nhanh, 80 lượt cho bậc Thông minh. Trước tính năng này, cả app
chỉ có 500.

## Thiết kế

### 1. `src/lib/models.ts` — nguồn sự thật duy nhất

```
type ModelTier = "fast" | "smart"

MODEL_TIERS = {
  fast: {
    label: "Nhanh",
    chain: [
      { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite" },
      { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash Lite" },
    ],
  },
  smart: {
    label: "Thông minh",
    chain: [
      { id: "gemini-3.6-flash",       name: "Gemini 3.6 Flash" },
      { id: "gemini-3.5-flash",       name: "Gemini 3.5 Flash" },
      { id: "gemini-2.5-flash",       name: "Gemini 2.5 Flash" },
      { id: "gemini-3-flash-preview", name: "Gemini 3 Flash Preview" },
    ],
  },
}

TITLE_MODEL = "gemini-3.1-flash-lite"
DEFAULT_TIER = "fast"
```

Mỗi mắt xích mang theo **cả id lẫn tên hiển thị**, vì nhãn dưới câu trả lời cần
dịch ngược từ id đã lưu trong `messages.model` sang tên người đọc được.
`getModelDisplayName()` tra bảng này trước, rồi tới `RETIRED_MODEL_NAMES` (model đã
rút khỏi chuỗi nhưng vẫn còn trong lịch sử tin nhắn), cuối cùng mới trả về chính id
đó — tin nhắn cũ vẫn phải hiện được gì đó, không bao giờ là chuỗi rỗng.

Xuất `ModelTier`, `MODEL_TIERS`, `isModelTier()`, `getModelDisplayName()` từ chính
file này. Dự án không có `src/types/` — kiểu dùng ở nhiều nơi thì xuất từ nơi định
nghĩa, giống `MessageAttachment` trong `src/db/schema.ts`.

`isModelTier()` là **kiểm tra bảo mật, không phải tiện ích**: `tier` do client gửi
lên nên không được tin. Giá trị lạ hoặc thiếu → `DEFAULT_TIER`. Cùng tinh thần với
cách `truncateAfterMessageId` đang được xử lý ở `route.ts:162`.

### 2. Đặt tiêu đề luôn dùng model rẻ

`generateChatTitle()` chuyển sang `TITLE_MODEL` cố định, **không** theo bậc người
dùng chọn.

Sinh 6 chữ không cần model biết suy nghĩ, và hàm này đã có sẵn phương án dự phòng
(cắt tin nhắn đầu) nếu lượt gọi hỏng. Với khách xem demo hay mở nhiều đoạn chat
ngắn, lượt đặt tiêu đề chiếm gần một phần ba tổng số lượt gọi — đẩy hết sang model
500-lượt là khoản tiết kiệm lớn nhất trong tài liệu này, và không ai nhận ra sự
khác biệt.

`TITLE_MODEL` **cố ý trùng với mắt xích thứ hai của bậc Nhanh**. Nghĩa là lượt đặt
tiêu đề ăn vào chính quỹ dự phòng của bậc Nhanh. Đã cân nhắc và chấp nhận: đặt nó
trùng mắt xích thứ nhất thì nó tranh quota với câu trả lời đang hiển thị, còn đây
chỉ làm hao quỹ dự phòng — thứ chỉ được dùng khi mắt xích đầu đã cạn. Nếu về sau
tiêu đề ăn quá nhiều, cách sửa là cho nó một model riêng, không phải đổi thứ tự
chuỗi.

### 3. Chọn model: kiểm tra TRƯỚC khi gọi, không bắt lỗi khi gọi

`streamText` đã phun chữ ra màn hình rồi mới lỗi thì không lùi lại được. Vì vậy
không thể "thử model A, hỏng thì đổi sang B" giữa chừng một request.

Lật ngược lại: giữ một bảng nhỏ ghi model nào đang bị cấm, và chọn model **trước**
khi gọi.

```
Request đến
  → xác thực tier (isModelTier)
  → duyệt chuỗi của tier đó
  → lấy model đầu tiên KHÔNG nằm trong cooldown
  → gọi streamText
      ├─ ổn  → stream về client, ghi model đó vào messages.model ở onFinish
      └─ 429 → ghi cooldown cho model này
                → trả về mã lỗi MODEL_EXHAUSTED
                → client tự gửi lại tối đa HAI lần (một lần không đủ vượt qua
                  mắt xích thứ hai khi chuỗi dài hơn hai model)
                → lần này chuỗi đã bỏ qua model vừa chết
```

Một model hết lượt thì cả app chỉ vấp đúng một lần trong ngày, và cú vấp đó người
dùng không thấy vì client tự thử lại.

**Hai đường báo lỗi, vì hai tình huống xảy ra ở hai thời điểm khác nhau.** Chỗ này
đọc kỹ — thiết kế đầu tiên viết sai và chỉ lộ ra khi đọc `route.ts`.

Khi 429 xảy ra thì `streamText` **đã trả Response và đã gửi header đi rồi**. Không
đặt được HTTP status nữa. Lỗi chỉ đi ra được qua chính luồng đang mở.

| Tình huống | Xảy ra lúc nào | Đường báo | Client làm gì |
|---|---|---|---|
| Cả chuỗi đang cooldown | **trước** khi gọi model | `new Response("ALL_MODELS_EXHAUSTED", { status: 429 })` | hiện thông báo kèm giờ reset, **không** gửi lại |
| Model chết ngay lúc gọi | **sau** khi luồng đã mở | `onError` của `toUIMessageStream` trả chuỗi `"MODEL_EXHAUSTED"` | gửi lại tối đa **hai** lần (một lần không đủ vượt qua mắt xích thứ hai khi chuỗi dài hơn hai model) |

Đường thứ nhất là `Response` thật với status thật, đúng khuôn
`"ATTACHMENTS_TOO_LARGE"` ở `route.ts:158`.

Đường thứ hai đi qua `onError?: (error: unknown) => string` của
`toUIMessageStream` — chuỗi trả về từ callback đó chính là `error.message` mà
client nhận được. `chat-client.tsx:362` đã so chuỗi kiểu này sẵn
(`error.message.includes("ATTACHMENTS_TOO_LARGE")`), nên đây là khuôn có sẵn của dự
án chứ không phải phát minh mới.

Việc ghi cooldown xảy ra **trong** `onError`, trước khi trả chuỗi về. Nhờ vậy lần
gửi lại của client đã thấy cooldown và bỏ qua model vừa chết.

Hai chuỗi phải khác nhau. Dùng chung một chuỗi thì client không phân biệt được "thử
lại đi, còn đường" với "hết thật rồi" — đó chính là chỗ sinh ra vòng lặp vô hạn nêu
ở phần rủi ro.

**Độ dài cooldown đọc từ thân lỗi, không đoán.** Google trả về một khối
`QuotaFailure` có cấu trúc — đây là nguyên văn bắt được ngày 22/08:

```json
"details": [
  { "@type": ".../google.rpc.QuotaFailure",
    "violations": [
      { "quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier" },
      { "quotaId": "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" },
      { "quotaId": "GenerateContentInputTokensPerModelPerMinute-FreeTier" }
    ]},
  { "@type": ".../google.rpc.RetryInfo", "retryDelay": "39s" }
]
```

| Loại | Nhận biết | Cooldown |
|---|---|---|
| Hết RPD | có `quotaId` nào chứa `PerDay` | tới lần reset quota kế tiếp |
| Hết RPM/TPM | 429 nhưng không có `PerDay` | lấy đúng `retryDelay`, không có thì 60 giây |
| Model đã bị gỡ | HTTP 404 | 24 giờ |
| **Model quá tải** | **HTTP 5xx** | **2 phút** |

**Dòng 5xx được thêm sau khi chạy thật, và nó đảo ngược một quyết định trước đó.**
Bản đầu của thiết kế này cố ý bỏ qua lỗi 5xx với lý do "lỗi máy chủ là tạm thời,
lần sau model vẫn chạy". Lý do đó nghe hợp lý và sai trong thực tế: đo ngày
22/08/2026, bốn lượt gọi `gemini-3.7-flash` liên tiếp thì **ba lượt trả 503**
*"This model is currently experiencing high demand"*. Model mới nhất là model đông
nhất, mà nó lại nằm ở mắt xích ĐẦU của bậc Thông minh — nên không cấm 503 thì chuỗi
không bao giờ tụt xuống mắt xích thứ hai, và cả bậc Thông minh coi như hỏng. Quá tải
chính là ca mà chuỗi dự phòng sinh ra để xử lý.

Cấm 2 phút chứ không cấm cả ngày: Google nói rõ trong thông báo rằng cao điểm chỉ là
tạm thời, nên vứt bỏ model tốt nhất suốt một ngày vì một đợt đông là quá đắt.

**Chỉ 5xx, không phải "mọi lỗi không-429".** Lỗi 4xx (nội dung sai định dạng chẳng
hạn) sẽ hỏng y hệt trên mọi mắt xích, nên cấm theo nó là tự tay dọn sạch cả chuỗi vì
đúng một tin nhắn lỗi. Ranh giới này có test riêng.

Thứ tự kiểm quan trọng: **`PerDay` phải xét trước**. Một model bị cấm hoàn toàn
(hạn mức 0) vi phạm cả ba quota cùng lúc, và nếu bắt `PerMinute` trước thì nó sẽ
được thử lại sau 39 giây, mãi mãi.

Thân lỗi lấy qua `APICallError.isInstance(error)` rồi `JSON.parse(error.responseBody)`.
`APICallError` xuất từ chính gói `ai`, có sẵn `statusCode` và `responseBody`.

**404 phải được xử lý như "bỏ qua model này", không phải như lỗi hệ thống.** Đây
đúng là cái bẫy `gemini-2.5-flash-lite` vừa rơi vào, và `gemini-3-flash-preview`
là bản preview nên có thể rơi vào bất cứ lúc nào.

### 4. Database

Hai migration.

**`0011` — thêm cột, sinh bằng `drizzle-kit generate`:**

```sql
ALTER TABLE "messages" ADD COLUMN "model" text;
```

`NULL` nghĩa là tin nhắn có trước tính năng này → không hiện nhãn. Không backfill.

**`0012` — bảng mới, RLS viết tay:**

```sql
CREATE TABLE "model_cooldowns" (
  "model" text PRIMARY KEY,
  "until" timestamptz NOT NULL,
  "reason" text NOT NULL
);
```

Khoá chính là `model` chứ không phải id tự sinh: mỗi model có nhiều nhất một
cooldown đang hiệu lực, nên ghi bằng `onConflictDoUpdate` là đủ, không cần dọn dẹp
bản ghi cũ. Bảng này không bao giờ vượt quá số model trong `MODEL_TIERS`.

`reason` giữ nguyên văn thông báo lỗi của Google. Nó **không tham gia vào logic** —
chỉ để sau này mở bảng ra là biết model chết vì hết ngày, hết phút, hay bị gỡ. Không
có nó thì mọi cooldown trông giống hệt nhau lúc cần chẩn đoán.

Bảng này **cần migration RLS viết tay và một dòng thêm bằng tay vào
`supabase/migrations/meta/_journal.json`** — `drizzle-kit generate` không sinh cả
hai thứ đó. Xem `0006` và `0010` làm mẫu. Thiếu dòng journal thì helper của test
lặng lẽ bỏ qua migration, không báo lỗi.

Đây là bảng của hệ thống, không thuộc về người dùng nào: bật RLS và **không cấp
policy nào cho `authenticated`**. Chỉ code chạy qua `DATABASE_URL` mới đọc/ghi.

**`shared_chats.messages` không đổi.** Đó là bản sao đông cứng; link đã gửi cho
người khác không được đổi nội dung.

### 5. Giao diện

**Nút chọn bậc** đặt cạnh ô nhập trong `chat-input.tsx`.

Thu gọn — không hứa model nào:

```
✨ Thông minh ▾
```

Mở ra — bày thẳng cả chuỗi:

```
⚡ Nhanh
   Gemini 3.5 Flash Lite → 3.1 Flash Lite

✨ Thông minh
   Gemini 3.7 → 3.6 → 3.5 → 2.5 Flash
```

**Nút không được ghi tên một model cụ thể.** Ghi "Gemini 3.7 Flash" rồi để
`gemini-2.5-flash` trả lời là nói sai với người dùng — và người phỏng vấn là người
dễ phát hiện nhất. Bày cả chuỗi vừa trung thực vừa cho người xem thấy tính năng này
có suy nghĩ đằng sau.

**Lưu ở `localStorage`**, key `model_tier`, đọc/ghi giống `theme` trong
`chat-sidebar.tsx:47`. Toàn cục, không theo từng đoạn chat.

**Nhãn dưới câu trả lời** trong `chat-message.tsx`: chữ nhỏ, mờ, chỉ hiện khi biết
model. Đây là nơi giữ sự thật lịch sử — mở lại đoạn chat cũ vẫn biết câu đó do model
nào viết.

Model đi tới client qua **`messageMetadata` của `toUIMessageStream`**, không qua map
phụ như `feedback`. Lý do khác nhau: `feedback` do client sửa nên phải sống trong
state của client, còn `model` là sự thật của server, client chỉ đọc.

Một cơ chế duy nhất phục vụ cả hai đường:

- **Đang stream** — `messageMetadata` gắn `{ model }` vào sự kiện `finish`
- **Tải lại trang** — `initialUIMessages` trong `chat-client.tsx` gắn
  `metadata: { model: m.model }` khi dựng `UIMessage` từ hàng trong DB

Hai đường cho ra cùng một hình dạng, nên `chat-messages.tsx` chỉ đọc
`msg.metadata` và không cần biết tin nhắn đến từ đâu.

**Phải gỡ `metadata` ra trong `prepareSendMessagesRequest`** trước khi gửi lên
server. Đây chính là lý do dự án đã từ chối `metadata` cho `feedback`: metadata đi
theo request ở mọi lượt, tức trả tiền token để gửi cho model một thứ nó buộc phải
bỏ qua. Gỡ ở đúng một chỗ thì lý do đó không còn.

**Client gửi `tier`** qua `prepareSendMessagesRequest` ở `chat-client.tsx:125`.
Chỗ đó đã có khuôn sẵn để thêm trường vào body.

## Cố ý không làm

- **Hiển thị "còn X lượt hôm nay".** Cần bộ đếm theo model theo ngày, mà bộ đếm đó
  thuộc về phần rate limiting chưa được duyệt. Tách ra để tính năng này không bị
  chặn. Khi rate limiting xong, thêm dòng chữ đó gần như miễn phí.
- **Gemma 4 26B/31B.** Có 14.400 RPD — gấp 14 lần cả hai bậc cộng lại — nhưng TPM
  chỉ 16K, trong khi một request của NovaChat đo được khoảng 31K token. Một tin
  nhắn duy nhất cũng vượt trần. Đã cân nhắc và bỏ; đừng cân nhắc lại mà không giải
  quyết chuyện cắt lịch sử gửi cho model trước.
- **Model tạo ảnh, video, nhạc.** Free tier cấp 0 lượt. Không phải chuyện code.
- **Chọn model theo từng đoạn chat (`chats.model`).** Với khoảng 5 tài khoản, gần
  như không ai mở lại đoạn chat cũ rồi bực vì nó đổi model, trong khi cột đó lan ra
  mọi route đụng tới chat. Nhãn dưới mỗi câu trả lời đã giữ đúng sự thật lịch sử.
- **Alias `-latest`.** Lý do ở phần "Đã đo, đừng đo lại".

## Kiểm thử

Vitest + Postgres trong Docker (`docker compose up -d` rồi `npm test`).

1. **`isModelTier`** — tier bịa từ client bị chặn, thiếu tier thì về `"fast"`.
2. **Chọn model theo cooldown** — bỏ đúng model đang bị cấm; cooldown đã hết hạn thì
   dùng lại được; hết cả chuỗi thì báo lỗi rõ chứ không trả model `undefined`.
3. **Phân loại lỗi** — `PerDay` ra cooldown dài, `PerMinute` ra cooldown ngắn, 404 ra
   cooldown 24 giờ.
4. **`messages.model`** — ghi **model thật sự đã trả lời**, không phải model được yêu
   cầu. Đây là test quan trọng nhất, vì nhãn hiển thị dựa hoàn toàn vào cột này.

## Rủi ro đã biết

**Client thử lại có thể lặp vô hạn** nếu mọi model trong chuỗi đều chết. Chỉ cho thử
lại tối đa hai lần — một lần là không đủ, vì chuỗi có thể dài hơn hai model (bậc
"Thông minh" có năm) nên một lần thử lại chỉ vừa đủ vượt qua mắt xích thứ hai, chưa
chắc đã chạm tới model còn sống; hết chuỗi thì hiện thông báo thật kèm giờ reset.

**Giờ reset RPD chưa chốt.** Tài liệu Google ghi nửa đêm giờ Thái Bình Dương
(~14:00–15:00 giờ Việt Nam); Gemini nói với chủ dự án là 00:00 UTC (~07:00 giờ Việt
Nam). Chưa ai kiểm trên tài khoản thật. Cooldown "tới hết ngày" phải dùng **một hằng
số đặt tên rõ ràng ở một chỗ duy nhất**, để sửa khi biết đáp án là sửa một dòng.
Kiểm bằng cách xem biểu đồ RPD trong AI Studio, không phải bằng cách đoán.

**`gemini-3-flash-preview` là bản preview.** Google rút lúc nào cũng được. Nó nằm
cuối chuỗi nên mất đi chỉ là chuỗi ngắn lại 20 lượt — miễn là 404 được xử lý đúng
như mục 3 đã ghi.

**TPM vẫn không được bảo vệ.** `route.ts` truyền `messages: modelMessages` — toàn bộ
lịch sử kèm mọi ảnh base64, gửi lại từ đầu mỗi lượt, nên ảnh ở tin thứ 3 vẫn được
tải lên lại ở tin thứ 30. Tính năng này đếm theo model chứ không theo token, nên
không giải quyết chuyện đó. Cắt bớt lịch sử là **quyết định sản phẩm** (model sẽ
quên đoạn đầu cuộc trò chuyện), thuộc về chủ dự án, không phải việc refactor.
