# NovaChat AI

Trợ lý AI trò chuyện, viết bằng Next.js 16 và Gemini. Chat theo thời gian thực, đính kèm ảnh, chia sẻ hội thoại bằng link công khai, xuất ra PDF hoặc Word.

![Câu trả lời có khối code C++, tô màu cú pháp, chú thích tiếng Việt có dấu](docs/screenshots/code-answer.png)

**Demo:** https://novachat-ai.vercel.app

<table>
<tr>
<td width="50%">

![Menu chọn mức chất lượng, bày cả chuỗi model dự phòng của từng bậc](docs/screenshots/model-picker.png)

**Chọn mức chất lượng.** Mỗi bậc bày rõ chuỗi model đứng sau nó — hết lượt thì tự tụt xuống mắt xích kế.

</td>
<td width="50%">

![Màn hình chào, thanh bên với danh sách hội thoại](docs/screenshots/welcome.png)

**Màn hình chào** và thanh bên lịch sử hội thoại, có tìm kiếm, ghim và đổi tên.

</td>
</tr>
</table>

---

## Công nghệ

| | |
|---|---|
| Framework | Next.js 16.2.6 (App Router) · React 19 |
| AI | Vercel AI SDK v6 · `@ai-sdk/google` (Gemini), stream bằng `streamText` |
| Xác thực | Supabase (`@supabase/ssr`) |
| Database | Drizzle ORM trên Supabase Postgres |
| Giao diện | Tailwind CSS v4 · `react-markdown` · bộ tô màu cú pháp tự viết |
| Xuất tài liệu | `@react-pdf/renderer` (PDF) · `docx` (Word) |
| Kiểm thử | Vitest · Postgres trong Docker |

## Tính năng

- Chat theo thời gian thực, chữ hiện dần khi model trả lời
- **Chọn mức chất lượng model**, có chuỗi dự phòng khi hết hạn mức
- **Tra cứu web có nguồn** ở mọi mức, cho câu hỏi về giá cả, tin tức, thời tiết, phiên bản mới
- Đính kèm ảnh
- Sửa tin nhắn cũ, tạo lại câu trả lời
- Thích / không thích kèm lý do
- Chia sẻ hội thoại bằng link công khai
- Xuất hội thoại ra **PDF** hoặc **Word**
- Đổi tên, ghim, xoá, tìm kiếm đoạn chat
- Chế độ sáng / tối

---

## Vài chỗ đáng xem trong code

Đây là những quyết định mất công nhất, không phải danh sách tính năng.

### Chuỗi model chống hết hạn mức

Hạn mức Gemini tính **theo từng model**, và gói free cho mỗi model một ngân sách riêng. Nên mỗi mức chất lượng ở đây không phải một model mà là một **chuỗi có thứ tự**: model nào hết lượt (429), bị gỡ (404) hoặc quá tải (503) thì bị ghi vào bảng `model_cooldowns` và chuỗi tụt xuống mắt xích kế. Ngân sách thật của app đi từ 500 lên khoảng 1.100 lượt/ngày.

**Mọi model id đều được gọi thật một lần trước khi đưa vào chuỗi.** Không phải thủ tục thừa: `gemini-2.5-flash-lite` có trong dashboard của Google AI Studio *và* trong `GET /v1beta/models`, nhưng gọi thật thì trả 404 *"no longer available to new users"*. Hai nguồn tra cứu đều sai; chỉ lượt gọi thật là đúng.

Xem `src/lib/models.ts`, `src/lib/model-cooldown.ts`, và spec ở `docs/superpowers/specs/2026-08-22-model-picker-design.md`.

### Lưu tin nhắn tăng dần

Tin nhắn được ghi **từng cái một** — tin của người dùng lúc request tới, tin của trợ lý lúc luồng đóng, cả hai đều `onConflictDoNothing` để một request bị gọi lại không tạo bản ghi trùng. Lệnh xoá chỉ chạy khi client báo sửa hoặc tạo lại.

Bản trước ghi đè toàn bộ lịch sử ở mỗi lượt. Xem `src/app/api/chat/route.ts`.

### Một bộ phân tích markdown, ba bộ render

Màn hình, PDF và Word dùng **chung một bộ phân tích** (`src/lib/markdown/parse-markdown.ts`), nên không đầu ra nào hiểu khác về ý nghĩa của một đoạn markdown. Nhưng ba bộ **render** thì tách hẳn: chúng không có gì chung ngoài hình dạng vòng lặp, và một lớp trừu tượng gộp cả ba lại sẽ khó hơn chính ba cái đó.

### Font PDF chọn bằng cách đo, không bằng cảm tính

Noto Sans bị loại vì bảng ToUnicode của nó làm hỏng ký tự có dấu nặng: trang in ra đúng, nhưng copy chữ thì được "Phú Tho" thay vì "Phú Thọ", và Ctrl+F không tìm ra. Courier cũng bị loại vì không có tiếng Việt, nên comment trong khối code hiện thành ký tự rác.

Loại lỗi này **không nhìn bằng mắt được** — phải trích lớp text ra rồi so với nguồn. Xem `src/lib/pdf/fonts.ts`.

### Migration được test, không chỉ được viết

Bộ test dựng schema bằng cách chạy **chính các file trong `supabase/migrations/`** trên một Postgres trống, chứ không dùng `drizzle-kit push`. Một migration sinh ra SQL hỏng làm test đỏ ngay thay vì vỡ lúc deploy.

Bảng nào cũng bật RLS bằng migration viết tay. Có một test đọc thẳng `pg_class.relrowsecurity` và `pg_policies`, vì thiếu một dòng RLS **không có triệu chứng gì cả** — app chạy bình thường trong khi bảng bị phơi qua anon key nằm sẵn trong bundle client.

---

## Chạy trên máy

Cần Node 20+, một project Supabase, và một API key Gemini.

```bash
npm install
cp .env.example .env.local
```

Điền `.env.local`:

| Biến | Lấy ở đâu |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | cùng chỗ trên |
| `DATABASE_URL` | Supabase → Connection String |
| `GOOGLE_GENERATIVE_AI_API_KEY` | [Google AI Studio](https://aistudio.google.com/) |
| `TAVILY_API_KEY` | [Tavily](https://app.tavily.com), miễn phí 1.000 lượt/tháng. Bỏ trống thì app không tra cứu web |
| `NEXT_PUBLIC_SITE_URL` | địa chỉ công khai, dùng cho thẻ Open Graph. Bỏ trống khi chạy máy |

Chạy migration rồi bật server:

```bash
npx drizzle-kit migrate
npm run dev
```

> **Hạn mức tính theo Google Cloud project, không theo API key.** Tạo thêm key trong cùng project **không** được thêm lượt nào. Muốn traffic lúc code không ăn vào quota của bản deploy thì phải tạo một **project riêng** rồi lấy key trong đó.

## Chạy test

Test chia hai loại. Loại thuần chạy ngay:

```bash
npm test
```

Loại chạm database cần một Postgres riêng — **không bao giờ** dùng database thật, vì test có `TRUNCATE` bảng. Bật container trước:

```bash
docker compose up -d
```

rồi `npm test` lại. Tắt khi xong bằng `docker compose down`.

Container chạy ở cổng 5433 (không phải 5432, để khỏi đụng Postgres cài sẵn trên máy) và không có volume, nên dữ liệu mất khi tắt — đó là điều mong muốn.

`tests/setup.ts` tự ghi đè `DATABASE_URL` sang container và **từ chối chạy** nếu giá trị đó trông giống Supabase. Đừng gỡ lớp chặn đó.

## Lệnh khác

```bash
npm run build     # build bản production
npm run lint      # ESLint
npx tsc --noEmit  # kiểm kiểu
```

---

## Tài liệu thiết kế

`docs/superpowers/specs/` giữ lại lý do đằng sau từng tính năng — gồm cả những phương án đã cân nhắc rồi bỏ, và vì sao. Đọc chúng trước khi sửa thứ gì có vẻ kỳ quặc; phần lớn cái kỳ quặc trong repo này đều là cố ý và có ghi lý do.
