# Attachments & Login Autofill — Design Spec

Date: 2026-08-14
Status: Approved

## Context

Two independent items from the user's feedback list in `Hoàn chỉnh dự án .docx`:

- **Group D — attachments:** raise the per-message file limit from 5 to 10,
  and redesign the pending-attachment preview so thumbnails are larger and
  clicking one opens a full-screen viewer.
- **Group F — login autofill:** Chrome's "Update password?" prompt keeps
  offering a stale email instead of the one just used to sign in.

They ship together because both are small and touch no shared code. The
rest of the feedback list (streaming/markdown rendering, like/dislike
actions, image generation, the top-right chat menu) stays out of scope.

Base branch: `main` at `f649657`.

## Group F — Chrome saves the wrong email

### Root cause

`src/app/(auth)/login/page.tsx` is a two-step form. Step 1 collects the
email in its own `<form>` (line 287); step 2 collects the password in a
**separate** `<form>` (line 342) that contains no email field at all — the
email lives only in React state and is rendered as plain text (line 338).

Chrome's password manager pairs a password with a username field found in
the same form. Finding none, it falls back to a previously saved credential,
which is why the user sees an old address prefilled. No `autoComplete`
attributes exist anywhere in the file, which compounds the guessing.

### Fix

Follow the pattern Chromium documents for multi-step login forms:

1. Email input (step 1, line 288): add `autoComplete="username"`.
2. Password form (step 2): insert a hidden, `readOnly` email input carrying
   the current `email` state value, with `autoComplete="username"`. This is
   the load-bearing change — it puts the username/password pair in one form.
   It gets `tabIndex={-1}` and `aria-hidden="true"` so it stays out of the
   tab order and off screen readers; the email is already displayed as
   visible text directly above (line 338), so nothing is lost for assistive
   tech.
3. Password input (line 343): `autoComplete="current-password"` when signing
   in, `"new-password"` when registering (the same input serves both modes,
   switched by `isRegistering`).
4. Confirm-password input (line 372): `autoComplete="new-password"`.

No logic, no server actions, and no auth flow change — attributes and one
hidden input only.

## Group D — attachments

### D1. Limit: 5 → 10 files, plus a per-message total-bytes cap

`MAX_FILES` in `src/lib/attachments.ts:26` goes from 5 to 10.

That file's closing note (lines 57-67) explains why the limit was
deliberately low: attachments are embedded as data URLs directly in message
rows, and `onFinish` in `src/app/api/chat/route.ts` deletes and reinserts
**every message in the conversation** on each turn — so all attachments are
rewritten on every subsequent turn. At 5 files × 5MB the worst case is 25MB
per message; doubling the count doubles it to 50MB, rewritten on every
later turn.

So the limit rises to 10 **and** a new cap bounds the total:

```
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
```

Ten ordinary photos stay comfortably under it; ten maximum-size files do
not. Per-file `MAX_FILE_BYTES` stays at 5MB.

Enforced in two places, mirroring how the existing limits are already
enforced on both sides:

- **Client** — `addFiles` in `src/components/chat/chat-input.tsx:103-129`
  already collects rejection reasons into one batched `alert`. Add a check
  that sums the sizes of `pendingFiles` plus the newly accepted files and
  rejects the overflow with a message naming the cap, in the same style as
  the existing `MAX_FILES` rejection at line 123.
- **Server** — `src/app/api/chat/route.ts` currently validates attachments
  per-part via `isSafeAttachmentUrl` (which enforces `MAX_FILE_BYTES` per
  file). Add a per-message total check so a forged request cannot exceed the
  cap. The existing `sanitizedMessages` map (line 144) is where parts are
  already filtered, so the total check belongs alongside it.

The note at the bottom of `attachments.ts` gets updated to describe the new
cap rather than the old reasoning, keeping the Supabase Storage migration
pointer.

### D2. Preview strip

`src/components/chat/attachment-preview.tsx` currently renders 64×64 image
thumbnails and 150px-wide document cards in a `flex-wrap` row, with a
delete button that only appears on hover.

Changes:

- Thumbnails get noticeably larger, and the row becomes a single
  horizontally scrollable strip (`overflow-x-auto`, `flex-nowrap`) instead
  of wrapping — with ten files, wrapping stacks rows and pushes the composer
  around.
- The remove button is always visible rather than hover-only, so it reads as
  an affordance at a glance.
- Document cards keep their icon + name + size layout, resized to match the
  new thumbnail height.

### D3. Click an image to open it full screen

New component `src/components/chat/image-lightbox.tsx`: a fixed, full-screen
overlay with a dark backdrop, a top bar showing a back/close button and the
file name, and the image centred and scaled to fit.

It is a separate component rather than inline markup because the chat
transcript will want the same viewer for already-sent images later; it takes
the image URL and file name as props and owns no state beyond what it
renders.

Dismissal: the close button, the `Escape` key, or clicking the backdrop.
Clicking the image itself does not close it.

`attachment-preview.tsx` holds which attachment is open (index or null) and
renders the lightbox when set. Only image attachments are clickable;
documents keep their current non-interactive card.

## Testing plan

This repo has no test framework and both groups are presentational or
attribute-level, so verification is:

- `npx tsc --noEmit` and `npm run lint` clean against the known 13-problem
  baseline (all in files neither group touches).
- Manual, in both themes: attach ten small files and confirm all are
  accepted and the strip scrolls; attach files exceeding 20MB total and
  confirm the batched rejection message names the cap; click an image
  thumbnail and confirm the lightbox opens, shows the file name, and closes
  via button, Escape, and backdrop click.
- Manual, for Group F: sign in with an email different from the one Chrome
  has saved, and confirm the "Update password?" prompt offers the address
  just typed.
