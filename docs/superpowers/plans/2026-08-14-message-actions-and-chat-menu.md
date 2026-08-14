# Message Feedback & Chat Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the thumbs up/down buttons do something — a thank-you toast
and a reason dialog — remove the dead `...` control beside them, and add a
chat header with a `⋮` menu offering pin, rename, delete and a list of the
conversation's files.

**Architecture:** One new toast primitive, two new dialogs, one new header
component, and one new read-only server action. Feedback is not persisted.
Pin/rename/delete reuse the server actions the sidebar already calls, so the
two entry points cannot drift.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS v4, Drizzle,
TypeScript.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-14-message-actions-and-chat-menu-design.md`.
- No new npm dependencies.
- No automated test framework. Verification per task is `npx tsc --noEmit`
  plus `npm run lint`, against a baseline of exactly **13 pre-existing
  problems** (11 errors, 2 warnings) in `src/app/chat/page.tsx`,
  `src/app/chat/layout.tsx`, `src/components/chat/chat-input.tsx`,
  `src/lib/supabase/middleware.ts`, `src/app/(auth)/actions.ts`,
  `src/app/(auth)/login/page.tsx`, `src/app/auth/callback/route.ts`,
  `src/app/chat/[chatId]/page.tsx`. These must NOT be fixed. Bar: tsc clean,
  count still exactly 13.
- Comments and user-facing strings in Vietnamese, matching each file's style
  — these files explain *why*, not *what*.
- Colours come from the existing `--nc-popup-bg` / `--nc-popup-border` /
  `--nc-popup-text` / `--nc-popup-hover` variables. Do not introduce new
  colour variables.
- Every new server action must carry the same ownership guard the rest of
  `src/app/chat/actions.ts` uses (`eq(chats.userId, user.id)`), per
  `AGENTS.md`.
- Anything rendered as an overlay portals to `document.body` — the chat
  column creates stacking contexts that trap high `z-index` values, as
  already learned for `ImageLightbox`.

---

### Task 1: Toast

**Files:**
- Create: `src/components/ui/toast.tsx`
- Modify: `src/app/chat/layout.tsx`

**Interfaces:**
- Produces: `ToastProvider` (component) and `useToast(): { showToast: (message: string) => void }`,
  both named exports of `src/components/ui/toast.tsx`. Task 2 consumes
  `useToast`.

- [ ] **Step 1: Create the toast component**

Create `src/components/ui/toast.tsx`:

```tsx
"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Toast tối giản, tự dựng thay vì kéo thêm thư viện: cả app chỉ cần đúng một
 * dòng thông báo ngắn sau khi gửi phản hồi.
 *
 * Mỗi lúc chỉ hiện MỘT toast — thông báo sau đè lên thông báo trước. Xếp chồng
 * nhiều toast là chuyện chưa ai cần, mà lại kéo theo quản lý hàng đợi.
 */

const ToastContext = createContext<{ showToast: (message: string) => void } | null>(null);

const VISIBLE_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  // Đổi khoá mỗi lần hiện, để thông báo mới luôn đặt lại đồng hồ tự ẩn kể cả
  // khi nội dung trùng hệt thông báo đang hiện.
  const [key, setKey] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const showToast = useCallback((next: string) => {
    setMessage(next);
    setKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [message, key]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {/* Portal ra body: cột chat có nhiều lớp tạo stacking context, để nguyên
          tại chỗ thì z-index bị nhốt lại và toast chui xuống dưới nội dung. */}
      {mounted &&
        message !== null &&
        createPortal(
          <div
            key={key}
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] max-w-[90vw] rounded-xl border px-4 py-2.5 text-[14px] shadow-xl animate-fade-in pointer-events-none"
            style={{
              backgroundColor: "var(--nc-popup-bg)",
              borderColor: "var(--nc-popup-border)",
              color: "var(--nc-popup-text)",
            }}
          >
            {message}
          </div>,
          document.body
        )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast phải nằm trong <ToastProvider>");
  return context;
}
```

- [ ] **Step 2: Wrap the chat area**

In `src/app/chat/layout.tsx`, import `ToastProvider` and wrap the returned
tree's contents with it. Wrap the outermost `<div>`'s children (sidebar and
`<main>`), not the `<div>` itself, so the layout markup is unchanged.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/toast.tsx src/app/chat/layout.tsx
git commit -m "$(cat <<'EOF'
Add a minimal toast for short confirmations

Hand-rolled rather than pulled in, since the whole app needs one short
line of feedback and nothing more. One at a time, portalled out of the
chat column's stacking contexts.
EOF
)"
```

---

### Task 2: Feedback dialog, thumbs wiring, and removing the dead control

**Files:**
- Create: `src/components/chat/feedback-dialog.tsx`
- Modify: `src/components/chat/chat-message.tsx`

**Interfaces:**
- Consumes: `useToast` from `@/components/ui/toast` (Task 1).
- Produces: `FeedbackDialog`, default export, props
  `{ onSelect: (reason: string) => void; onClose: () => void }`.

- [ ] **Step 1: Create the dialog**

Create `src/components/chat/feedback-dialog.tsx`:

```tsx
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Hỏi lý do khi người dùng bấm không thích, theo mẫu của Gemini.
 *
 * Danh sách lý do CỐ TÌNH ngắn hơn mẫu: mẫu có thêm mục về tính năng cá nhân
 * hoá, mà NovaChat không có tính năng đó — để lại thì thành một lựa chọn không
 * ai chọn đúng được.
 */

const REASONS = [
  "Phản cảm / Không an toàn",
  "Không đúng sự thật",
  "Không tuân theo chỉ dẫn",
  "Khác",
];

interface FeedbackDialogProps {
  onSelect: (reason: string) => void;
  onClose: () => void;
}

export default function FeedbackDialog({ onSelect, onClose }: FeedbackDialogProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.55)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Phản hồi"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-2xl border p-5 shadow-2xl"
        style={{
          backgroundColor: "var(--nc-popup-bg)",
          borderColor: "var(--nc-popup-border)",
          color: "var(--nc-popup-text)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-[16px] font-semibold">Đã xảy ra lỗi gì?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1 rounded-lg hover:bg-nc-popup-hover transition cursor-pointer flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[13px] mt-1.5 opacity-70">
          Ý kiến của bạn sẽ giúp NovaChat trả lời tốt hơn.
        </p>

        <div className="flex flex-wrap gap-2 mt-4">
          {REASONS.map((reason) => (
            <button
              key={reason}
              type="button"
              onClick={() => onSelect(reason)}
              className="rounded-full border px-3.5 py-2 text-[13px] transition cursor-pointer hover:bg-nc-popup-hover"
              style={{ borderColor: "var(--nc-popup-border)" }}
            >
              {reason}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body
  );
}
```

- [ ] **Step 2: Wire the thumbs buttons and delete the dead control**

In `src/components/chat/chat-message.tsx`:

Add imports:

```ts
import { useToast } from "@/components/ui/toast";
import FeedbackDialog from "./feedback-dialog";
```

Add with the component's other hooks, **before any early return**:

```tsx
  const { showToast } = useToast();
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);
```

Define the thank-you message once near the other module constants so both
paths use the same string:

```ts
const THANKS_MESSAGE = "Cảm ơn bạn! Phản hồi của bạn giúp NovaChat tốt hơn.";
```

Change the thumbs-up handler so turning the state *on* also shows the toast,
while un-toggling stays silent:

```tsx
                onClick={() => {
                  const next = liked === true ? null : true;
                  setLiked(next);
                  if (next === true) showToast(THANKS_MESSAGE);
                }}
```

Change the thumbs-down handler so turning it *on* opens the dialog:

```tsx
                onClick={() => {
                  const next = liked === false ? null : false;
                  setLiked(next);
                  if (next === false) setShowFeedbackDialog(true);
                }}
```

Delete the `MoreHorizontal` button entirely (the one with
`title="Lựa chọn khác"` and no `onClick`). Remove `MoreHorizontal` from the
`lucide-react` import if nothing else in the file uses it — check first.

Render the dialog as a sibling inside the feedback bar's parent:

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

Note the spec's choice: dismissing the dialog leaves the thumbs-down tint on
and records nothing. Do not clear `liked` on close.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/feedback-dialog.tsx src/components/chat/chat-message.tsx
git commit -m "$(cat <<'EOF'
Make the feedback buttons do something

Thumbs up now acknowledges the rating, thumbs down asks what went wrong
using the reason list from the reference design minus the personalisation
entry, which this app has no feature to match. The neighbouring "..."
button, which had no handler at all, is gone.
EOF
)"
```

---

### Task 3: Files-in-conversation action and dialog

**Files:**
- Modify: `src/app/chat/actions.ts`
- Create: `src/components/chat/chat-files-dialog.tsx`

**Interfaces:**
- Produces: `getChatAttachments(chatId: string): Promise<MessageAttachment[]>`
  from `src/app/chat/actions.ts`, and `ChatFilesDialog` (default export,
  props `{ chatId: string; onClose: () => void }`). Task 4 renders the dialog.

- [ ] **Step 1: Add the server action**

In `src/app/chat/actions.ts`, follow the exact shape of the existing
`getChatMessages` — same auth guard, same ownership check on `chats.userId`.
Add:

```ts
/**
 * Danh sách tệp đính kèm của một đoạn chat, cũ trước mới sau.
 *
 * Đọc lại từ DB thay vì gom từ `messages` đang có trên client, vì menu nằm ở
 * header — ngoài phạm vi của ChatClient, không với tới state đó được.
 */
export async function getChatAttachments(chatId: string): Promise<MessageAttachment[]> {
  // ... auth + ownership guard, copied from getChatMessages ...
  // ... select attachments from messages where chatId, order by createdAt asc ...
  // ... flatten the non-null arrays and return ...
}
```

Write the real body following `getChatMessages` in the same file — read it
first and mirror its guard exactly. Import the `MessageAttachment` type from
`@/db/schema`.

- [ ] **Step 2: Create the dialog**

Create `src/components/chat/chat-files-dialog.tsx`. It:

- takes `{ chatId, onClose }`,
- loads via `getChatAttachments(chatId)` in an effect, with a loading state,
- renders the same overlay shape as `feedback-dialog.tsx` (portal to body,
  backdrop click closes, Escape closes, stop propagation on the panel) —
  match that file's structure so the two dialogs look like siblings,
- lists each attachment: images as a small thumbnail that opens the existing
  `ImageLightbox` on click, non-images as a typed card using the same
  `FileType` (PDF, red) / `FileText` (other, blue) treatment as
  `attachment-preview.tsx`, each an `<a download>` link,
- shows `Cuộc trò chuyện này chưa có tệp nào.` when the list is empty.

Reuse `ImageLightbox` from `./image-lightbox` — do not write a second viewer.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13.

- [ ] **Step 4: Commit**

```bash
git add src/app/chat/actions.ts src/components/chat/chat-files-dialog.tsx
git commit -m "$(cat <<'EOF'
List a conversation's attachments in their own dialog

Reads them back from the database rather than from the client's message
state, since the menu that opens this lives in the header, outside the
chat client's tree.
EOF
)"
```

---

### Task 4: Chat header with the `⋮` menu

**Files:**
- Create: `src/components/chat/chat-header.tsx`
- Modify: `src/app/chat/layout.tsx`

**Interfaces:**
- Consumes: `ChatFilesDialog` (Task 3); `togglePinChatSession`,
  `renameChatSession`, `deleteChatSession` from `@/app/chat/actions`;
  `ChatSession` type from `./sidebar-chat-item`.

- [ ] **Step 1: Create the header**

Create `src/components/chat/chat-header.tsx`, a client component taking
`{ sessions }: { sessions: ChatSession[] }`. It:

- reads `chatId` from `useParams()`, finds its session in `sessions`, and
  **returns `null` when there is no match** — that is what keeps the `/chat`
  welcome screen untouched,
- renders a slim bar: the chat title on the left (truncated), a `⋮`
  (`MoreVertical` from `lucide-react`) button on the right,
- bottom border using `var(--nc-divider)`, background transparent, so it sits
  against the existing chat area without a new colour,
- opens a popover anchored to the button, styled from the `--nc-popup-*`
  variables, closing on selection, backdrop click and Escape — mirror the
  menu already in `sidebar-chat-item.tsx` rather than inventing a second
  look,
- menu items, in this order:

| Label | Action |
| --- | --- |
| `Ghim` / `Bỏ ghim` | `togglePinChatSession(chatId, !session.pinned)` then `router.refresh()` |
| `Đổi tên` | switch the title into an inline input; Enter or blur calls `renameChatSession(chatId, value)` then `router.refresh()`; Escape cancels |
| `Tệp trong cuộc trò chuyện này` | opens `ChatFilesDialog` |
| `Xoá` (red) | existing `confirm()` wording, then `deleteChatSession(chatId)` and `router.push("/chat")` |

Use `useTransition` for the server-action calls, matching how
`chat-sidebar.tsx` does it, and disable the menu items while pending.

- [ ] **Step 2: Render it in the layout**

In `src/app/chat/layout.tsx`, render `<ChatHeader sessions={sessions} />` as
the first child inside `<main>`, above `{children}`. `sessions` is already
fetched there for the sidebar — do not add a second query.

- [ ] **Step 3: Verify**

```bash
npx tsc --noEmit
npm run lint
```

Expected: tsc clean; lint still exactly 13. Note `chat/layout.tsx` carries
one of the baseline errors (`any`) — leave it.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/chat-header.tsx src/app/chat/layout.tsx
git commit -m "$(cat <<'EOF'
Add a chat header with pin, rename, delete and files

The conversation had no header at all, so its own actions were reachable
only by finding its row in the sidebar. Pin, rename and delete call the
same server actions that list already uses, so the two cannot drift.
EOF
)"
```

---

### Task 5: Manual verification pass

**Files:** none.

- [ ] **Step 1: Start the app**

```bash
npm run dev
```

- [ ] **Step 2: Thumbs up** — click it on a reply. Expected: the icon tints
  and a toast appears bottom-centre, auto-dismissing after about four
  seconds. Click again to un-toggle: no toast.

- [ ] **Step 3: Thumbs down** — click it. Expected: the reason dialog opens
  with four chips. Pick one: the dialog closes and the thank-you toast
  appears. Re-open and dismiss via the X, the backdrop, and Escape — all
  three close it, and the thumbs-down tint stays on.

- [ ] **Step 4: The dead control is gone** — confirm no `...` button remains
  beside the feedback buttons.

- [ ] **Step 5: Header visibility** — on `/chat` (the welcome screen) there
  is no header. Open any conversation: the header appears with that chat's
  title.

- [ ] **Step 6: Pin from the header** — pin, and confirm the sidebar list
  reorders. Unpin and confirm it returns.

- [ ] **Step 7: Rename from the header** — rename, press Enter, and confirm
  both the header and the sidebar row show the new title. Repeat with Escape
  and confirm it cancels.

- [ ] **Step 8: Files dialog** — open it on a chat with attachments.
  Expected: every attachment is listed; clicking an image opens the
  full-screen viewer; a document downloads. Open it on a chat with no
  attachments and confirm the empty-state line.

- [ ] **Step 9: Delete from the header** — delete a throwaway chat. Expected:
  the confirm prompt appears, then the app navigates to `/chat` and the chat
  is gone from the sidebar.

- [ ] **Step 10: Both themes** — repeat the toast, the reason dialog and the
  menu in light and dark, confirming text stays readable.

No commit for this task.
