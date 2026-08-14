# Sidebar UX Polish — Design Spec

Date: 2026-08-14
Status: Approved

## Context

User feedback collected in `Hoàn chỉnh dự án .docx` (with reference screenshots
of Gemini's sidebar behavior) raised several sidebar complaints. This spec
covers the sidebar subset only; the rest of the feedback (streaming/markdown
rendering, like/dislike actions, attachment limits, image generation, a
Chrome autofill quirk on the login form) is tracked as separate sub-projects
and is explicitly out of scope here.

This follows on from `2026-08-05-sidebar-redesign-design.md`, which
restyled the sidebar and extracted `sidebar-chat-item.tsx`. That spec is not
revisited; this one only touches the three behaviors below.

Base files: `src/components/chat/chat-sidebar.tsx` (554 lines),
`src/components/chat/sidebar-chat-item.tsx` (222 lines).

## Scope

1. Remove the drag-to-resize sidebar, fix its width.
2. Make the recent-chats list show a visible scrollbar instead of hiding it.
3. Add a hover tooltip showing a chat's full title when it's truncated.

Explicitly **out of scope**: the collapse-to-icon behavior (68px collapsed
width, toggle button) — unchanged. The existing per-title fade-to-transparent
effect on truncated names — unchanged, the user confirmed during brainstorming
this should be kept exactly as is and is unrelated to the tooltip.

## Decisions taken during brainstorming

1. **Fixed width, not a wider resizable range.** The user confirmed "fix
   cứng chiều rộng" means removing the drag-resize feature entirely, not
   changing the default/min/max numbers while keeping it draggable.
2. **Width value: 272px.** Left to implementer judgment ("tùy bạn quyết
   định"); reusing the existing `DEFAULT_WIDTH` avoids a visible jump for
   users who already have the sidebar open at that width, and it's the value
   the 2026-08-05 redesign already tuned the row/header layout around.
3. **Scrollbar: always visible when content overflows**, not hover-reveal.
   The user picked the "always show a thin scrollbar" option over the
   hover-to-reveal option.
4. **No new bottom-edge fade.** The user's original note ("mờ về cuối") turned
   out to refer to the existing per-title truncation fade
   (`sidebar-chat-item.tsx:115-120`), not a new fade at the bottom edge of the
   list. Confirmed explicitly: "giữ nguyên cái mờ dần đó" — no new fade is
   built.
5. **Tooltip is themed, not a native `title` attribute.** The user wants it
   to visually match the reference screenshot (dark rounded box) and to
   adapt to both light and dark mode, ruling out the browser's native
   tooltip (unstyled, delayed, not theme-aware).

## 1. Fixed width

`chat-sidebar.tsx` currently supports drag-resize between `MIN_WIDTH` (220)
and `MAX_WIDTH` (460), with drag state written straight to the DOM during
the drag and committed to `sidebarWidth` state + `localStorage["sidebar_width"]`
on mouseup (lines 33-34, 64-65, 90-91, 103-141), plus a drag-handle strip
rendered at lines 269-286 (`onMouseDown={startResizing}`,
`onDoubleClick={resetWidth}`).

Remove all of it:

- Delete `MIN_WIDTH`, `MAX_WIDTH`, `isResizing` state, `startResizing`,
  `resetWidth`, the `savedWidth` restore-from-`localStorage` effect, and the
  `sidebar_width` reads/writes.
- Delete the drag-handle `<div>` (lines 269-286) entirely — no replacement
  element.
- Replace `DEFAULT_WIDTH` with a `SIDEBAR_WIDTH = 272` constant (rename only,
  same value — "default" no longer applies once there's nothing to default
  away from).
- The width style at line 261 (`isCollapsed ? COLLAPSED_WIDTH : isResizing ?
  undefined : sidebarWidth`) simplifies to `isCollapsed ? COLLAPSED_WIDTH :
  SIDEBAR_WIDTH` — no more `sidebarWidth` state, no more `isResizing` branch.
- `asideRef` stays if it's used for anything besides the resize handler
  (verify at implementation time); otherwise it goes too.

Collapse behavior (`isCollapsed`, `COLLAPSED_WIDTH`, `toggleCollapse`) is
untouched.

## 2. Visible scrollbar on the chat list

The recent-chats container currently sets `style={{ scrollbarWidth: "none"
}}` inline (`chat-sidebar.tsx:384`), which suppresses the scrollbar in
browsers that support the standard `scrollbar-width` property.

The app already has a themed thin-scrollbar rule in `globals.css:206-212`
(`::-webkit-scrollbar { width: 4px; ... background: var(--nc-scrollbar)
...}`), with `--nc-scrollbar` already defined for both light and dark mode
(`globals.css:77,135`). This rule is currently being overridden for this one
container by the inline `scrollbarWidth: "none"`.

Fix: delete the inline `style={{ scrollbarWidth: "none" }}` from that `<div>`
(line 384). No new CSS is needed — the container inherits the existing
global thin-scrollbar styling, already theme-aware. Confirm visually this
doesn't regress any other scrollable region that was relying on the same
global rule looking different.

## 3. Hover tooltip on truncated titles

`sidebar-chat-item.tsx` renders the title in a `<span>` (lines 115-123) with
a mask-based fade — no `title` attribute, no tooltip today.

Add a themed tooltip local to this file (not extracted as a shared
component — this is the only place it's used right now, consistent with the
"no shared primitives until duplicated" rule in `AGENTS.md`):

- A tooltip `<div>` positioned absolutely relative to the row's existing
  `relative` wrapper (line 85), shown via the same
  `opacity-0 group-hover:opacity-100 pointer-events-none` pattern already
  used for the `...` button (line 133-135) — appears immediately on hover,
  no JS-timed delay, no extra hover state needed.
- Rendered only when hovering the row (via `group-hover`), containing
  `session.title` in full (untruncated).
- Styled with the existing `--nc-popup-bg` / `--nc-popup-border` /
  `--nc-popup-text` variables (`globals.css:52-55,125-128`) — the same
  tokens the `...` actions menu already uses, so it's dark/light-correct for
  free and visually consistent with that menu rather than introducing a
  fourth surface color.
- Positioned so it doesn't get clipped by the sidebar's edge or overlap the
  `...` button; exact placement (above the row vs. to the right, per the
  reference screenshot) is an implementation detail to nail down against the
  real row height, not a spec-level decision.

## Testing plan

This repo has no test framework and this change is presentational, so
verification is:

- `npx tsc --noEmit` and `npm run lint` clean.
- Manual check in both themes: sidebar no longer resizes by dragging its
  edge and holds at 272px; the chat list shows a visible thin scrollbar once
  there are enough chats to overflow; hovering a chat whose title is
  truncated shows the full title in a themed tooltip that reads correctly in
  both light and dark mode; collapse/expand still works unchanged.
