# Message Feedback & Chat Menu — Design Spec

Date: 2026-08-14
Status: Approved

## Context

Group B of the user's feedback list in `Hoàn chỉnh dự án .docx`, with Gemini
screenshots as the reference. Two related pieces of chrome around an
assistant reply and a conversation:

- the thumbs up/down buttons currently do nothing beyond tinting themselves,
- there is a dead `...` button beside them,
- and the user wants a `⋮` menu at the top right of the chat, like Gemini's.

Base branch: `main` at `c25f65e`.

## Decisions taken during brainstorming

1. **Menu contents: Ghim, Đổi tên, Xoá, Tệp trong cuộc trò chuyện.** The
   reference menu also offers share, PDF download and export-to-Docs. Each
   of those is a project in its own right — a public share link needs a
   schema change, a public route and its own access control; PDF needs a
   rendering library chosen and markdown, tables and code blocks made to
   print; Docs needs a separate OAuth integration. They are deferred rather
   than stubbed, because this repo has already removed one button that did
   nothing when clicked (the "Thêm từ Drive" control, commit `468b35b`) and
   the sidebar spec records that as a rule.
2. **Feedback is not persisted.** Storing it needs a migration, and the
   approved production-readiness spec (`2026-08-06`) rewrites the message
   persistence layer and changes `messages.id` from `uuid` to `text`. Adding
   a feedback column now writes directly into the code that work will
   replace. The visible behaviour the user asked for — a toast on thumbs up,
   a reason dialog on thumbs down — is fully deliverable without storage.
3. The user was told the recommendation was to do the production-readiness
   work first and chose to proceed with this group instead. Recorded so the
   ordering is a deliberate decision rather than an oversight.

## 1. Toast

No toast mechanism exists anywhere in the app. A minimal one is added rather
than a dependency: `src/components/ui/toast.tsx` exposing a `ToastProvider`
and a `useToast()` hook returning `showToast(message: string)`.

A single toast at a time, bottom-centre, auto-dismissing after ~4 seconds,
with the existing `--nc-popup-*` variables so it is correct in both themes
without new colours. It is rendered through a portal to `document.body` for
the same reason the image lightbox is: the chat column establishes stacking
contexts that would otherwise trap it.

The provider wraps the chat area in `src/app/chat/layout.tsx`.

## 2. Thumbs up

`src/components/chat/chat-message.tsx` keeps its existing local `liked`
state for the button tint. On a thumbs up that turns the state *on*, it also
calls `showToast("Cảm ơn bạn! Phản hồi của bạn giúp NovaChat tốt hơn.")`.
Un-toggling shows nothing.

## 3. Thumbs down

A thumbs down that turns the state *on* opens a modal asking why, following
the reference screenshot: a title "Đã xảy ra lỗi gì?", a line of explanation,
and reason chips.

Reasons: **Phản cảm / Không an toàn**, **Không đúng sự thật**, **Không tuân
theo chỉ dẫn**, **Khác**. The reference also lists a personalisation-related
reason, which is dropped — NovaChat has no personalisation feature, so it
would be a reason nobody could truthfully pick.

Choosing any reason closes the dialog and shows the same thank-you toast.
Dismissing the dialog (backdrop, Escape, or the close button) leaves the
thumbs-down tint on but records nothing — consistent with the tint being
purely local state.

Lives in `src/components/chat/feedback-dialog.tsx`, taking `onSelect` and
`onClose`, so `chat-message.tsx` does not grow another modal inline.

## 4. Removing the dead control

The `MoreHorizontal` button at `chat-message.tsx:429-434` has no `onClick`.
It is deleted outright.

## 5. The `⋮` conversation menu

> **Revised after the first build.** This section originally specified a
> full-width header bar carrying the chat title, with rename editing that
> title inline. On seeing it, the user compared against Gemini — which has
> no header bar, only a floating control — and asked for the bar to go. What
> shipped, and what this section now describes, is the floating menu.

`src/components/chat/chat-menu.tsx`, a client component rendered inside
`<main>`. No bar, no title, no border: just a circular `⋮` button positioned
absolutely at the top right of the conversation area.

It renders nothing at all when there is no active chat (the `/chat` landing
screen), so the welcome layout is untouched.

Because there is no longer a title to edit in place, rename opens
`src/components/chat/rename-chat-dialog.tsx` — a small dialog built to match
the feedback and files dialogs, rejecting empty titles exactly as the
sidebar does.

**Clearance.** The floating button would otherwise overlap the top-right
corner of the first message and take its clicks. The message list therefore
carries a top *margin* — not padding, which sits inside the scrollport and
so would only move the first message clear while later ones scrolled up
underneath. The margin lives on the message list rather than on `<main>`
precisely because `<main>` wraps the centred welcome screen too, and padding
there shifted that content off-centre by half the padding on every
message-free chat.

The menu reuses the existing popover pattern and `--nc-popup-*` variables
from `sidebar-chat-item.tsx`, and closes on selection, backdrop click or
Escape.

| Item | Behaviour |
| --- | --- |
| Ghim / Bỏ ghim | `togglePinChatSession` — the existing action |
| Đổi tên | Inline rename in the header title, then `renameChatSession` |
| Tệp trong cuộc trò chuyện này | Opens a dialog listing this chat's attachments |
| Xoá | Existing `confirm()` then `deleteChatSession`, then navigate to `/chat` |

Pin, rename and delete are the same server actions the sidebar already
calls, so behaviour cannot drift between the two entry points.

The header needs the current chat's title and pinned state. `chat/layout.tsx`
already fetches `getChatSessions()` for the sidebar, so the list is passed to
the header too and it selects its own row by `chatId` from the route params —
no second query.

## 6. Files in this conversation

A new server action `getChatAttachments(chatId)` in `src/app/chat/actions.ts`,
guarded by the same ownership check every other action in that file uses
(`eq(chats.userId, user.id)`). It returns the `attachments` arrays of that
chat's messages, flattened, oldest first.

The dialog lists each file with the icon treatment already used by
`attachment-preview.tsx` — image thumbnail or a typed document card — and
each entry is a download link. Images open in the existing `ImageLightbox`
rather than a second viewer. Empty state: "Cuộc trò chuyện này chưa có tệp
nào."

## Testing plan

No test framework in this repo, so verification is:

- `npx tsc --noEmit` and `npm run lint` clean against the known 13-problem
  baseline.
- Manual, in both themes: thumbs up shows the toast and tints; thumbs down
  opens the dialog, each reason closes it and shows the toast, and all three
  dismissal routes work; the old `...` button is gone; the header appears
  only inside a chat; pin, rename and delete from the header behave exactly
  as from the sidebar and the sidebar list updates; the files dialog lists
  the chat's attachments, images open full screen, documents download, and
  an attachment-free chat shows the empty state.
