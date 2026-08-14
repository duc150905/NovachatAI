# Attachments & Login Autofill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix Chrome offering a stale email on the login form, raise the
attachment limit from 5 to 10 files behind a new per-message total-bytes
cap, enlarge the pending-attachment strip, and let clicking an image
thumbnail open it full screen.

**Architecture:** Attribute-level edits to one auth page; a new shared
constant enforced on both client and server; a restyled preview strip; and
one new presentational component for the full-screen viewer. No schema
change, no server actions, no new dependencies.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS v4,
TypeScript, Supabase auth.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-14-attachments-and-login-autofill-design.md`.
- No new npm dependencies.
- This repo has no automated test framework. Verification per task is
  `npx tsc --noEmit` + `npm run lint`, with a known baseline of **13
  pre-existing problems** (11 errors, 2 warnings) in files this plan does
  not touch: `src/app/chat/page.tsx`, `src/app/chat/layout.tsx`,
  `src/components/chat/chat-input.tsx` (5 pre-existing `no-explicit-any`
  errors — do not attempt to fix these), `src/lib/supabase/middleware.ts`.
  The bar is zero NEW problems and a clean `tsc`.
- Comments and user-facing strings stay Vietnamese, matching each file's
  existing style.
- `MAX_FILE_BYTES` stays at 5MB. Only the file count and the new total
  change.
- Attachment rules live in `src/lib/attachments.ts` and are enforced on both
  client and server — that file's header comment states this explicitly.
  Any new rule follows the same both-sides pattern.

---

### Task 1: Login form autofill attributes

**Files:**
- Modify: `src/app/(auth)/login/page.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: nothing other tasks depend on. This task is fully independent of
  Tasks 2 and 3 and may be done in any order relative to them.

- [ ] **Step 1: Add `autoComplete="username"` to the step-1 email input**

Find (around line 288):

```tsx
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />
```

Replace with:

```tsx
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />
```

- [ ] **Step 2: Add the hidden username input and the password autocomplete mode**

Find the opening of the password form and its password input (around line
342):

```tsx
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mật khẩu"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />
```

Replace with:

```tsx
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                {/* Ô email ẩn, chỉ để trình duyệt nhìn thấy cặp email + mật khẩu
                    nằm trong CÙNG một form. Thiếu nó, trình quản lý mật khẩu của
                    Chrome không biết mật khẩu này thuộc tài khoản nào và sẽ gợi ý
                    lưu vào một email đã lưu từ trước. Email vẫn hiện dạng chữ ngay
                    phía trên nên ẩn ô này không làm mất thông tin gì. */}
                <input
                  type="email"
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="username"
                  value={email}
                  style={{ display: "none" }}
                />

                <input
                  type="password"
                  required
                  autoComplete={isRegistering ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mật khẩu"
                  className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                />
```

Note: `readOnly` (not `disabled`) is deliberate — a disabled input is
excluded from form submission and from the browser's credential detection.

- [ ] **Step 3: Add `autoComplete="new-password"` to the confirm-password input**

Find (around line 372):

```tsx
                      <input
                        type="password"
                        required={isRegistering}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Xác nhận mật khẩu"
                        className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                      />
```

Replace with:

```tsx
                      <input
                        type="password"
                        required={isRegistering}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Xác nhận mật khẩu"
                        className="w-full bg-slate-900/50 border border-white/10 focus:border-purple-500/50 rounded-full px-5 py-4 text-sm focus:outline-none transition duration-200 text-white placeholder-slate-500"
                      />
```

- [ ] **Step 4: Verify**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: `tsc` clean; lint shows the same 13 baseline problems and nothing
new in `login/page.tsx`.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(auth)/login/page.tsx"
git commit -m "$(cat <<'EOF'
Let Chrome save the email actually used to sign in

The two-step login form kept the email in React state only, so the password
step submitted a form with no username field and Chrome fell back to a
previously saved address. Adds the standard autocomplete attributes and a
hidden readonly email input inside the password form.
EOF
)"
```

---

### Task 2: Raise the file limit to 10 behind a total-bytes cap

**Files:**
- Modify: `src/lib/attachments.ts`
- Modify: `src/components/chat/chat-input.tsx:103-129`
- Modify: `src/app/api/chat/route.ts:142-149`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `MAX_TOTAL_BYTES` (number, bytes) exported from
  `src/lib/attachments.ts`, and `totalAttachmentBytes(messages: UIMessage[]): number`
  exported from the same file. Task 3 does not use either.

- [ ] **Step 1: Raise `MAX_FILES` and add the total cap**

In `src/lib/attachments.ts`, find:

```ts
/** Số tệp tối đa cho mỗi tin nhắn. */
export const MAX_FILES = 5;
```

Replace with:

```ts
/** Số tệp tối đa cho mỗi tin nhắn. */
export const MAX_FILES = 10;

/**
 * Trần tổng dung lượng của TẤT CẢ tệp trong một tin nhắn.
 *
 * Cần trần riêng bên cạnh `MAX_FILE_BYTES` vì hai giới hạn chặn hai thứ khác
 * nhau: một tệp 5MB thì không sao, nhưng 10 tệp 5MB nhân lên thành 50MB — mà
 * mỗi lượt chat sau đó lại ghi lại toàn bộ số đó (xem ghi chú cuối tệp).
 */
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
```

- [ ] **Step 2: Add the server-side total helper**

Still in `src/lib/attachments.ts`, add after `isSafeAttachmentUrl`:

```ts
/**
 * Ước lượng tổng dung lượng tệp đính kèm trong một data URL đã qua kiểm tra.
 * Dùng chung công thức base64 với `isSafeAttachmentUrl` để hai bên không lệch.
 */
export function attachmentUrlBytes(url: string): number {
  const base64 = url.slice(url.indexOf(",") + 1);
  return (base64.length * 3) / 4;
}
```

- [ ] **Step 3: Update the closing note in `attachments.ts`**

Find the closing block comment (currently the last paragraph, beginning
"Hệ quả cần biết:"):

```
 * Hệ quả cần biết: mỗi lượt chat, route.ts xoá rồi ghi lại TOÀN BỘ tin nhắn của
 * cuộc trò chuyện — nghĩa là mọi tệp đính kèm cũng bị ghi lại theo. Một cuộc trò
 * chuyện có vài tệp lớn sẽ khiến mỗi tin nhắn mới phải ghi lại hàng chục MB.
 * Giới hạn ở trên được đặt thấp có chủ ý vì lý do đó. Nếu sau này dùng nhiều,
 * hướng xử lý đúng là chuyển sang Supabase Storage và chỉ lưu đường dẫn.
```

Replace with:

```
 * Hệ quả cần biết: mỗi lượt chat, route.ts xoá rồi ghi lại TOÀN BỘ tin nhắn của
 * cuộc trò chuyện — nghĩa là mọi tệp đính kèm cũng bị ghi lại theo. Một cuộc trò
 * chuyện có vài tệp lớn sẽ khiến mỗi tin nhắn mới phải ghi lại hàng chục MB.
 * `MAX_TOTAL_BYTES` tồn tại để chặn đúng chuyện đó: số tệp được nới lên 10 cho
 * dễ dùng, nhưng tổng dung lượng vẫn bị giữ ở mức cũ. Nếu sau này dùng nhiều,
 * hướng xử lý đúng là chuyển sang Supabase Storage và chỉ lưu đường dẫn.
```

- [ ] **Step 4: Enforce the cap on the client**

In `src/components/chat/chat-input.tsx`, extend the import (line 12-17):

```ts
import {
  FILE_ACCEPT_ATTR,
  MAX_FILES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  isAcceptedFileType,
} from "@/lib/attachments";
```

Then find, inside `addFiles`:

```ts
    const slotsLeft = MAX_FILES - pendingFiles.length;
    if (accepted.length > slotsLeft) {
      rejected.push(`Chỉ đính kèm được tối đa ${MAX_FILES} tệp mỗi tin nhắn.`);
      accepted.length = Math.max(0, slotsLeft);
    }
```

Replace with:

```ts
    const slotsLeft = MAX_FILES - pendingFiles.length;
    if (accepted.length > slotsLeft) {
      rejected.push(`Chỉ đính kèm được tối đa ${MAX_FILES} tệp mỗi tin nhắn.`);
      accepted.length = Math.max(0, slotsLeft);
    }

    // Cắt theo tổng dung lượng: nhận lần lượt cho tới khi chạm trần, thay vì bỏ
    // cả lô — người dùng chọn 10 ảnh mà quá trần thì vẫn giữ được những ảnh đầu.
    let runningBytes = pendingFiles.reduce((sum, f) => sum + f.size, 0);
    const withinTotal: File[] = [];
    let droppedForTotal = false;
    for (const file of accepted) {
      if (runningBytes + file.size > MAX_TOTAL_BYTES) {
        droppedForTotal = true;
        continue;
      }
      runningBytes += file.size;
      withinTotal.push(file);
    }
    if (droppedForTotal) {
      rejected.push(
        `Tổng dung lượng tệp mỗi tin nhắn không vượt quá ${MAX_TOTAL_BYTES / 1024 / 1024}MB.`
      );
    }
    accepted.length = 0;
    accepted.push(...withinTotal);
```

- [ ] **Step 5: Enforce the cap on the server**

In `src/app/api/chat/route.ts`, extend the existing import from
`@/lib/attachments` to also bring in `MAX_TOTAL_BYTES` and
`attachmentUrlBytes` (keep whatever it already imports).

Then find:

```ts
    // Làm sạch File & chuyển Đổi Format Tin Nhắn Cho AI
    const sanitizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.filter((part) => !isFileUIPart(part) || isSafeAttachmentUrl(part.url)),
    }));
```

Replace with:

```ts
    // Làm sạch File & chuyển Đổi Format Tin Nhắn Cho AI
    const sanitizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.filter((part) => !isFileUIPart(part) || isSafeAttachmentUrl(part.url)),
    }));

    // Client đã chặn theo tổng dung lượng, nhưng request có thể bị giả mạo — kiểm
    // lại ở đây, nếu không một request tự chế có thể nhét hàng chục MB vào mỗi
    // tin nhắn rồi bị ghi lại ở mọi lượt chat sau đó.
    const oversized = sanitizedMessages.some(
      (message) =>
        message.parts
          .filter(isFileUIPart)
          .reduce((sum, part) => sum + attachmentUrlBytes(part.url), 0) > MAX_TOTAL_BYTES
    );
    if (oversized) {
      return new Response("Attachments exceed the per-message size limit", { status: 413 });
    }
```

- [ ] **Step 6: Verify**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: `tsc` clean; lint shows the same 13 baseline problems and nothing
new. `chat-input.tsx` keeps its 5 pre-existing `no-explicit-any` errors —
that is the baseline, not a regression.

- [ ] **Step 7: Commit**

```bash
git add src/lib/attachments.ts src/components/chat/chat-input.tsx src/app/api/chat/route.ts
git commit -m "$(cat <<'EOF'
Allow 10 attachments per message behind a total size cap

Raises MAX_FILES from 5 to 10 and adds MAX_TOTAL_BYTES (20MB) so the higher
count cannot multiply into a much larger per-message payload — every turn
rewrites all of a conversation's attachments, so the total is what matters.
Enforced on the client when picking files and re-checked on the server.
EOF
)"
```

---

### Task 3: Larger preview strip and full-screen image viewer

**Files:**
- Create: `src/components/chat/image-lightbox.tsx`
- Modify: `src/components/chat/attachment-preview.tsx`

**Interfaces:**
- Consumes: `isImageType` from `@/lib/attachments` (already imported by
  `attachment-preview.tsx`).
- Produces: `ImageLightbox`, default export of
  `src/components/chat/image-lightbox.tsx`, with props
  `{ url: string; filename: string; onClose: () => void }`.

- [ ] **Step 1: Create the lightbox component**

Create `src/components/chat/image-lightbox.tsx`:

```tsx
"use client";

import { useEffect } from "react";
import { ArrowLeft, ImageIcon } from "lucide-react";

/**
 * Xem ảnh toàn màn hình. Tách riêng khỏi attachment-preview vì phần khung chat
 * sau này cũng cần xem ảnh đã gửi bằng đúng giao diện này.
 */

interface ImageLightboxProps {
  url: string;
  filename: string;
  onClose: () => void;
}

export default function ImageLightbox({ url, filename, onClose }: ImageLightboxProps) {
  // Esc để đóng. Gắn ở window vì lớp phủ không giữ focus — người dùng vừa bấm
  // vào ảnh thu nhỏ nên focus vẫn đang ở nút đó.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col animate-fade-in"
      style={{ backgroundColor: "rgba(0,0,0,.92)" }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={filename}
    >
      <div className="flex items-center gap-3 px-4 py-3 flex-shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng"
          title="Đóng"
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/90 hover:bg-white/10 transition cursor-pointer flex-shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <ImageIcon className="h-4 w-4 text-white/60 flex-shrink-0" />
        <p className="text-[13px] text-white/90 truncate min-w-0">{filename}</p>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        {/* Chặn nổi bọt: bấm vào chính tấm ảnh thì không đóng, chỉ bấm ra nền mới đóng. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={filename}
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full object-contain rounded-lg"
        />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Enlarge the strip and wire up the lightbox**

In `src/components/chat/attachment-preview.tsx`:

Change the imports at the top from:

```tsx
import { useEffect, useMemo } from "react";
import { FileText, FileType, X } from "lucide-react";
import { isImageType } from "@/lib/attachments";
```

to:

```tsx
import { useEffect, useMemo, useState } from "react";
import { FileText, FileType, X } from "lucide-react";
import { isImageType } from "@/lib/attachments";
import ImageLightbox from "./image-lightbox";
```

Add state inside the component, directly after the `previews` `useMemo`:

```tsx
  // Chỉ số của ảnh đang xem toàn màn hình, null là không mở.
  const [openIndex, setOpenIndex] = useState<number | null>(null);
```

Replace the outer wrapper (currently
`<div className="max-w-3xl mx-auto px-2 pb-2 flex flex-wrap gap-2">`) with a
single non-wrapping scrollable strip:

```tsx
    <div className="max-w-3xl mx-auto px-2 pb-2 flex flex-nowrap gap-2 overflow-x-auto">
```

Replace the image branch (currently the `<img>` with
`className="h-16 w-16 object-cover block"`) with a clickable, larger
thumbnail:

```tsx
              <button
                type="button"
                onClick={() => setOpenIndex(i)}
                title="Xem ảnh"
                aria-label={`Xem ${file.name}`}
                className="block cursor-pointer"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={preview}
                  alt={file.name}
                  className="h-24 w-24 object-cover block"
                />
              </button>
```

Replace the document branch's sizing (currently
`className="h-16 w-[150px] px-2.5 flex items-center gap-2"`) with:

```tsx
              <div className="h-24 w-[170px] px-2.5 flex items-center gap-2">
```

Make the remove button always visible — replace its className (currently
ending `opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer`)
with:

```tsx
              className="absolute top-1 right-1 h-5 w-5 rounded-full flex items-center justify-center transition-opacity cursor-pointer"
```

Add `flex-shrink-0` to each card's wrapper so the strip scrolls instead of
squashing the cards — change:

```tsx
            className="relative group rounded-xl overflow-hidden border"
```

to:

```tsx
            className="relative group rounded-xl overflow-hidden border flex-shrink-0"
```

Finally, render the lightbox. Immediately before the closing `</div>` of the
strip wrapper, add:

```tsx
      {openIndex !== null && previews[openIndex] && (
        <ImageLightbox
          url={previews[openIndex]}
          filename={files[openIndex].name}
          onClose={() => setOpenIndex(null)}
        />
      )}
```

- [ ] **Step 3: Verify**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: `tsc` clean; lint shows the same 13 baseline problems and nothing
new in either file.

- [ ] **Step 4: Commit**

```bash
git add src/components/chat/image-lightbox.tsx src/components/chat/attachment-preview.tsx
git commit -m "$(cat <<'EOF'
Enlarge attachment previews and open images full screen

Thumbnails go from 64px to 96px in a single scrollable strip rather than a
wrapping grid, which held up badly at the new ten-file limit, and the remove
button no longer hides until hover. Clicking an image opens a full-screen
viewer, extracted as its own component so the chat transcript can reuse it
for already-sent images.
EOF
)"
```

---

### Task 4: Manual verification pass

**Files:** none (verification only).

**Interfaces:** none.

- [ ] **Step 1: Start the app**

```bash
npm run dev
```

- [ ] **Step 2: Verify the file count limit**

Attach ten small images to one message. Expected: all ten are accepted, and
an eleventh is rejected with a message naming the ten-file limit.

- [ ] **Step 3: Verify the total-bytes cap**

Attach several files whose sizes sum past 20MB. Expected: files are accepted
up to the cap and the rest are rejected with one batched message naming the
20MB total — not a silent drop, and not a rejection of the whole batch.

- [ ] **Step 4: Verify the preview strip**

With ten files attached, confirm the strip stays a single row and scrolls
horizontally rather than wrapping into stacked rows, that thumbnails are
noticeably larger than before, and that each card's remove button is visible
without hovering.

- [ ] **Step 5: Verify the lightbox**

Click an image thumbnail. Expected: a full-screen dark overlay opens showing
the file name in the top bar and the image scaled to fit. Confirm it closes
via the back button, via `Escape`, and by clicking the dark backdrop — and
that clicking the image itself does NOT close it.

- [ ] **Step 6: Verify document attachments still behave**

Attach a PDF and a `.txt`. Expected: they still render as icon + name + size
cards, at the new larger height, and are NOT clickable (no lightbox).

- [ ] **Step 7: Verify the login autofill fix**

Sign out. Sign in with an email different from the one Chrome has saved.
Expected: Chrome's "Update password?" / "Save password?" prompt offers the
address just typed, not the previously saved one. Also confirm the hidden
email input is not focusable by keyboard (tab through the password step) and
does not appear on screen.

- [ ] **Step 8: Verify the registration path**

Switch to "Đăng ký", and confirm the browser offers to generate/save a new
password rather than autofilling the existing one — this is what the
`new-password` value drives.

No commit for this task. If any step fails, fix the relevant task's code and
re-run that task's verify step.
