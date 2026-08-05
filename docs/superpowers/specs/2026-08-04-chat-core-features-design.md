# Chat Core Features — Design Spec

Date: 2026-08-04
Status: Approved

## Context

NovaChat AI is a Next.js 16 + Supabase + Drizzle + Vercel AI SDK v6 chat app.
A codebase survey identified several incomplete areas. This spec covers the
highest-impact group: core chat features. Other groups (auth/security,
testing/CI, DB hardening, UI polish, docs) are separate future sub-projects.

Base commit: `c947350` on `main`.

## Scope

Four independent features, implemented together on one branch:

1. Regenerate / edit user message / working retry button
2. AI model selection
3. Real image upload (multimodal)
4. Rename / pin chat sessions

Plus opportunistic cleanup of dead code touched along the way.

## 1. Regenerate / Edit / Retry

**Problem today:** the "Thử lại" (retry) button on assistant messages
(`chat-message.tsx:177-182`) has no `onClick`. There is no way to edit a
sent user message. The global error banner in `chat-client.tsx:114-118` has
no retry action.

**Design:**
- Wire the assistant message retry button to `regenerate({ messageId })`
  (from `@ai-sdk/react`'s `useChat`, confirmed available in the installed
  `ai` v6 package — `AbstractChat.regenerate`).
- Add a retry button to the global error banner calling `regenerate()`
  (no id → regenerates the last assistant message).
- Add an "Edit" affordance on user messages. Clicking it turns the bubble
  into an inline textarea; submitting calls
  `sendMessage({ text, messageId }, { body: { editFromMessageId: messageId } })`.
  Per the AI SDK v6 API, passing an existing `messageId` to `sendMessage`
  replaces that message client-side and truncates everything after it,
  then re-triggers the API call.
- Only the **last** assistant message shows a retry/regenerate button
  (matches common product behavior and avoids ambiguous DB cleanup rules
  for regenerating older messages mid-conversation).

**Critical DB persistence fix:** `api/chat/route.ts`'s `onFinish` currently
always **inserts** a new user+assistant row pair, regardless of whether
this is a fresh message, an edit, or a regenerate. Without a fix, editing
or regenerating leaves the old rows in the DB, so reloading the page shows
duplicated/stale messages alongside the new ones.

Fix — full reconciliation instead of ID-matching: the client already sends
its *entire* current message history in every request body (`messages` in
`api/chat/route.ts:30`), and that array already reflects any truncation
from an edit or regenerate (the AI SDK drops the replaced/regenerated
message and everything after it client-side before re-sending). So instead
of trying to match ids or timestamps against old DB rows, `onFinish`:
1. Deletes **all** existing message rows for `chatId`.
2. Re-inserts every message in the incoming `messages` array (mapped to
   `role`/`content`, plus any `attachments` — see Feature 3), followed by
   the newly streamed assistant reply.

Rows are inserted with explicit, monotonically increasing `createdAt`
timestamps (base time + index in milliseconds) rather than relying on the
DB's `defaultNow()`, since a single bulk `INSERT` would otherwise give
every row the same timestamp and break ordering on reload. This approach
needs no new request fields, no id-matching assumptions, and handles
fresh sends, edits, and regenerates with the same code path — the delete
step is a no-op cost-wise for typical chat lengths.

## 2. Model Selection

**Problem today:** `GEMINI_MODEL` defaults to `"gemini-3.1-flash-lite"`
(`api/chat/route.ts:17`), which is not a real Gemini model id — inconsistent
with the landing page copy ("Gemini 2.5 Flash"). `GEMINI_MODEL` is also
missing from `.env.example` (documented gap in `AGENTS.md`).

**Design (superseded 2026-08-05):** the original design below was built
(model-picker dropdown, client-selectable `gemini-2.5-flash`/`gemini-2.5-pro`
whitelist), reviewed, and merged onto the branch. The product owner then
decided against giving users a model choice at all. Final decision: no
picker UI, one hardcoded model server-side, `gemini-3.5-flash-lite`
(confirmed a real, GA Gemini model id via web search — not a repeat of the
original invalid-id bug). `GEMINI_MODEL` remains an optional env override of
that single default; there is no client-supplied `model` field and no
whitelist. The picker component, its `localStorage` hook, and the whitelist
validation described below were all removed.

<details>
<summary>Original design (built, then reverted per product decision)</summary>

- Fix the default to `"gemini-2.5-flash"`.
- Add `"gemini-2.5-pro"` as a second, explicit option ("higher quality").
- Add `GEMINI_MODEL` to `.env.example` with a comment.
- Add a small model-picker dropdown near the chat input. Selection persists
  to `localStorage` (matches the existing theme-preference pattern — no DB
  change needed).
- The selected model id is sent in the request body. The server validates
  it against a whitelist (`["gemini-2.5-flash", "gemini-2.5-pro"]`) and
  falls back to the default if invalid — the client never controls
  arbitrary model strings sent to the Gemini API.

</details>

## 3. Real Image Upload (multimodal)

**Problem today:** the paperclip/file picker in `chat-input.tsx:82-85` just
shows `alert("Đã đính kèm: ...")`; "Thêm từ Drive" shows a "coming soon"
alert. No file ever reaches the model or gets stored.

**Design decision:** no new Supabase Storage bucket. Standing up storage
means creating and configuring a bucket + RLS policies on the user's real
Supabase project — infrastructure the user should set up deliberately, not
as a side effect of a chat feature. Instead:
- Images are converted client-side to data URLs using the AI SDK's
  built-in `convertFileListToFileUIParts` helper, then sent via
  `sendMessage({ text, files })`. `ai`'s `convertToModelMessages` already
  knows how to turn `FileUIPart`s into the format `@ai-sdk/google` expects
  for inline image input.
- Restricted to images only (`image/jpeg`, `image/png`, `image/webp`),
  capped at 4MB per file, one file per message (matches the current
  single-file picker UI). Reject with an inline error otherwise — no
  silent failure.
- Persistence: add an `attachments` `jsonb` column to `messages`
  (nullable, default null) storing `[{ mediaType, filename, url }]` for
  that message. The reconciliation insert from Feature 1 extracts `file`
  parts from each `UIMessage` and writes them into this column alongside
  `content`. `chat-message.tsx` renders any image attachments above the
  message text.
- "Thêm từ Drive" is disabled (visibly, with a tooltip) instead of showing
  a fake alert — Drive import needs a separate OAuth integration, out of
  scope here.

## 4. Rename / Pin Chat Sessions

**Problem today:** `chat-sidebar.tsx` supports delete only; no rename, no
pinning.

**Design:**
- Add a `pinned` `boolean not null default false` column to `chats`.
- Add two server actions in `chat/actions.ts`, following the existing
  `getRequiredUser()` guard pattern: `renameChatSession(chatId, title)` and
  `togglePinChatSession(chatId)`. Both verify `eq(chats.userId, user.id)`
  before writing, matching every other action in that file.
- Sidebar: the existing three-dot/context menu per chat item gains
  "Đổi tên" (inline rename, same interaction shape as the chat-edit
  textarea from feature 1) and "Ghim"/"Bỏ ghim".
- `getChatSessions()` orders pinned chats first (`orderBy(desc(chats.pinned), desc(chats.createdAt))`),
  and the sidebar renders a "Đã ghim" section above the regular list when
  at least one chat is pinned.

## DB Migration

One Drizzle migration adds both new columns:
- `messages.attachments` (`jsonb`, nullable)
- `chats.pinned` (`boolean not null default false`)

Generated via `npx drizzle-kit generate`. The user runs
`npx drizzle-kit migrate` (or applies the generated SQL) against their real
Supabase Postgres themselves — this is not automated as part of this work,
per the project's database rules (AGENTS.md) and to avoid touching a live
external database without the user driving it directly.

## Cleanup (opportunistic, touched files only)

- Remove the stale `/signup` redirect branch in
  `src/lib/supabase/middleware.ts` (route no longer exists).
- Remove or repurpose the unused, duplicate `saveChatMessage()` in
  `chat/actions.ts` — the API route's own insert logic remains the single
  write path per AGENTS.md's "don't duplicate DB-write logic" rule.

## Out of scope (future sub-projects)

- Forgot-password flow, rate limiting, auth error UX
- Automated tests / CI
- `error.tsx`/`loading.tsx`/`not-found.tsx`, mobile-responsive sidebar
- Chat sharing, message token/cost metadata, soft-delete
- Google Drive import, non-image file types (PDF, docs) in uploads

## Testing Plan

No test framework exists yet in this repo (separate sub-project). Verification
for this change is manual:
- `npm run lint` and `npx tsc --noEmit` pass.
- Manual run-through in the browser: send a message, edit it, regenerate a
  response, switch models, upload an image, rename and pin a chat — confirm
  each persists correctly across a page reload.
