# Streaming Markdown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render an assistant reply as formatted markdown while it streams
(instead of raw text that reformats at the end), make fenced code blocks
appear whole rather than typing themselves out, let the user scroll up
mid-reply without being yanked back, and stop holding the reveal seconds
behind the data.

**Architecture:** One new pure string function that repairs a mid-stream
markdown prefix, consumed by the existing message renderer; plus two small
independent fixes — a scroll-pin race in the message list and a throttle
constant in the reveal hook. No schema change, no server change, no new
dependencies.

**Tech Stack:** Next.js 16 App Router, React 19, `react-markdown` +
`remark-gfm`, TypeScript.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-14-streaming-markdown-design.md`.
- No new npm dependencies.
- No automated test framework in this repo. Verification per task is
  `npx tsc --noEmit` + `npm run lint`, against a baseline of exactly **13
  pre-existing problems** (11 errors, 2 warnings) spread across
  `src/app/chat/page.tsx`, `src/app/chat/layout.tsx`,
  `src/components/chat/chat-input.tsx`, `src/lib/supabase/middleware.ts`,
  `src/app/(auth)/actions.ts`, `src/app/(auth)/login/page.tsx`,
  `src/app/auth/callback/route.ts`, `src/app/chat/[chatId]/page.tsx`. These
  are expected and must NOT be fixed. Bar: tsc clean, count still exactly 13.
- Comments and user-facing strings stay Vietnamese, matching each file's
  existing style — these files explain *why*, not *what*.
- Do not change the `components` overrides passed to `ReactMarkdown`
  (inline code, `CodeBlock`, etc.) — only what text is fed to it.

---

### Task 1: Partial-markdown repair function

**Files:**
- Create: `src/lib/markdown/complete-partial-markdown.ts`

**Interfaces:**
- Produces: `completePartialMarkdown(text: string): string`, a default-free
  named export. Task 2 consumes exactly this name and signature.

- [ ] **Step 1: Create the file**

```ts
/**
 * Vá một đoạn markdown bị cắt giữa chừng thành markdown hợp lệ.
 *
 * Vì sao cần: trong lúc stream, phần chữ đã hiện chỉ là TIỀN TỐ của câu trả
 * lời. Đưa thẳng tiền tố đó cho trình phân tích markdown thì cú pháp dở dang
 * hiện ra sai — `**bo` thành dấu sao trần, một dấu ``` chưa đóng nuốt trọn
 * phần còn lại vào khối code.
 *
 * Đây là heuristic có chủ ý, không phải trình phân tích đầy đủ: nó chỉ xử lý
 * phần ĐUÔI đang bị cắt, vì phần phía trước đã từng là markdown hoàn chỉnh ở
 * các khung hình trước.
 */

/** Đếm số lần `sub` xuất hiện trong `s`. */
function countOf(s: string, sub: string): number {
  return s.split(sub).length - 1;
}

export function completePartialMarkdown(text: string): string {
  // 1. Khối code chưa đóng thì giữ lại HẲN, không hiện dở.
  //
  // Vừa tránh được lỗi nuốt phần còn lại, vừa là điều người dùng muốn: code
  // bật ra nguyên khối lúc đã đủ, chứ không gõ ra từng ký tự như văn xuôi.
  const fenceCount = countOf(text, "```");
  const out = fenceCount % 2 === 1 ? text.slice(0, text.lastIndexOf("```")) : text;

  // Chỉ vá phần sau khối code hoàn chỉnh cuối cùng: mọi thứ trước đó đã trọn
  // vẹn rồi, mà đụng vào thì lại đếm nhầm dấu ``` của chính khối code.
  const lastFence = out.lastIndexOf("```");
  const head = lastFence === -1 ? "" : out.slice(0, lastFence + 3);
  let tail = lastFence === -1 ? out : out.slice(lastFence + 3);

  // 2. Link/ảnh viết dở thì cắt bỏ, vì `[chữ](http` hiện ra rất khó coi.
  const linkOpen = tail.lastIndexOf("[");
  if (linkOpen !== -1 && !/^!?\[[^\]]*\]\([^)]*\)/.test(tail.slice(linkOpen))) {
    const from = linkOpen > 0 && tail[linkOpen - 1] === "!" ? linkOpen - 1 : linkOpen;
    tail = tail.slice(0, from);
  }

  // 3. Cặp nhấn mạnh chưa khép thì khép tạm, để chữ hiện ra đã có định dạng
  //    thay vì lòi dấu câu. Thứ tự quan trọng: xử lý `**` trước `*`.
  const closers: string[] = [];
  if (countOf(tail, "`") % 2 === 1) closers.push("`");
  if (countOf(tail, "**") % 2 === 1) closers.push("**");
  if (countOf(tail.replace(/\*\*/g, ""), "*") % 2 === 1) closers.push("*");
  if (countOf(tail, "__") % 2 === 1) closers.push("__");
  if (countOf(tail.replace(/__/g, ""), "_") % 2 === 1) closers.push("_");

  return head + tail + closers.reverse().join("");
}
```

- [ ] **Step 2: Verify**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13 problems, nothing in the new file.

- [ ] **Step 3: Sanity-check the function by hand**

There is no test framework, so check the logic by reading it against these
cases and confirming each behaves as described. Write the results in your
report; do not add a test file.

| Input | Expected output |
| --- | --- |
| `"# Xin chào"` | unchanged |
| `"Đây là **đậ"` | `"Đây là **đậ**"` |
| `` "Chạy `npm ru" `` | `` "Chạy `npm ru`" `` |
| ` "```js\nconst a = 1;" ` | `""` (whole unclosed block withheld) |
| ` "Xong.\n```js\nconst a = 1;\n```" ` | unchanged (fence closed) |
| ` "```js\nconst a=1;\n```\nSau đó **đậ" ` | same, with `**` appended |
| `"Xem [tài liệu](http"` | `"Xem "` |
| `"Xem [tài liệu](http://x) rồi"` | unchanged |

- [ ] **Step 4: Commit**

```bash
git add src/lib/markdown/complete-partial-markdown.ts
git commit -m "$(cat <<'EOF'
Add a repair pass for mid-stream markdown prefixes

A prefix of a streaming reply is usually not valid markdown on its own, so
rendering it directly shows stray syntax and an unclosed fence swallows the
rest of the reply. This closes dangling emphasis, drops a half-written link,
and withholds an unclosed code block until its closing fence arrives.
EOF
)"
```

---

### Task 2: Render markdown while streaming

**Files:**
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Consumes: `completePartialMarkdown(text: string): string` from
  `@/lib/markdown/complete-partial-markdown` (Task 1).

- [ ] **Step 1: Import the repair function**

Add alongside the existing imports at the top of the file:

```ts
import { completePartialMarkdown } from "@/lib/markdown/complete-partial-markdown";
```

- [ ] **Step 2: Feed the repaired text to ReactMarkdown and delete the plain-text branch**

Find the assistant-body branch (currently around lines 297-302):

```tsx
            {isAnimating ? (
              /* While streaming: plain text for smooth rendering */
              <p className="whitespace-pre-wrap">{streamedContent}</p>
            ) : (
              /* After done: full Markdown */
              <ReactMarkdown
```

The conditional goes away entirely: `ReactMarkdown` is now always used.
Remove the `{isAnimating ? (...) : (` opening and its matching `)}` closing
so only the `<ReactMarkdown ...>...</ReactMarkdown>` element remains in
place, and change the text it receives.

Locate where `streamedContent` is currently passed as the markdown source
(the child of `<ReactMarkdown>`), and pass the repaired text instead. Add a
`useMemo` above the return so the repair runs once per render rather than
inside JSX:

```tsx
  // Vá cú pháp dở dang trước khi đưa cho trình phân tích markdown: phần chữ
  // đang hiện chỉ là tiền tố của câu trả lời (xem complete-partial-markdown).
  const markdownSource = useMemo(
    () => completePartialMarkdown(streamedContent),
    [streamedContent]
  );
```

`useMemo` must be imported from React — check the existing import line at
the top of the file and extend it if `useMemo` is not already there. Place
the `useMemo` with the component's other hooks, before any early return, so
rules of hooks hold (this file early-returns for the user-message and
editing branches).

Keep `isAnimating` in use where it still matters (it gates the action-button
row and similar) — only its use for choosing the renderer goes away. If
removing that use leaves `isAnimating` entirely unused, drop it from the
`useSmoothText` destructure too; if it is still used, leave it.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13, nothing new in `chat-message.tsx`.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/chat-message.tsx
git commit -m "$(cat <<'EOF'
Render assistant replies as markdown while they stream

The body used to render as raw text until the reveal animation finished,
so headings, bold text and table pipes showed as literal syntax and the
whole block reformatted in one jump at the end. It now goes through the
markdown renderer throughout, over a prefix repaired to stay valid.
EOF
)"
```

---

### Task 3: Fix the scroll-pin race

**Files:**
- Modify: `src/components/chat/chat-messages.tsx`

**Interfaces:** none shared with other tasks.

- [ ] **Step 1: Replace the deferred measurement with an immediate release**

The bug: `handleUserScrollIntent` defers its measurement with
`requestAnimationFrame`, but the `pin()` loop also runs every frame and was
registered first — so `pin()` restores the bottom position before the
measurement reads it, the distance always comes out under the threshold, and
the pin never releases.

Find the current handler (around line 119-127):

```tsx
  const handleUserScrollIntent = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Đọc ở khung hình kế tiếp, sau khi trình duyệt đã cập nhật scrollTop.
    requestAnimationFrame(() => {
      // Ngưỡng 80px: coi như vẫn đang "bám đáy" nếu chỉ lệch trong khoảng này.
      stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    });
  };
```

Replace with:

```tsx
  // Nhả chốt NGAY trong sự kiện, không đo ở khung hình sau. Vòng `pin()` cũng
  // chạy mỗi khung và được đăng ký trước, nên nó sẽ kéo về đáy xong xuôi rồi
  // phép đo mới chạy — lúc đó lúc nào cũng thấy "đang ở đáy" và chốt không bao
  // giờ nhả ra được. Ý định cuộn lên đọc ngược đã nằm sẵn trong deltaY, không
  // cần đo gì thêm.
  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) stickToBottomRef.current = false;
  };

  // Chạm và bàn phím không có dấu hiệu hướng rõ như deltaY, nên vẫn phải đo —
  // nhưng đo trên sự kiện `scroll` của chính vùng cuộn (bên dưới), không phải
  // ở khung hình sau.
  const handleTouchOrKey = () => {
    stickToBottomRef.current = false;
  };

  // Bật lại chốt khi người dùng tự cuộn về sát đáy. Đọc ở đây là đúng thời
  // điểm: sự kiện `scroll` bắn ra sau khi trình duyệt đã cập nhật scrollTop.
  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    // Ngưỡng 80px: coi như vẫn đang "bám đáy" nếu chỉ lệch trong khoảng này.
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) {
      stickToBottomRef.current = true;
    }
  };
```

- [ ] **Step 2: Rewire the container's handlers**

Find (around line 140-147):

```tsx
    <div
      ref={scrollContainerRef}
      onWheel={handleUserScrollIntent}
      onTouchMove={handleUserScrollIntent}
      onKeyDown={handleUserScrollIntent}
      className="flex-1 overflow-y-auto"
```

Replace with:

```tsx
    <div
      ref={scrollContainerRef}
      onWheel={handleWheel}
      onTouchMove={handleTouchOrKey}
      onKeyDown={handleTouchOrKey}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto"
```

Note the asymmetry is deliberate: releasing the pin is driven by user input
events, re-arming is driven by the resulting scroll position. `handleScroll`
fires for programmatic scrolls too, but that is harmless — a programmatic
scroll only ever lands at the bottom, and re-arming an already-armed pin is
a no-op.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13, nothing new. In particular there
must be no unused-variable error for a leftover `handleUserScrollIntent` —
it should be gone.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/chat-messages.tsx
git commit -m "$(cat <<'EOF'
Let the reader scroll up while a reply streams

Releasing the auto-scroll pin was decided a frame late, by which time the
per-frame pin loop had already restored the bottom position, so the check
always concluded the reader was still at the bottom and the view snapped
back. An upward wheel now releases the pin during the event itself.
EOF
)"
```

---

### Task 4: Let the reveal keep up with the stream

**Files:**
- Modify: `src/hooks/use-smooth-text.ts`

**Interfaces:** none shared with other tasks.

- [ ] **Step 1: Raise the per-frame ceiling and correct its comment**

Find the `MAX_CHARS_PER_FRAME` constant and the block comment above it
(currently around lines 34-45, ending `const MAX_CHARS_PER_FRAME = 8;`).

Replace the whole comment block and the constant with:

```ts
// Trần mỗi khung hình. Đây là thứ quyết định cảm giác nhanh/chậm.
//
// Không có trần thì tốc độ hiện chữ bị Gemini quyết định: model trả ~90 ký tự
// mỗi ~100ms, nên vòng lặp phải nhả tới ~22 ký tự (≈4 từ) trong một khung hình
// mới bám kịp — mắt đọc ra thành "quăng cả cụm" chứ không phải gõ chữ.
//
// Trần cũ là 8, đo trên câu trả lời dài thật (4296 ký tự về trong 4548ms) thì
// chữ hiện xong MUỘN HƠN lúc dữ liệu về xong khoảng 4,6 giây — chữ đã nằm sẵn
// trong máy mà vẫn cố tình giữ lại. 24 ký tự/khung (~1440/giây ở 60fps) nằm
// trên hẳn tốc độ model trả về, nên phần hiện bám sát luồng thay vì tụt lại,
// mà vẫn là nhỏ giọt theo khung hình chứ không phải đổ ra một cục.
const MAX_CHARS_PER_FRAME = 24;
```

Leave `CATCH_UP_FRAMES` and `MIN_CHARS_PER_FRAME` untouched.

- [ ] **Step 2: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13.

- [ ] **Step 3: Commit**

```bash
git add src/hooks/use-smooth-text.ts
git commit -m "$(cat <<'EOF'
Let the text reveal keep pace with the stream

The per-frame ceiling held long replies back about 4.6 seconds past the
point the data had fully arrived. Raising it puts the reveal above the
model's own output rate, so it trails the stream instead of the clock.
EOF
)"
```

---

### Task 5: Manual verification pass

**Files:** none (verification only).

**Interfaces:** none.

- [ ] **Step 1: Start the app**

```bash
npm run dev
```

- [ ] **Step 2: Ask for a reply that exercises every construct**

Send a prompt that forces headings, bold text, a bulleted list, a table and
a fenced code block in one reply — for example, asking for a short guide to
a programming topic with a comparison table and a code example.

- [ ] **Step 3: Watch for raw syntax**

Expected: at no point during the reply do `####`, `**`, `|` or list markers
appear as literal characters. Text arrives already formatted.

- [ ] **Step 4: Watch the code block**

Expected: the code block does not type itself out character by character. It
is absent while incomplete, then appears whole and highlighted once its
closing fence arrives.

- [ ] **Step 5: Watch the end of the reply**

Expected: no visible re-layout jump when the reply finishes — the content is
already in its final rendered form.

- [ ] **Step 6: Scroll up mid-reply**

While a long reply is still streaming, scroll up. Expected: the view stays
where you put it and does not snap back. Scroll back down to the bottom:
the view resumes following the reply.

- [ ] **Step 7: Confirm a new message still pulls to the bottom**

Send another message. Expected: the view snaps to the bottom regardless of
where it was left.

- [ ] **Step 8: Check the pacing**

Expected: text still appears progressively rather than in one paste, but a
long reply now finishes close to when the data stops arriving rather than
seconds later.

No commit for this task. If any step fails, fix the relevant task's code and
re-run that task's verify step.
