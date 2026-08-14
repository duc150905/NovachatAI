# Sidebar UX Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the sidebar's width at 272px (removing drag-resize), show the
already-themed scrollbar on the recent-chats list instead of hiding it, and
add a themed hover tooltip that shows a chat's full title when it's
truncated.

**Architecture:** Pure presentational edits to two existing client
components, `chat-sidebar.tsx` and `sidebar-chat-item.tsx`. No new files, no
server actions, no schema changes, no new dependencies. Colors reuse
existing CSS variables (`--nc-popup-bg`, `--nc-popup-border`,
`--nc-popup-text`, `--nc-scrollbar`) already defined in `globals.css` for
both light and dark mode.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind CSS v4, TypeScript.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-14-sidebar-ux-polish-design.md`.
- No new npm dependencies — this is CSS/inline-style/JSX only.
- This repo has no automated test framework. Verification per task is
  `npx tsc --noEmit` + `npm run lint`, plus one consolidated manual
  browser check at the end covering all three changes in both themes (per
  the spec's Testing Plan section).
- Do not touch the collapse-to-icon behavior (`isCollapsed`,
  `COLLAPSED_WIDTH`, `toggleCollapse`) or the existing per-title
  truncation fade in `sidebar-chat-item.tsx:115-123` — both are explicitly
  out of scope in the spec.
- Vietnamese comments/strings already in these files should stay
  Vietnamese, matching existing style — don't switch to English.

---

### Task 1: Remove sidebar drag-resize, fix width at 272px

**Files:**
- Modify: `src/components/chat/chat-sidebar.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: a `SIDEBAR_WIDTH = 272` constant, replacing `DEFAULT_WIDTH`.
  Task 3 (tooltip work in `sidebar-chat-item.tsx`) does not depend on this
  constant — these two tasks can be done in either order.

- [ ] **Step 1: Remove the width-range constants, keep one fixed value**

In `src/components/chat/chat-sidebar.tsx`, find:

```ts
const COLLAPSED_WIDTH = 68;
const DEFAULT_WIDTH = 272;
const MIN_WIDTH = 220;
const MAX_WIDTH = 460;
const ACCENT_GRADIENT = "linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)";
```

Replace with:

```ts
const COLLAPSED_WIDTH = 68;
const SIDEBAR_WIDTH = 272;
const ACCENT_GRADIENT = "linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)";
```

- [ ] **Step 2: Remove resize state, the saved-width restore effect, and the two resize handlers**

Find this state block (currently around line 63-66):

```ts
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const asideRef = useRef<HTMLElement>(null);
```

Replace with:

```ts
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
```

Find, inside the mount `useEffect` (currently around line 90-91):

```ts
    const savedWidth = Number(localStorage.getItem("sidebar_width"));
    if (savedWidth >= MIN_WIDTH && savedWidth <= MAX_WIDTH) setSidebarWidth(savedWidth);

```

Delete these two lines (and the blank line after them) entirely — leave the
rest of that effect (the `collapsed` restore and the `theme` restore)
untouched.

Find the "Kéo đổi độ rộng" block — the comment header, `startResizing`, and
`resetWidth` (currently lines ~103-141):

```ts
  // ── Kéo đổi độ rộng ───────────────────────────────────
  // Trong lúc kéo, ghi THẲNG vào DOM thay vì qua state: setState mỗi lần rê
  // chuột sẽ render lại toàn bộ danh sách chat hàng chục lần mỗi giây. Chỉ chốt
  // vào state một lần khi thả chuột.
  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = asideRef.current?.offsetWidth ?? DEFAULT_WIDTH;
    let latestWidth = startWidth;

    setIsResizing(true);
    // Chặn bôi đen chữ khi rê chuột ra ngoài sidebar.
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMouseMove = (ev: MouseEvent) => {
      latestWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + ev.clientX - startX));
      if (asideRef.current) asideRef.current.style.width = `${latestWidth}px`;
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setIsResizing(false);
      setSidebarWidth(latestWidth);
      localStorage.setItem("sidebar_width", String(latestWidth));
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, []);

  const resetWidth = useCallback(() => {
    setSidebarWidth(DEFAULT_WIDTH);
    if (asideRef.current) asideRef.current.style.width = `${DEFAULT_WIDTH}px`;
    localStorage.setItem("sidebar_width", String(DEFAULT_WIDTH));
  }, []);

```

Delete the entire block (both functions and the comment header above them).

- [ ] **Step 3: Simplify the `<aside>` element — drop the ref, the resize class branch, and the width branch**

Find (currently around line 248-266):

```tsx
    <aside
      ref={asideRef}
      className={`h-full flex flex-col relative z-20 flex-shrink-0 border-r ${
        // Tắt transition trong lúc kéo, nếu không mỗi khung hình lại chạy một
        // animation 300ms và thanh kéo bị trễ hẳn so với con trỏ.
        isResizing ? "" : "transition-all duration-300"
      }`}
      style={{
        // Trong lúc kéo thì để `undefined` — nhường quyền điều khiển độ rộng cho
        // thao tác ghi thẳng vào DOM. Nếu vẫn để React quản, một lần render vì lý
        // do khác (tin nhắn mới về, danh sách chat cập nhật) sẽ kéo tuột độ rộng
        // về giá trị state cũ ngay giữa lúc đang kéo.
        width: isCollapsed ? COLLAPSED_WIDTH : isResizing ? undefined : sidebarWidth,
        backgroundColor: "var(--nc-sb-bg)",
        borderColor: "var(--nc-sb-border)",
        color: "var(--nc-sb-text)",
      }}
    >
```

Replace with:

```tsx
    <aside
      className="h-full flex flex-col relative z-20 flex-shrink-0 border-r transition-all duration-300"
      style={{
        width: isCollapsed ? COLLAPSED_WIDTH : SIDEBAR_WIDTH,
        backgroundColor: "var(--nc-sb-bg)",
        borderColor: "var(--nc-sb-border)",
        color: "var(--nc-sb-text)",
      }}
    >
```

- [ ] **Step 4: Delete the drag-handle element**

Find (currently around line 267-286):

```tsx
      {/* Tay kéo đổi độ rộng — dải mỏng bám mép phải. Ẩn khi đang thu gọn vì
          lúc đó độ rộng là cố định. */}
      {!isCollapsed && (
        <div
          onMouseDown={startResizing}
          onDoubleClick={resetWidth}
          className="absolute top-0 right-0 h-full w-1.5 translate-x-1/2 z-30 group"
          style={{ cursor: "col-resize" }}
          title="Kéo để đổi độ rộng — nhấp đúp để về mặc định"
        >
          {/* Chỉ hiện một vạch mờ theo màu viền khi rê chuột vào, không tô màu
              nhấn lúc đang kéo — con trỏ col-resize đã đủ cho biết đang kéo. */}
          <div
            className="h-full w-0.5 mx-auto transition-colors"
            style={{ backgroundColor: "transparent" }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--nc-sb-border)")}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "transparent")}
          />
        </div>
      )}

```

Delete the entire block, including the leading comment.

- [ ] **Step 5: Drop the now-unused `useRef` import**

Find:

```ts
import { useState, useTransition, useCallback, useEffect, useRef } from "react";
```

Replace with:

```ts
import { useState, useTransition, useCallback, useEffect } from "react";
```

(`useCallback` is still used elsewhere in the file — e.g. `toggleCollapse`,
`handleNewChat` — so only `useRef` comes out.)

- [ ] **Step 6: Verify with the TypeScript compiler and linter**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: both clean, no errors referencing `chat-sidebar.tsx` — in
particular no "cannot find name" errors for `DEFAULT_WIDTH`, `MIN_WIDTH`,
`MAX_WIDTH`, `sidebarWidth`, `isResizing`, `asideRef`, `startResizing`, or
`resetWidth` (confirms nothing outside the deleted blocks referenced them),
and no unused-import warning for `useRef`.

- [ ] **Step 7: Commit**

```bash
git add src/components/chat/chat-sidebar.tsx
git commit -m "$(cat <<'EOF'
Fix sidebar width at 272px, remove drag-to-resize

The sidebar no longer supports dragging its edge to resize; it always
renders at 272px when expanded (68px collapsed, unchanged). Per
docs/superpowers/specs/2026-08-14-sidebar-ux-polish-design.md.
EOF
)"
```

---

### Task 2: Show the existing scrollbar on the recent-chats list

**Files:**
- Modify: `src/components/chat/chat-sidebar.tsx`

**Interfaces:**
- Consumes: nothing (independent of Task 1's constant rename — touches a
  different part of the same file).
- Produces: nothing new.

- [ ] **Step 1: Remove the inline style that hides the scrollbar**

Find (currently around line 384):

```tsx
      <div className="flex-1 overflow-y-auto px-2 pb-2" style={{ scrollbarWidth: "none" }}>
```

Replace with:

```tsx
      <div className="flex-1 overflow-y-auto px-2 pb-2">
```

This container now falls back to the global thin-scrollbar rule already
defined in `src/app/globals.css:206-212` (`::-webkit-scrollbar { width:
4px; ... }`, colored via the `--nc-scrollbar` variable, which is already
defined for both light and dark mode at `globals.css:77` and `:135`). No
CSS changes are needed.

- [ ] **Step 2: Verify with the TypeScript compiler and linter**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: both clean.

- [ ] **Step 3: Commit**

```bash
git add src/components/chat/chat-sidebar.tsx
git commit -m "$(cat <<'EOF'
Show scrollbar on recent-chats list instead of hiding it

Drops the scrollbarWidth:none override so the list falls back to the
app's existing themed thin-scrollbar rule in globals.css. Per
docs/superpowers/specs/2026-08-14-sidebar-ux-polish-design.md.
EOF
)"
```

---

### Task 3: Hover tooltip for truncated chat titles

**Files:**
- Modify: `src/components/chat/sidebar-chat-item.tsx`

**Interfaces:**
- Consumes: `session.title` (already a prop on `ChatSession`, no change to
  the `SidebarChatItemProps` interface).
- Produces: nothing new consumed by other tasks.

- [ ] **Step 1: Add the tooltip element next to the title span**

In `src/components/chat/sidebar-chat-item.tsx`, find the title span
(currently lines 111-123):

```tsx
        {/* Mờ dần thay vì cắt bằng dấu ba chấm: `truncate` của Tailwind kèm sẵn
            text-overflow: ellipsis. Mask theo kênh alpha nên không phụ thuộc màu
            nền, dùng chung được cho cả chế độ sáng và tối. Tên ngắn nằm gọn
            trước vùng mờ nên không bị ảnh hưởng. */}
        <span
          className="flex-1 min-w-0 whitespace-nowrap overflow-hidden"
          style={{
            maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
            WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
          }}
        >
          {session.title}
        </span>
```

Replace with (same span, unchanged, plus a new tooltip element right after
it, still inside the `<Link>`):

```tsx
        {/* Mờ dần thay vì cắt bằng dấu ba chấm: `truncate` của Tailwind kèm sẵn
            text-overflow: ellipsis. Mask theo kênh alpha nên không phụ thuộc màu
            nền, dùng chung được cho cả chế độ sáng và tối. Tên ngắn nằm gọn
            trước vùng mờ nên không bị ảnh hưởng. */}
        <span
          className="flex-1 min-w-0 whitespace-nowrap overflow-hidden"
          style={{
            maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
            WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent)",
          }}
        >
          {session.title}
        </span>

        {/* Tooltip tên đầy đủ khi hover — cùng cơ chế opacity + group-hover đang
            dùng cho nút "..." bên dưới, nên xuất hiện ngay, không cần state hay
            delay riêng. Dùng chung biến màu với menu "..." để tự đúng theme mà
            không cần định nghĩa màu mới. */}
        <div
          className="absolute left-2 top-full mt-1 z-50 max-w-[280px] whitespace-normal break-words rounded-lg border px-2.5 py-1.5 text-[13px] opacity-0 pointer-events-none transition-opacity group-hover:opacity-100 shadow-xl"
          style={{
            backgroundColor: "var(--nc-popup-bg)",
            borderColor: "var(--nc-popup-border)",
            color: "var(--nc-popup-text)",
          }}
        >
          {session.title}
        </div>
```

Note: the tooltip is placed inside the existing `<Link className="group
...">` (line 86-108 in the current file), so `group-hover:opacity-100`
already has the right ancestor to key off — no new wrapper element or hover
state needed. It only needs to render when the row is being edited is
false, which is already guaranteed because this whole block is inside the
`if (isEditing) { return ... }` early-return's else-branch.

- [ ] **Step 2: Verify with the TypeScript compiler and linter**

Run:

```bash
npx tsc --noEmit
npm run lint
```

Expected: both clean.

- [ ] **Step 3: Commit**

```bash
git add src/components/chat/sidebar-chat-item.tsx
git commit -m "$(cat <<'EOF'
Add hover tooltip for truncated sidebar chat titles

Shows the full chat title in a themed tooltip on hover, reusing the
--nc-popup-* variables already used by the row's "..." menu so it's
dark/light-correct for free. Per
docs/superpowers/specs/2026-08-14-sidebar-ux-polish-design.md.
EOF
)"
```

---

### Task 4: Manual verification pass

**Files:** none (verification only).

**Interfaces:** none.

- [ ] **Step 1: Start the dev server and open the chat app**

Use the `run` skill or:

```bash
npm run dev
```

Open `/chat` in the browser.

- [ ] **Step 2: Verify the fixed width**

Try to drag the sidebar's right edge. Expected: nothing happens — no resize
cursor, no width change, no leftover drag-handle hit-area. Reload the page;
sidebar renders at the same width both times (272px expanded).

- [ ] **Step 3: Verify collapse still works**

Click the collapse toggle. Expected: sidebar animates to the 68px
icon-only state and back, exactly as before this plan — this behavior was
not touched.

- [ ] **Step 4: Verify the scrollbar**

Create or ensure there are enough chats in the sidebar to overflow the
visible list height. Expected: a thin scrollbar is visible on the right
edge of the chat list (not hidden), scrolls the list, and its color looks
correct against the sidebar background.

- [ ] **Step 5: Verify the tooltip**

Find (or create) a chat whose title is long enough to be truncated with the
fade effect. Hover over its row without opening the "..." menu. Expected: a
tooltip appears immediately below/near the row showing the full title,
readable text, rounded box matching the app's popup styling.

- [ ] **Step 6: Repeat steps 2-5 in the other theme**

Toggle theme via the settings menu (Giao diện → Sáng/Tối). Expected: fixed
width, scrollbar, and tooltip all still correct — tooltip background/text/
border colors flip appropriately and stay readable (this is the main risk
area, since it's the only new UI surface added).

- [ ] **Step 7: Confirm no regressions in unrelated sidebar behavior**

Pin/unpin a chat, rename a chat, delete a chat, open a chat via a sidebar
row click. Expected: all unchanged from before this plan — this plan did
not touch any of that logic.

No commit for this task — it's verification only. If any step fails, fix
the relevant task's code and re-run that task's verify step before
continuing.
