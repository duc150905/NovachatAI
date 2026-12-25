# Hạn mức token cho Nova: thiết kế

Ngày 25/12/2026. Trạng thái: **đã duyệt và đã code** (25/12/2026).

## Vì sao

Nova và Nova Code đang giới hạn 60 lượt mỗi ngày. Một câu "chào bạn" và một câu hỏi về tệp 94 trang đều tính 1 lượt, dù GPU làm việc khác nhau rất nhiều.

**Mục tiêu:** ai bắt GPU làm nhiều thì tốn nhiều, người dùng thấy được mình còn bao nhiêu, và phần credit sau này dùng lại được cách tính này.

**Không được đánh đổi:**
- Câu đang trả lời không bao giờ bị cắt giữa chừng vì hết hạn mức.
- Hai bậc Gemini giữ nguyên, không đổi gì.

**Không làm lần này:** credit, thanh toán, cảnh báo khi sắp hết, trần chung cho cả app.

**Không phải mục tiêu: tiết kiệm tiền.** GPU còn thức 5 phút sau câu cuối, nên hỏi lẻ một câu thì phần lớn tiền là lúc nó ngồi chờ. Thứ chặn chi phí thật vẫn là mức trần 30 USD bên Modal.

## DUC đã chốt

| Việc | Quyết định |
|---|---|
| Cách tính | token đọc **mới** + 10 × token viết |
| Hạn mức | 100.000 mỗi ngày, mỗi người, Nova và Nova Code dùng chung |
| Trần 60 lượt/ngày | bỏ |
| Trần 6 lượt/phút | giữ |
| Chỗ hiện số còn lại | bảng chọn model **và** trang Tài khoản |

Vì sao nhân 10: đo được GPU đọc khoảng 570 token/giây nhưng chỉ viết khoảng 22 token/giây. Tính ngang nhau thì câu hỏi có tệp bị trừ gần gấp 4 câu thường, dù nó xong nhanh hơn một nửa. Nhân 10 thì hai câu tốn gần bằng nhau (khoảng 3.300 và 3.700).

## Vì sao chỉ tính phần đọc mới

Tệp dưới khoảng 10.000 token (chừng 16 trang chữ dày) được gửi **cả tệp ở mọi câu hỏi**; tệp dài hơn chỉ gửi vài đoạn liên quan. Tính hết phần đọc thì tệp ngắn lại đắt hơn tệp dài. Số câu một người hỏi được với 100.000 token, tính từ kết quả chấm điểm trong `eval/results`:

| Nova đọc tệp kiểu nào | Tính hết phần đọc | Chỉ tính phần đọc mới |
|---|---|---|
| Cả tệp (`nova.json`, khoảng 10.600 token mỗi câu) | 7–8 câu | 22–48 câu |
| Vài đoạn liên quan (`nova-rag.json`) | 21–30 câu | 23–33 câu |

GPU nhớ phần đã đọc ở câu trước: câu đầu về một tệp chờ khoảng 20 giây, câu sau khoảng 1 giây, và Ollama báo lại chính xác bao nhiêu token là đọc từ bộ nhớ. Không trừ phần đó thì vừa công bằng, vừa làm đoạn chat dài đỡ tốn. Đổi lại:

- Cùng một câu có lúc trừ nhiều có lúc trừ ít. GPU tắt sau 5 phút, hoặc phải nạp model khác, là quên và phải đọc lại từ đầu.
- Bấm Dừng thì Ollama không kịp báo số nhớ, nên câu đó tính hết phần đọc.

## Các cách lưu số đã dùng

| Cách | Được | Mất |
|---|---|---|
| **A. Cộng từ bảng `token_usage` (chọn)** | Chỉ thêm một cột, không thêm chỗ ghi mới. Trang Token và hạn mức không thể lệch nhau | Mỗi lượt Nova thêm một câu đọc nhỏ |
| B. Thêm bộ đếm trong `usage_counters` | Đọc nhanh nhất | Hai nơi cùng ghi một con số, hỏng một bên là lệch |
| C. Làm luôn sổ ghi trừ tiền cho credit | Không phải làm lại | Chưa thiết kế credit, dễ đoán sai |

Cách A hợp vì bảng đó đã ghi sẵn mọi thứ cần: ai, model nào **thật sự** chạy, loại lượt gọi, số đọc và số viết. App ít người dùng nên cộng các hàng trong một ngày là rất nhẹ.

## Tính thế nào

Đã dùng hôm nay = tổng (đọc − phần nhớ sẵn + 10 × viết) của các hàng `token_usage` thoả đủ:

1. của đúng người đó;
2. từ lúc ngày hạn mức bắt đầu: nửa đêm giờ Mỹ, tức 15:00 Việt Nam (mùa hè 14:00), trùng lúc Gemini mở lại;
3. loại `answer`;
4. model là model tự host, kể cả model đọc ảnh và model dùng khi có kết quả tìm web.

Nhờ điều 3 và 4, những thứ sau tự động không bị trừ: đặt tên đoạn chat, tạo vector cho tệp, và lượt GPU hỏng phải chuyển sang Gemini.

**Trước khi trả lời:** đã dùng từ 100.000 trở lên thì từ chối, còn dưới thì cho chạy trọn câu. Câu cuối có thể làm lố; phần lố không trừ sang hôm sau.

**Thứ tự kiểm:** hạn mức ngày trước, trần phút sau, để lượt bị từ chối vì hết ngày không ăn vào trần phút.

**Những điều nên biết trước:**
- Bấm Dừng thì trừ phần đã chạy. Số này là ước tính và hơi thấp hơn thật.
- Xoá đoạn chat hay tạo lại câu trả lời không được hoàn: GPU đã chạy rồi.
- Phần chat trước mà Nova còn nhớ thì không trừ lại. Nghỉ quá 5 phút rồi hỏi tiếp thì phải đọc lại, và phần đọc lại đó bị trừ.
- Gửi vài câu cùng lúc khi sắp hết thì tất cả đều lọt, vì chưa câu nào xong để mà trừ. Trần 6 lượt/phút giữ cho việc này nhỏ.
- Chủ app cũng bị tính, có biến riêng để nới.

## Người dùng thấy gì

**Bảng chọn model**, chia hai nhóm để không ai tưởng thanh này tính cả Gemini:

```
  Gemini: miễn phí, giới hạn theo lượt
  Nhanh
  Thông minh
  -------------------------------------
  Nova hôm nay: còn 72%   Đầy lại 15:00
  ███████████████░░░░░░
  Nova
  Nova Code
```

**Trang Tài khoản:** mục "Mức sử dụng" ngay dưới phần email, cùng thanh đó. Sau này số dư credit nằm ở đây.

- Hiện phần trăm, không hiện số token: số đã nhân 10 thì người dùng không tự đếm khớp được.
- Còn một chút cũng ghi 1%. Chỉ ghi 0% khi thật sự hết.
- Bảng chọn model đọc số mới mỗi lần mở ra. Đọc hỏng thì ẩn phần này đi, vẫn chọn model được.
- Màn hình thấp thì bảng mở xuống dưới thay vì bị cắt mất phần đầu.
- Giờ mở lại tính theo múi giờ của trình duyệt, nên chỉ vẽ sau khi trang đã lên. Vẽ ở máy chủ thì hai bên ra hai giờ khác nhau và Next báo lỗi hydration.

**Khi hết:** dùng lại thông báo ngay trên ô nhập. Chỉ đổi chữ, vì Nova không còn tính theo lượt: "Bạn đã dùng hết mức Nova hôm nay (tính chung với Nova Code)." Phần mời sang Gemini và giờ mở lại giữ nguyên.

## Sửa ở đâu

- `src/lib/nova-quota.ts` (mới): hệ số 10, cách cộng số đã dùng, phần trăm còn lại. Credit sau này gọi lại từ đây.
- `src/lib/models.ts`: hàm trả về id của mọi model tự host.
- `src/lib/quota-day.ts` (mới): lúc ngày bắt đầu và lúc mở lại, tách khỏi `rate-limit.ts`.
- `src/lib/rate-limit.ts`: `consumeLocalTurn` và `localBlock` dùng hạn mức token thay cho 60 lượt.
- `src/lib/rate-limit-notice.ts`: câu chữ khi hết.
- `src/app/chat/nova-usage-actions.ts` (mới): đọc phần trăm còn lại của **chính người gọi**.
- `src/components/nova-usage-bar.tsx` (mới): thanh mức sử dụng, dùng chung cho hai chỗ.
- `model-picker.tsx`, trang Tài khoản: gắn thanh đó vào.
- `.env.example`: bỏ `RATE_LIMIT_LOCAL_USER_DAILY`, thêm `RATE_LIMIT_NOVA_USER_DAILY_TOKENS` và `RATE_LIMIT_NOVA_OWNER_DAILY_TOKENS`, đều 100000. Phải đổi tên biến: ai còn để số 60 cũ thì nó sẽ bị hiểu thành 60 token.
- `AGENTS.md`, `docs/chuc-nang.md`.

- `token_usage` thêm cột `cached_input_tokens` (mặc định 0), kèm migration; `token-count.ts` điền số Ollama báo. Chạy migration trên Supabase thật thì hỏi DUC trước.

## Kiểm tra

**Test tự động:**
- Phần nhớ sẵn không bị trừ; nhà cung cấp không báo thì coi như 0.
- Trừ đúng công thức, và mỗi điều trong bốn điều ở trên có một bài: người khác, hôm qua, đặt tên, Gemini đều không bị tính.
- Ảnh và tìm web (model khác chạy thay) vẫn bị tính.
- Còn 1 token thì cho qua, đúng 100.000 thì chặn.
- Hết hạn mức ngày thì trần phút không bị cộng.
- GPU hỏng, chuyển sang Gemini: hạn mức Nova không đổi.
- Bảng chọn model: đọc hỏng thì vẫn chọn được model.
- Cố ý phá từng chỗ để chắc test bắt được.

**Trong app thật:** hỏi Nova một câu, xem thanh giảm đúng với trang Token; hạ tạm hạn mức trên máy để xem thông báo hết; xem cả ở cỡ điện thoại.
