# Bộ đánh giá model (PR 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Một lệnh chấm được Nova và Gemini hiện tại trên 50 câu hỏi tài liệu, ra bảng điểm làm mốc trước khi có RAG.

**Architecture:** Script trong `eval/` dựng tin nhắn y như trình duyệt gửi, rồi đi qua đúng các hàm mà route `/api/chat` dùng để chuẩn bị tệp, chọn model và cắt ngữ cảnh. Hai đoạn logic đang nằm lẫn trong route và trong `inlineStoredFileParts` được tách thành hàm dùng chung, không viết lại. Phần chấm điểm là hàm thuần, có test.

**Tech Stack:** TypeScript chạy bằng `tsx`, AI SDK v6, `docx`, `@react-pdf/renderer`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-rag-va-danh-gia-model-design.md`

## Global Constraints

- 50 câu: 10 `tune`, 40 `score`. 40 câu chấm: 18 `detail`, 6 `lookup`, 6 `multi`, 6 `none`, 4 `short`.
- Đáp án rải đều từ đầu tới cuối tài liệu dài.
- Repo công khai: không có giáo trình hay tệp của người dùng. `eval/private/` nằm trong `.gitignore`.
- Script không ghi vào database, không nằm trong CI, không in khoá ra màn hình.
- Không dùng AI chấm AI.
- Không đổi hành vi của app ở PR này.

## Review Focus

- Model viết "sáu tháng" hoặc "06 tháng" thay cho "6 tháng": vẫn phải tính đúng.
- Ý bắt buộc "30 ngày" không được khớp với "130 ngày".
- Số trang in trên Công báo lệch 2 so với thứ tự trang PDF: chấp nhận cả hai.
- Gemini trả 429 giữa chừng: chờ rồi thử lại, chạy lại lệnh thì làm tiếp chứ không mất kết quả cũ.
- GPU đang ngủ: script đánh thức trước, không ghi 50 câu lỗi.

---

### Task 1: Tách hai hàm dùng chung khỏi route

**Files:**
- Modify: `src/lib/attachment-bytes.ts` (vòng lặp trong `inlineStoredFileParts`)
- Modify: `src/lib/model-provider.ts`, `src/app/api/chat/route.ts` (đoạn chọn `activeModel`)
- Test: `tests/pick-active-model.test.ts`, `tests/file-parts-for-model.test.ts`

**Interfaces:**
- Produces: `filePartsForModel(part: FilePart, raw: PreparedAttachment, options: { forLocalModel?: { question: string } }): Promise<UIMessage["parts"]>`
- Produces: `pickActiveModel(tier: ModelTier, selected: ModelChainLink, messages: ModelMessage[], hasWebResults: boolean): ModelChainLink`

- [ ] **Step 1: Viết test đỏ.** `pickActiveModel`: có ảnh gần đây ở `local` → `qwen3-vl:8b-instruct`; có kết quả web ở `local-code` → `qwen3:14b`; có cả hai → model ảnh; `selected.provider === "google"` → giữ nguyên dù có ảnh. `filePartsForModel`: CSV cho Gemini → 1 part giữ nguyên bytes; PDF hỏng cho Nova → giữ part PDF; docx hỏng → một part chữ nêu tên tệp.
- [ ] **Step 2:** `npx vitest run tests/pick-active-model.test.ts tests/file-parts-for-model.test.ts`, phải đỏ vì chưa có hàm.
- [ ] **Step 3:** Chuyển nguyên logic hiện có sang hai hàm, route và `inlineStoredFileParts` gọi lại chúng.
- [ ] **Step 4:** Hai test trên cùng `tests/chat-route-*.test.ts`, `tests/attachment-*.test.ts` đều xanh.

### Task 2: Chấm điểm

**Files:** Create `eval/grade.ts`. Test: `tests/eval-grade.test.ts`

**Interfaces:**
- Produces:
```ts
export type QuestionKind = "detail" | "lookup" | "multi" | "none" | "short";
export type Question = {
  id: string; set: "tune" | "score"; kind: QuestionKind; doc: string; question: string;
  /** Mỗi phần tử là một ý bắt buộc; trong đó là các cách viết được chấp nhận. Rỗng với `none`. */
  must: string[][];
  /** Số thứ tự trang trong PDF. Rỗng nếu tài liệu không có trang. */
  pages: number[];
};
export function gradeAnswer(q: Question, answer: string): { correct: boolean; missing: string[][] };
export function citesRightPage(q: Question, answer: string, printedOffset: number): boolean | null;
export function pagesInPrompt(prompt: string): number[];
```

- [ ] **Step 1: Viết test đỏ.**
  - `must: [["6 tháng"]]`: "06 tháng", "sáu tháng", "**6** tháng" đúng; "16 tháng", "6 tháng rưỡi" thì chấp nhận cái sau.
  - `must: [["30 ngày"]]` không khớp "130 ngày"; "1.000" không khớp "11.000".
  - Hai ý mà thiếu một → `correct: false`, `missing` chứa đúng ý thiếu.
  - `none`: "tài liệu không đề cập" → đúng; bịa ra một con số → sai.
  - `citesRightPage`: `pages: [57]`, offset 2: "trang 57" và "trang 59" đúng, "trang 5" sai; `pages: []` → `null`.
  - `pagesInPrompt("--- Trang 3 ---\n…--- Trang 5 ---")` → `[3, 5]`.
- [ ] **Step 2:** Chạy, thấy đỏ. **Step 3:** Viết hàm. **Step 4:** Chạy, thấy xanh.

### Task 3: Tài liệu và bộ đề

**Files:** Create `eval/build-docs.ts`, `eval/docs/*`, `eval/questions.json`. Modify `.gitignore`, `.dockerignore`, `src/app/globals.css`, `package.json`. Test: `tests/eval-questions.test.ts`

| Tệp | Nguồn | Vai trò |
|---|---|---|
| `bo-luat-lao-dong-2019.pdf` | congbaocdn.chinhphu.vn, Công báo số 993+994, 94 trang | PDF dài nhiều chữ |
| `so-tay-khach-san.pdf` | Tự soạn, công ty tưởng tượng, trên 100 trang slide có ảnh nền | PDF kiểu slide, model không thể biết trước |
| `so-tay-novachat.docx` | Ghép từ `docs/*.md` của dự án | Word dài có bảng |
| `noi-quy-ngan.txt` | Tự soạn | Tệp ngắn |

- [ ] **Step 1: Viết test đỏ** `tests/eval-questions.test.ts`: đủ 50 câu, `id` không trùng, số câu mỗi loại đúng Global Constraints, `none` có `must` rỗng và các loại khác thì không, **mọi ý bắt buộc phải tìm thấy trong chữ của tài liệu** (với PDF: trong đúng các trang ở `pages`), ba tài liệu dài đều trên 10.000 token theo `textTokens`, tệp ngắn dưới 2.000. Với câu có `pages` trong bộ chấm: chia tài liệu làm ba phần, phần nào cũng có ít nhất 4 câu.
- [ ] **Step 2:** Tạo tài liệu, soạn 50 câu tới khi test xanh.
- [ ] **Step 3:** `eval/private/` vào `.gitignore`, `eval` vào `.dockerignore`, `@source not` cho `eval` trong `globals.css` (Tailwind quét cả tệp chữ). Thêm `tsx` vào devDependencies và script `eval`.

### Task 4: Script chạy và báo cáo

**Files:** Create `eval/ask.ts`, `eval/run.ts`, `eval/report.ts`, `eval/README.md`. Test: `tests/eval-ask.test.ts`

**Interfaces:**
- Consumes: Task 1, Task 2.
- Produces:
```ts
export type Config = "nova" | "gemini" | "nova-khong-tep";
export type Row = { id: string; config: Config; model: string; answer: string; error?: string;
  firstTextMs: number; totalMs: number; inputTokens: number; outputTokens: number;
  cachedTokens: number; pagesSent: number[] };
export function buildPrompt(config: Config, q: Question, file: Buffer): Promise<{ link: ModelChainLink; system: string; messages: ModelMessage[] }>;
```

- [ ] **Step 1: Viết test đỏ** cho `buildPrompt` với Bộ luật Lao động: `nova` → chữ có `--- Trang 1 ---`, có ghi chú CẮT BỚT, không có Trang 90; `gemini` → part `application/pdf` nguyên bytes; `nova-khong-tep` → không có part tệp nào.
- [ ] **Step 2:** Viết `ask.ts` tới khi xanh.
- [ ] **Step 3:** `run.ts`: `npm run eval -- --config nova --set score [--limit N]`. Chạy lần lượt từng câu, xen kẽ tài liệu để Ollama không dùng lại phần đã đọc của câu trước. Ghi `eval/results/<config>.json` sau **mỗi** câu, chạy lại thì bỏ qua câu đã có. Đánh thức GPU bằng `wakeSelfHosted`. Gemini: cách nhau ít nhất 8 giây, gặp 429 chờ 60 giây, tối đa 3 lần.
- [ ] **Step 4:** `report.ts`: in bảng điểm theo cấu hình và theo loại câu, áp các lần người đọc sửa điểm trong `eval/reviews.json` (`{ "<config>/<id>": { "correct": boolean, "why": string } }`). Thời gian chỉ tính các câu có `cachedTokens` dưới một nửa `inputTokens`.

### Task 5: Lấy điểm mốc

- [ ] **Step 1:** Chạy thử 2 câu mỗi cấu hình, đọc tận mắt prompt và câu trả lời.
- [ ] **Step 2:** Chạy đủ ba cấu hình.
- [ ] **Step 3:** Đọc lại mọi câu bị chấm sai và 6 câu `none`, ghi `eval/reviews.json` kèm lý do.
- [ ] **Step 4:** Ghi bảng điểm mốc vào `eval/README.md`, thêm một đoạn vào `AGENTS.md` và `docs/chuc-nang.md`.
- [ ] **Step 5:** Toàn bộ test, lint, kiểm tra kiểu, build đều qua.
