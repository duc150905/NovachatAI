# Streaming & Markdown Rendering — Design Spec

Date: 2026-08-14
Status: Approved

## Context

Group A of the user's feedback list in `Hoàn chỉnh dự án .docx`, covering how
an assistant reply behaves while it streams in. Four separate complaints,
each with a distinct root cause found by reading the code and confirming
against the running app.

Base branch: `main` at `6cff710`.

Explicitly **out of scope**: the like/dislike actions and the top-right chat
menu (Group B), and image generation — both tracked separately.

## The four complaints and their causes

**1. Raw markdown syntax flashes during the reply, then snaps into place.**
`src/components/chat/chat-message.tsx:297-299` renders
`<p className="whitespace-pre-wrap">{streamedContent}</p>` while
`isAnimating`, switching to `ReactMarkdown` only once the animation ends. So
every `####`, `**bold**`, table pipe and list marker is visible as literal
text for the whole reply, then the block re-renders formatted in one jump.

**2. Code blocks type out character by character.**
`src/hooks/use-smooth-text.ts` reveals a prefix of the text by character
count, with no awareness of what it is slicing through. A fenced code block
is revealed one character at a time like prose.

**3. Cannot scroll up to re-read while a reply is streaming.**
Not the cause originally suspected. The element carrying the wheel handler
IS the real scroll container — confirmed live: the message list is
`flex-1 overflow-y-auto` with `scrollHeight` 11284 inside `clientHeight` 290.

The actual cause is a race between two `requestAnimationFrame` loops in
`src/components/chat/chat-messages.tsx`. `handleUserScrollIntent` (line 119)
defers its measurement to the next frame, while the `pin()` loop (line 83)
runs every frame and scrolls back to the bottom. `pin()` is registered
first, so on the next frame it runs first and restores the scroll position;
the deferred measurement then reads a position that is already back at the
bottom, computes a distance under the 80px threshold, and leaves
`stickToBottomRef` true. The user can never break out of the pin.

**4. Streaming feels slower than it should.**
`MAX_CHARS_PER_FRAME = 8` in `use-smooth-text.ts` is a deliberate throttle.
The file's own measurements record a long reply finishing about 4.6 seconds
after the data had already arrived.

## Decisions taken during brainstorming

1. **Render markdown during streaming**, rather than the lighter option of
   merely masking syntax characters and formatting at the end. The user
   chose this knowing it costs more parsing work.
2. **Reveal faster**, tracking the real data rate rather than holding text
   back. The user chose this over keeping the current pacing.
3. Incomplete-syntax repair is not an optional extra — it is what makes
   decision 1 viable at all, and it is also what delivers complaint 2.

## 1. Markdown while streaming

Delete the plain-text branch in `chat-message.tsx`. The assistant body
always renders through `ReactMarkdown` with the existing `remarkGfm` plugin
and the existing `components` overrides (inline code, `CodeBlock`, and the
rest) unchanged. The only difference is what text is fed to it.

## 2. Repairing partial markdown

Feeding a mid-stream prefix straight to a markdown parser renders broken
output: `**bo` shows literal asterisks, a half-written table renders as
pipes, an unclosed fence swallows the rest of the reply into a code block.

A new pure function takes the revealed prefix and returns a string that is
always valid markdown:

- **An unclosed fenced code block is withheld entirely.** If the number of
  ``` fences is odd, everything from the last opening fence onward is
  dropped from the output. The block appears in full, already highlighted,
  the moment its closing fence arrives. This is exactly complaint 2's fix —
  code stops typing itself out — and it removes the worst parser failure at
  the same time.
- **Unclosed inline emphasis is closed off.** Trailing unmatched `**`, `*`,
  `__`, `_` and single backticks get a synthetic closer appended so the text
  renders as styled text rather than stray punctuation.
- **A trailing incomplete link or image** (`[text](partial`) is trimmed back
  to before the opening bracket.

It lives in `src/lib/markdown/complete-partial-markdown.ts` — a pure
string-to-string function with no React dependency, so it can be reasoned
about and, if a test framework ever lands, tested directly.

## 3. Fixing the scroll race

In `chat-messages.tsx`, replace the deferred measurement with an immediate
decision on the wheel event itself:

- A wheel with `deltaY < 0` (upward) releases the pin synchronously —
  `stickToBottomRef.current = false` — before `pin()` has any chance to
  restore the position. Intent is unambiguous from the event itself; no
  measurement is needed to know the user wants to go up.
- Re-arming stays measurement-based but moves onto the container's own
  `scroll` event, where reading the position is correct: once the user is
  back within the existing 80px threshold of the bottom, the pin re-engages.
- Touch and keyboard keep working through the same path.

The existing reset on `messages.length` change (line 36-38) stays: a newly
sent message should always pull the view back to the bottom.

## 4. Reveal speed

`MAX_CHARS_PER_FRAME` rises from 8 to 24. At 60fps that is roughly 1440
characters per second, comfortably above the measured arrival rate of ~90
characters per 100ms, so the reveal tracks the stream instead of lagging
seconds behind it, while still being a per-frame trickle rather than a
paste. `CATCH_UP_FRAMES` and `MIN_CHARS_PER_FRAME` are unchanged.

The block comment in `use-smooth-text.ts` documenting the old measurements
is updated so it describes the new setting rather than contradicting it.

## Performance

Parsing markdown on every animation frame is the cost decision 1 buys. Two
things keep it in hand:

- `ChatMessage` is already wrapped in `memo` with a custom comparator, so
  only the streaming message re-renders; finished messages above it do not.
- The repair function is a single pass over the revealed prefix with no
  allocation beyond the returned string.

If profiling later shows jank on long replies, the next lever is to reveal
on a fixed interval rather than every frame — noted here so the option is
not rediscovered from scratch, not implemented now.

## Testing plan

This repo has no test framework, so verification is:

- `npx tsc --noEmit` and `npm run lint` clean against the known 13-problem
  baseline.
- Manual, against a live reply containing headings, bold text, a list, a
  table and a fenced code block: no raw `####`, `**` or pipes appear at any
  point; the code block appears whole rather than typing itself out; the
  reply reaches its final rendered form without a visible re-layout jump at
  the end.
- Manual scroll check: while a reply streams, scroll up — the view stays
  where it is put; scroll back to the bottom and the pin re-engages; send a
  new message and the view snaps to the bottom again.
