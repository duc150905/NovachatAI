# Message Feedback Persistence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the thumbs-up / thumbs-down on an AI answer survive a page reload,
and stop discarding the reason the user picks when they thumb something down.

**Architecture:** Two nullable columns on `messages`. A server action updates them
after verifying the message belongs to a chat the caller owns. On the client the
feedback travels in a map held by `ChatClient` alongside the messages — never
inside `UIMessage`, which cannot carry it and would ship it to the model.

**Tech Stack:** Next.js 16.2.6 App Router, React 19, Drizzle ORM over Supabase
Postgres, `ai` v6 / `@ai-sdk/react`.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-17-message-feedback-design.md`. Unlike the
  older production-readiness spec, this one was written against the code as it is
  now and its claims were checked against the live database.
- No new npm dependencies.
- **No automated test framework exists in this project.** There is no `pytest`,
  `vitest`, or `jest` — do not invent one and do not add one. Per-task
  verification is `npx tsc --noEmit` plus `npm run lint`, followed by the explicit
  manual checks written into each task. Task 5 is the full manual pass.
- **Lint baseline is 0 problems.** The 13 pre-existing problems that earlier plans
  worked around were fixed in commit `a4fac0f`. Any new lint output is a
  regression introduced by this work.
- Schema changes ship as a Drizzle migration in `supabase/migrations/`. Never
  hand-edit the database.
- Every server action is guarded by `getRequiredUser()`. Ownership of a chat is
  enforced in application code because `chats.user_id` has no FK to `auth.users`.
- Comments in this codebase are Vietnamese and explain *why*, not *what*. Match
  that. Do not add comments that restate the line below them.

## Verified starting state

Checked directly against the development database before writing this plan — do
not re-derive these, and do not trust older docs that disagree:

- `messages` has exactly 6 columns: `id` (text), `chat_id` (uuid), `role` (text),
  `content` (text), `created_at` (timestamptz), `attachments` (jsonb). No feedback
  columns yet.
- `drizzle.__drizzle_migrations` holds **7 rows** whose timestamps match all 7
  entries in `supabase/migrations/meta/_journal.json`, including the hand-written
  `0005_enable_rls` and `0006_rls_policies`. So `drizzle-kit migrate` will apply
  only the new migration and will **not** try to recreate existing policies.
- 8 RLS policies exist, including `messages_update_own` for UPDATE. **No RLS
  migration is needed in this work.**
- `meta/` has snapshots only up to `0004`. That is expected: `0005`/`0006` change
  only policies, which Drizzle's schema does not model. `drizzle-kit generate`
  diffs against `0004_snapshot.json`, which is correct here.

## File Structure

| File | Responsibility |
| --- | --- |
| `src/db/schema.ts` | The two columns, and the single exported `MessageFeedback` type every other file imports |
| `src/app/chat/actions.ts` | `setMessageFeedback` — the only write path for these columns, with the ownership check |
| `src/components/chat/chat-client.tsx` | Owns the feedback map, the optimistic update, and the failure toast |
| `src/components/chat/chat-messages.tsx` | Pass-through only. Owns nothing. |
| `src/components/chat/chat-message.tsx` | Renders the two buttons from a prop; no local feedback state |

`feedback-dialog.tsx` is **not** modified. It already calls
`onSelect(reason)` with the chosen string — only its call site throws the value
away.

---

### Task 1: Schema, migration, and applying it

**Files:**
- Modify: `src/db/schema.ts`
- Create: a generated migration under `supabase/migrations/` (expect `0007_*.sql`)

**Interfaces:**
- Consumes: nothing.
- Produces: `MESSAGE_FEEDBACK_VALUES` (a `readonly ["up", "down"]` tuple) and
  `type MessageFeedback = "up" | "down"`, both exported from `src/db/schema.ts`.
  Columns `messages.feedback` and `messages.feedback_reason`, reachable in Drizzle
  as `messages.feedback` and `messages.feedbackReason`.

- [ ] **Step 1: Add the type and the columns**

In `src/db/schema.ts`, above the `messages` table, add:

```ts
// Một nguồn duy nhất cho hai giá trị hợp lệ: cột trong DB, server action và hai
// component ở client đều đọc từ đây, để không có chỗ nào tự khai lại rồi lệch.
export const MESSAGE_FEEDBACK_VALUES = ["up", "down"] as const;
export type MessageFeedback = (typeof MESSAGE_FEEDBACK_VALUES)[number];
```

Then inside the `messages` table definition, after the `attachments` column:

```ts
    feedback: text("feedback", { enum: MESSAGE_FEEDBACK_VALUES }), // null = chưa bấm
    // Chỉ có nghĩa khi feedback = "down". Bỏ dấu hoặc đổi sang "up" thì phải xoá
    // cột này cùng lúc, xem setMessageFeedback.
    feedbackReason: text("feedback_reason"),
```

- [ ] **Step 2: Generate the migration**

Run:

```bash
npx drizzle-kit generate
```

Expected: a new `supabase/migrations/0007_<random-name>.sql` containing two
`ALTER TABLE "messages" ADD COLUMN` statements, plus a new `0007_snapshot.json`
and a new entry in `meta/_journal.json`.

- [ ] **Step 3: Read the generated SQL before applying it**

Open the generated file. It must add exactly two nullable columns and nothing
else. If it contains any `DROP`, any change to `id`, or anything touching
`chats`, **stop and report** — that means the schema drifted from the snapshot
and applying it would lose data.

- [ ] **Step 4: Apply it to the development database**

Run:

```bash
npx drizzle-kit migrate
```

Expected: it applies only `0007` and reports success. It must not error about
existing policies; if it does, stop and report, because that means the migration
tracking state is not what this plan verified.

- [ ] **Step 5: Confirm the columns exist**

In the Supabase Table Editor, open `messages`. Expected: `feedback` and
`feedback_reason` are present, both empty for every existing row.

Rollback, if it is ever needed — the change is two nullable columns, so undoing it
loses only feedback data:

```sql
ALTER TABLE "messages" DROP COLUMN "feedback";
ALTER TABLE "messages" DROP COLUMN "feedback_reason";
```

A rollback must also ship as its own forward migration, and the corresponding
`meta/_journal.json` entry and snapshot must be removed by hand. `git revert`
alone leaves the database ahead of the code.

- [ ] **Step 6: Verify and commit**

```bash
npx tsc --noEmit
npm run lint
```

Expected: no output from either, matching the 0-problem baseline.

```bash
git add src/db/schema.ts supabase/migrations
git commit -m "Add columns for message feedback and its reason"
```

---

### Task 2: The server action

**Files:**
- Modify: `src/app/chat/actions.ts`

**Interfaces:**
- Consumes: `MessageFeedback` from `@/db/schema` (Task 1).
- Produces:
  ```ts
  setMessageFeedback(
    messageId: string,
    value: MessageFeedback | null,
    reason?: string
  ): Promise<void>
  ```
  Throws on an unknown or unowned `messageId`.

- [ ] **Step 1: Extend the schema import**

`src/app/chat/actions.ts` line 4 currently reads:

```ts
import { chats, messages, type MessageAttachment } from "@/db/schema";
```

Change it to:

```ts
import { chats, messages, type MessageAttachment, type MessageFeedback } from "@/db/schema";
```

- [ ] **Step 2: Add the action**

Append to `src/app/chat/actions.ts`:

```ts
/**
 * Lưu hoặc xoá phản hồi thích / không thích của một câu trả lời.
 *
 * `value === null` nghĩa là người dùng bấm lại đúng nút đang sáng để bỏ dấu.
 *
 * CỐ TÌNH không gọi revalidatePath: client đã tự cập nhật trạng thái nút ngay khi
 * bấm, nên làm mới lại server component chỉ tốn một vòng và có nguy cơ dựng lại
 * cây tin nhắn giữa lúc đang trò chuyện.
 */
export async function setMessageFeedback(
  messageId: string,
  value: MessageFeedback | null,
  reason?: string
) {
  const user = await getRequiredUser();

  // messageId đến từ client nên không được tin: nếu không kiểm, bất kỳ ai cũng
  // đặt được phản hồi lên tin nhắn trong đoạn chat của người khác. Bảng messages
  // không giữ user_id, nên quyền sở hữu phải tra qua chats — cùng cách mà
  // api/chat/route.ts kiểm truncateAfterMessageId.
  const owned = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(chats, eq(messages.chatId, chats.id))
    .where(and(eq(messages.id, messageId), eq(chats.userId, user.id)))
    .limit(1);

  if (owned.length === 0) {
    throw new Error("Không tìm thấy tin nhắn hoặc không có quyền truy cập");
  }

  await db
    .update(messages)
    .set({
      feedback: value,
      // Lý do chỉ thuộc về "down". Bỏ dấu hay chuyển sang "up" mà giữ lại lý do
      // cũ sẽ để trong DB một câu giải thích mồ côi, không còn gắn với gì cả.
      feedbackReason: value === "down" ? reason ?? null : null,
    })
    .where(eq(messages.id, messageId));
}
```

Do **not** add a `role = 'assistant'` condition. The spec rules it out on purpose:
the UI only offers the buttons on AI answers, and a user setting feedback on their
own message would harm nothing, so the check would guard against something nobody
can do and nothing that matters.

- [ ] **Step 3: Verify and commit**

```bash
npx tsc --noEmit
npm run lint
```

Expected: no output from either.

```bash
git add src/app/chat/actions.ts
git commit -m "Add the one write path for message feedback"
```

---

### Task 3: Carry feedback from the database to the buttons

This is the task that actually fixes the reported behaviour. After it, thumbs
survive a reload; the dislike reason is still discarded until Task 4.

**Files:**
- Modify: `src/components/chat/chat-client.tsx`
- Modify: `src/components/chat/chat-messages.tsx`
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Consumes: `setMessageFeedback` (Task 2), `MessageFeedback` (Task 1).
- Produces: props on both child components:
  ```ts
  feedback: Record<string, { value: MessageFeedback; reason: string | null }>  // ChatMessages
  onFeedback: (messageId: string, value: MessageFeedback | null, reason?: string) => void
  ```
  and on `ChatMessage`:
  ```ts
  feedback?: MessageFeedback | null
  onFeedback?: (messageId: string, value: MessageFeedback | null, reason?: string) => void
  ```

- [ ] **Step 1: Let `DBMessage` see the new columns**

`getChatMessages` does `db.select().from(messages)`, so the new columns arrive in
the payload automatically — but `DBMessage` in `chat-client.tsx` is a hand-written
interface, not inferred from the schema, so it will silently ignore them and the
map built in Step 3 would come out empty with **no compile error**.

In `src/components/chat/chat-client.tsx`, extend the interface at line 12:

```ts
interface DBMessage {
  id: string;
  chatId: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  attachments?: MessageAttachment[] | null;
  createdAt: Date;
  feedback?: MessageFeedback | null;
  feedbackReason?: string | null;
}
```

- [ ] **Step 2: Add the imports**

In the same file, change line 9 and add two imports:

```ts
import type { MessageAttachment, MessageFeedback } from "@/db/schema";
import { setMessageFeedback } from "@/app/chat/actions";
import { useToast } from "@/components/ui/toast";
```

`useToast` is safe here: `chat/layout.tsx` wraps everything in `ToastProvider`.

- [ ] **Step 3: Hold the map, and write through it**

Inside `ChatClient`, after the existing `useChat` call, add:

```ts
  const { showToast } = useToast();

  // Phản hồi đi SONG SONG với messages thay vì nằm trong UIMessage. Kiểu đó của
  // AI SDK không có chỗ cho nó, và chat-messages.tsx dựng lại mỗi tin nhắn hoàn
  // toàn từ `parts` nên thứ gì ngoài `parts` đều bị rơi. Nhét vào `metadata` thì
  // đi được, nhưng metadata theo request lên server ở mọi lượt — tức trả tiền
  // token để gửi cho model một lượt bấm thích mà nó buộc phải bỏ qua.
  const [feedback, setFeedback] = useState<
    Record<string, { value: MessageFeedback; reason: string | null }>
  >(() =>
    Object.fromEntries(
      initialMessages
        .filter((message) => message.feedback === "up" || message.feedback === "down")
        .map((message) => [
          message.id,
          { value: message.feedback as MessageFeedback, reason: message.feedbackReason ?? null },
        ])
    )
  );

  // Ảnh chiếu của `feedback` để handleFeedback KHÔNG phải khai nó trong danh sách
  // phụ thuộc. Nếu khai, hàm này đổi identity mỗi lần có ai bấm thích, mà bộ so
  // sánh memo của ChatMessage so `onFeedback` theo identity — nghĩa là mọi tin
  // nhắn trong đoạn chat render lại, kể cả toàn bộ markdown, ở mỗi lượt bấm.
  const feedbackRef = useRef(feedback);
  useEffect(() => {
    feedbackRef.current = feedback;
  }, [feedback]);

  const handleFeedback = useCallback(
    async (messageId: string, value: MessageFeedback | null, reason?: string) => {
      const previous = feedbackRef.current[messageId];

      // Đổi màu nút ngay. Đây là thao tác phụ, không đáng để người dùng ngồi chờ
      // một vòng mạng — và cũng không đáng một spinner.
      setFeedback((prev) => {
        const next = { ...prev };
        if (value === null) delete next[messageId];
        else next[messageId] = { value, reason: reason ?? null };
        return next;
      });

      try {
        await setMessageFeedback(messageId, value, reason);
      } catch (error) {
        console.error("Không lưu được phản hồi:", error);
        setFeedback((prev) => {
          const next = { ...prev };
          if (previous) next[messageId] = previous;
          else delete next[messageId];
          return next;
        });
        showToast("Không lưu được phản hồi, thử lại sau.");
      }
    },
    [showToast]
  );
```

`[showToast]` is a safe dependency and does not reintroduce the identity problem:
`ToastProvider` already wraps `showToast` in `useCallback` and the context value in
`useMemo` (`src/components/ui/toast.tsx:26-35`), with a comment explaining exactly
why. Verified — do not add a `useRef` around it as well.

- [ ] **Step 4: Pass both down**

Change the `<ChatMessages ... />` call (around line 288) to add two props:

```tsx
      <ChatMessages
        messages={messages}
        isLoading={isLoading}
        status={status}
        chatInputComponent={renderChatInput}
        onRegenerate={handleRegenerate}
        onEdit={handleEditMessage}
        feedback={feedback}
        onFeedback={handleFeedback}
      />
```

- [ ] **Step 5: Thread them through `ChatMessages`**

In `src/components/chat/chat-messages.tsx`, add to `ChatMessagesProps`:

```ts
  feedback: Record<string, { value: MessageFeedback; reason: string | null }>;
  onFeedback: (messageId: string, value: MessageFeedback | null, reason?: string) => void;
```

Import the type:

```ts
import type { MessageFeedback } from "@/db/schema";
```

Add both to the destructured parameter list, then pass them to `<ChatMessage>`
(around line 216) — the value for this specific message, not the whole map:

```tsx
              feedback={msg.id ? feedback[msg.id]?.value ?? null : null}
              onFeedback={onFeedback}
```

- [ ] **Step 6: Read from the prop in `ChatMessage`**

In `src/components/chat/chat-message.tsx`:

Import the type:

```ts
import type { MessageFeedback } from "@/db/schema";
```

Add to `ChatMessageProps`:

```ts
  feedback?: MessageFeedback | null;
  onFeedback?: (messageId: string, value: MessageFeedback | null, reason?: string) => void;
```

Add both to the destructured parameters of `function ChatMessage({ ... })`.

**Delete** this line (currently line 149):

```ts
  const [liked, setLiked] = useState<boolean | null>(null);
```

Replace the two feedback buttons with versions that read the prop. The thumbs-up
button becomes:

```tsx
              <button
                onClick={() => {
                  if (!message.id || !onFeedback) return;
                  const next = feedback === "up" ? null : "up";
                  onFeedback(message.id, next);
                  if (next === "up") showToast(THANKS_MESSAGE);
                }}
                className={`p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer ${feedback === "up" ? "text-purple-500" : ""
                  }`}
                title="Thích"
              >
                <ThumbsUp className="h-4 w-4" />
              </button>
```

and the thumbs-down button:

```tsx
              <button
                onClick={() => {
                  if (!message.id || !onFeedback) return;
                  const next = feedback === "down" ? null : "down";
                  // Ghi NGAY, không đợi hộp thoại: người dùng đóng nó bằng X hay
                  // Escape thì nút vẫn phải giữ được dấu đỏ sau khi tải lại trang.
                  onFeedback(message.id, next);
                  if (next === "down") setShowFeedbackDialog(true);
                }}
                className={`p-1.5 rounded-lg hover:bg-nc-sidebar-hover transition cursor-pointer ${feedback === "down" ? "text-red-500" : ""
                  }`}
                title="Không thích"
              >
                <ThumbsDown className="h-4 w-4" />
              </button>
```

- [ ] **Step 7: Teach the memo comparator about the new props**

Without this the buttons **never change colour** — React sees no prop change and
skips the re-render. There is no error message; the button simply looks stuck.

In the comparator at the bottom of `chat-message.tsx`, add two lines beside the
existing `prev.onEdit === next.onEdit`:

```ts
    prev.feedback === next.feedback &&
    prev.onFeedback === next.onFeedback &&
```

- [ ] **Step 8: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: no output from either. In particular there must be no unused-variable
warning for `useState` in `chat-message.tsx` — it is still used by `copied`,
`isEditing` and the dialogs, so the import stays.

- [ ] **Step 9: Check it by hand before committing**

Start the app, open a conversation with at least one AI answer, then:

1. Click thumbs-up. Expected: it turns purple **and** the thank-you toast appears.
2. Reload the page. Expected: still purple. This is the behaviour the whole task
   exists for — if it resets, the map in Step 3 is coming out empty, and Step 1 is
   the first thing to re-check.
3. Click the purple thumbs-up again. Expected: colour clears.
4. Reload. Expected: still cleared.

- [ ] **Step 10: Commit**

```bash
git add src/components/chat/chat-client.tsx src/components/chat/chat-messages.tsx src/components/chat/chat-message.tsx
git commit -m "Keep the thumbs on an answer after a reload"
```

---

### Task 4: Stop discarding the dislike reason

**Files:**
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Consumes: `onFeedback` (Task 3). `FeedbackDialog` already calls
  `onSelect(reason: string)` with the chosen string — it needs no change.
- Produces: nothing new.

- [ ] **Step 1: Pass the reason through**

In `src/components/chat/chat-message.tsx`, the dialog is currently rendered
(around line 489) with the reason dropped:

```tsx
          {showFeedbackDialog && (
            <FeedbackDialog
              onSelect={() => {
                setShowFeedbackDialog(false);
                showToast(THANKS_MESSAGE);
              }}
              onClose={() => setShowFeedbackDialog(false)}
            />
          )}
```

Replace with:

```tsx
          {showFeedbackDialog && (
            <FeedbackDialog
              onSelect={(reason) => {
                setShowFeedbackDialog(false);
                // Lượt ghi thứ hai của một lần không thích: cùng giá trị "down"
                // đã ghi lúc bấm nút, giờ điền thêm lý do vừa chọn.
                if (message.id) onFeedback?.(message.id, "down", reason);
                showToast(THANKS_MESSAGE);
              }}
              onClose={() => setShowFeedbackDialog(false)}
            />
          )}
```

- [ ] **Step 2: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: no output from either.

- [ ] **Step 3: Check it by hand**

Click thumbs-down on an answer, pick "Không đúng sự thật", then open the
`messages` row in the Supabase Table Editor. Expected: `feedback` is `down` and
`feedback_reason` is exactly `Không đúng sự thật`.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/chat-message.tsx
git commit -m "Keep the reason the user picked when disliking an answer"
```

---

### Task 5: Full manual pass

**Files:** none.

Run every check below against a running app and a real database. Report the
actual observed result for each, not "should work".

- [ ] **Step 1: Like survives a reload** — thumbs-up an answer, reload. Expected:
  still purple.

- [ ] **Step 2: Dislike with a reason** — thumbs-down, pick a reason. Expected:
  the row has `feedback = 'down'` and that exact reason string.

- [ ] **Step 3: Dislike with the dialog dismissed** — thumbs-down on a different
  answer, close the dialog with Escape, reload. Expected: the thumb is still red
  and `feedback_reason` is empty. This is the case that justifies writing twice
  instead of waiting for the dialog.

- [ ] **Step 4: Un-clicking clears both columns** — click the lit thumb again,
  reload. Expected: no colour, and both `feedback` and `feedback_reason` are
  `null` in the database.

- [ ] **Step 5: Switching from down to up clears the reason** — dislike an answer
  with a reason, then click thumbs-up on the same answer. Expected: `feedback`
  becomes `up` and `feedback_reason` goes back to `null`, leaving no orphaned
  explanation.

- [ ] **Step 6: Regenerating drops the old feedback** — like an answer, then
  regenerate it. Expected: the old row is gone with its feedback, and the new
  answer starts with no thumb lit.

- [ ] **Step 7: Feedback does not reach the model** — open the Network tab, send a
  message, and inspect the request body to `/api/chat`. Expected: no `feedback`
  or `feedback_reason` anywhere in the payload. This is the check that the map
  stayed out of `UIMessage`.

- [ ] **Step 8: Many messages, one click** — in a conversation with several
  answers, click one thumb. Expected: no visible flicker or reflow in the other
  messages. A stutter here means `feedbackRef` was skipped and `handleFeedback`
  is changing identity on every click.

- [ ] **Step 9: Baseline intact**

```bash
npm run lint
npm run build
```

Expected: lint prints nothing, build succeeds.

---

## A copy question for the project owner, not a code task

`feedback-dialog.tsx` tells the user "Ý kiến của bạn sẽ giúp NovaChat trả lời tốt
hơn." After this work the feedback is stored for a human to read; it does not
reach the model and does not change later answers. The sentence is therefore
optimistic rather than accurate.

Leaving it is defensible — the owner reading the reasons and improving the prompt
is a real path, and the big assistants word it much the same way. **Do not change
it as part of this plan.** Raise it and let the owner decide.

## Out of scope

- Feeding feedback into the prompt. Rejected in the spec, with reasons.
- Any page in the app for reading feedback. Read it in the Supabase Table Editor.
- A free-text box for the "Khác" reason.
- Counts, charts, or aggregates.
- Adding a test framework. That is its own project.
