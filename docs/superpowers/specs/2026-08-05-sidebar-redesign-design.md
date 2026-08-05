# Sidebar Redesign — Design Spec

Date: 2026-08-05
Status: Approved

## Context

`src/components/chat/chat-sidebar.tsx` (526 lines) currently renders a
Gemini-styled sidebar: cool blue-grey palette, fully-rounded pill rows, a flat
recents list, and three action icons (pin / rename / delete) crowded into each
row on hover.

The goal is to make it read like Claude Desktop's sidebar while keeping
NovaChat's own purple brand accent.

Base commit: `c629b1d` on `main`.

## Scope

Visual and structural redesign of the sidebar only. No behavior is removed,
no server actions change, no database change.

Explicitly **out of scope**: the chat area, popups outside the sidebar, the
landing page, and the in-progress auto-scroll bug (tracked separately).

## Decisions taken during brainstorming

1. **Palette scope — sidebar only.** The warm palette is introduced as a new
   set of `--nc-sb-*` CSS variables. The existing `--nc-sidebar-*` and
   `--nc-popup-*` variables stay exactly as they are, because they are also
   consumed by the chat input's plus-menu, the model area, and message
   surfaces. Nothing outside the sidebar shifts colour.

2. **Accent stays purple, unchanged.** The user reviewed three purple depths
   and chose the existing one: `#8B5CF6 → #6366F1`. This is already the
   gradient used by the send button (`chat-input.tsx`) and the logo mark, so
   the sidebar now matches them rather than introducing a fourth purple.

3. **No time grouping.** An earlier draft grouped chats into Today / Yesterday
   / Last 7 days / Last 30 days / Older. The user rejected this after
   comparing against the real Claude Desktop sidebar, which shows a single
   flat "Recents" list. Dropped, along with the `group-chats-by-date.ts`
   helper the grouped design would have needed.

4. **No sort/filter control.** Claude Desktop shows a small filter icon beside
   its "Recents" header. It is not reproduced here: the sidebar has no
   sorting or filtering behavior to attach to it, and shipping a control that
   does nothing repeats the dead-affordance problem already fixed once in this
   codebase (the "Thêm từ Drive" button, commit `468b35b`).

## 1. Palette

New variables in `src/app/globals.css`, defined next to the existing sidebar
block, under both the light `:root` and the `.dark` selector.

| Variable | Dark | Light | Used for |
| --- | --- | --- | --- |
| `--nc-sb-bg` | `#262624` | `#faf9f5` | Sidebar background |
| `--nc-sb-hover` | `#2f2f2c` | `#f0efe7` | Row hover |
| `--nc-sb-text` | `#f5f4ef` | `#3d3d3a` | Chat titles, active row |
| `--nc-sb-muted` | `#8a8780` | `#73716c` | Section label, icons, secondary text |
| `--nc-sb-border` | `#35352f` | `#e8e6dc` | Hairline dividers |

The accent is not a variable — it is the literal gradient
`linear-gradient(135deg, #8B5CF6 0%, #6366F1 100%)`, applied at three places:

- the logo mark (a 22px rounded square, replacing the current
  `from-purple-500 to-blue-500` Tailwind classes so the whole app agrees on
  one gradient definition),
- the `+` icon of the "Trò chuyện mới" row, tinted `#8B5CF6` (flat, not a
  gradient — a gradient on a 15px icon is not legible),
- the active chat row: background
  `linear-gradient(135deg, rgba(139,92,246,.28), rgba(99,102,241,.18))` plus a
  2px `#8B5CF6` left border.

## 2. Structure

Top to bottom:

1. **Header** — logo mark + "NovaChat" wordmark, and the collapse toggle.
   The "new chat" pencil button moves out of the header (see 2).
2. **"Trò chuyện mới" row** — first item in the list, `+` icon in accent
   purple. This is where Claude Desktop puts it, and it reads as an action in
   the list rather than an icon competing with the collapse control.
3. **Search row** — magnifier icon + input, same row shape as a chat row
   rather than the current pill.
4. **"Gần đây" label** — one section label, `--nc-sb-muted`, 11px.
5. **Flat chat list** — pinned chats first (already guaranteed by
   `getChatSessions()`'s `orderBy(desc(chats.pinned), desc(chats.createdAt))`,
   unchanged).
6. **User profile** — unchanged behavior, restyled to the new palette.

### Chat row

- 32px tall, `border-radius: 8px`, 8px horizontal padding.
- Leading icon, 14px, `--nc-sb-muted`: `Pin` when the chat is pinned,
  `MessageSquare` otherwise. This is the pinned/unpinned distinction — there
  is no separate pinned section.
- Title, truncated with `text-overflow: ellipsis`.
- Trailing `MoreHorizontal` button, revealed on hover or when its menu is
  open, replacing today's three always-rendered icons.

### Actions menu

Clicking `...` opens a popover anchored to the row containing **Ghim / Bỏ
ghim**, **Đổi tên**, **Xóa** (red). It reuses the existing `--nc-popup-*`
variables so it matches the settings popover already in this file.

Only one menu is open at a time: the open row's id is held in a single
`openMenuId` state on the sidebar, not per-row state.

The menu closes on: selecting an item, clicking the backdrop, or pressing
Escape. Rename still switches the row into the existing inline input;
delete still goes through the existing `confirm()`.

## 3. File structure

`chat-sidebar.tsx` is 526 lines before this change. Adding per-row icons and a
per-row popover to it inline would push it well past that, so the row is
extracted:

- **`src/components/chat/sidebar-chat-item.tsx`** (new) — one chat row: the
  leading icon, the title or the inline rename input, the `...` button, and
  the actions menu. Props: the session, whether it is active, whether its menu
  is open, whether it is being deleted or renamed, and callbacks for open-menu
  / pin / rename / delete.
- **`src/components/chat/chat-sidebar.tsx`** (modified) — keeps all state and
  server-action calls, renders the header, the new-chat row, search, the
  section label, the list of `SidebarChatItem`s, and the profile block.

No other files change. `group-chats-by-date.ts` from the earlier draft is not
created.

## 4. Collapsed state

Unchanged in behavior: 68px wide, icon-only. Restyled to the new palette, and
the icon-only chat entries use the same `Pin` / `MessageSquare` distinction as
the expanded rows.

## Testing plan

This repo has no test framework (a separate future sub-project), and this
change is presentational, so verification is:

- `npx tsc --noEmit` and `npm run lint` clean, with no new findings against
  the known 23-problem baseline.
- Manual check in both themes: hover a row, open the `...` menu, pin, rename,
  delete, collapse and expand the sidebar, and confirm the chat area's colours
  are untouched.
