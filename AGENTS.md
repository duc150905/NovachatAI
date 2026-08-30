<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Stack

- Next.js 16.2.6 (App Router) + React 19
- Auth: Supabase (`@supabase/ssr`)
- DB: Drizzle ORM + `postgres` over Supabase Postgres
- AI: Vercel AI SDK (`ai` v6) + `@ai-sdk/google` (Gemini), streaming via `streamText`
- UI: Tailwind CSS v4, `react-markdown` + `remark-gfm`, hand-rolled syntax highlighter (no Prism/Shiki)
- Document export: PDF via `@react-pdf/renderer` (`src/lib/pdf/`), Word via `docx` (`src/lib/docx/`)
- The markdown **parser** is shared by all three outputs — screen, PDF, Word — from `src/lib/markdown/parse-markdown.ts`, so none of them can disagree about what a piece of markdown means. The three **renderers** are deliberately separate: they have nothing in common but the shape of the loop, and one abstraction over all three would be harder than the three of them. Share the parse, not the render.

# Database rules

- Schema lives in `src/db/schema.ts`. Tables: `chats` (id, user_id, title, pinned, created_at), `messages` (id, chat_id → chats.id ON DELETE CASCADE, role, content, attachments, created_at), `shared_chats` (id, user_id, chat_id → chats.id ON DELETE CASCADE, title, messages jsonb, created_at), `model_cooldowns` (model, until, reason), `usage_counters` (key, count, updated_at).
- The last two are SYSTEM tables, not owned by any user: RLS is enabled with **no** policies, so nothing reaches them through the anon key. `usage_counters` holds the rate-limit windows — write access there means either handing yourself unlimited chat or locking everyone else out, so never add a policy to it.
- `shared_chats.messages` is a frozen **copy**, not a view over `messages`, and it is meant to be denormalised — do not "clean it up". Editing an old message deletes every message after it, so anything computed from the live table would silently drop half of a link that had already been sent to someone. Its `id` doubles as the public slug, and the row deliberately carries no `feedback`.
- `drizzle-kit generate` writes neither RLS policies nor journal entries for hand-written migrations. A new table needs a hand-written RLS migration (see `0006`, `0010`) **and** a matching entry added by hand to `supabase/migrations/meta/_journal.json` — the test helper runs migrations from that journal, so a missing entry skips the migration in silence.
- Any schema change must ship with a matching migration in `supabase/migrations/` (via `drizzle-kit`, config in `drizzle.config.ts`). Never hand-edit the DB without a migration.
- `chats.user_id` HAS a DB-level FK to `auth.users(id)` with ON DELETE CASCADE (migration `0016`, hand-written — drizzle-kit cannot generate a cross-schema FK). It was deliberately absent before, and the cost showed up as 74 unreachable chats and 25 MB left behind by accounts deleted through the Supabase dashboard, which never runs app code. The FK covers DELETION only — reading someone else's chat is still blocked solely by `eq(chats.userId, user.id)` in every route and action, so keep writing that check. Adding a row to `chats` now requires the user to exist in `auth.users`; the test helper seeds its six fixture ids for exactly this reason.

# Environment variables

- Required (see `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`. Optional: `NEXT_PUBLIC_SITE_URL` (Open Graph URLs; falls back to the Vercel domain, then localhost).
- `GOOGLE_GENERATIVE_AI_API_KEY` is read by the AI SDK itself, so it never appears in `src/` — do not "clean it up" for being unreferenced.
- Keep `.env.example` in sync with every env var actually read via `process.env` in `src/`, with one exception: variables the host injects. `VERCEL_PROJECT_PRODUCTION_URL` is read in `src/lib/site.ts` but must NOT be listed, because nobody sets it by hand — Vercel provides it and locally it is simply absent.
- `SUPABASE_SERVICE_ROLE_KEY` **exists in `.env.local`** and is read by exactly one thing: the one-off scripts in `scripts/`. Nothing in `src/` reads it and nothing in `src/` may — it bypasses RLS entirely, which is the whole reason the migration and sweep scripts can touch every user's files. It is deliberately absent from `.env.example`, because a normal contributor running the app never needs it.
  This bullet used to say the project deliberately held no such key. That was false and it cost time: step 8 of the Storage work was first built as a server action to avoid a key that was sitting in `.env.local` all along. If you are about to design around the absence of a credential, check `.env.local` first.
- `RESEND_API_KEY` is in `.env.local` and **nothing reads it** — not `src/`, not `scripts/`. It is left over from an email idea that was never built. Either wire it up or delete it; do not assume email works because the key is there.

# Attachments live in Storage, not in the database

- `messages.attachments` holds a `path` into the private `attachments` bucket, not the file. `MessageAttachment` still allows the old `url` (base64 data URL) shape and every reader must handle both — `src/lib/attachment-source.ts` is the single place that knows the rules, so never branch on `path ?? url` by hand.
- The bucket and its RLS policies are **not** a drizzle migration: `ensureTestSchema` runs the migration folder against plain Postgres, which has no `storage` schema. They live in `docs/supabase-storage-setup.sql` and are applied by hand. Only `public` schema changes go through drizzle.
- Display goes through `/api/attachments/[...path]`, which mints a short-lived signed URL per request. Do **not** embed signed URLs in page data — they expire, and a tab left open past the expiry shows only broken images.
- That route deliberately does **not** check ownership. `createSignedUrl` refuses unless the caller may read the object, so the two policies decide: the owner for their own folder, and anyone (including logged-out share-page viewers) for a picture in a shared chat that predates the share. Adding an ownership check there breaks public sharing.
- **"Usable" means two different things and they must not share a function.** `downloadStoredAttachments` returns RAW bytes for the model — Gemini reads PDF, webp, images and text alike. `prepareAttachmentsForDocument` converts and filters for the exporters, where only PNG/JPEG embed. These were once one function, and the symptom appeared nowhere near the cause: PDFs silently vanished from what the model received, so attaching a file and asking for a summary produced an answer that never mentioned it.
- The model only sees pictures because `inlineStoredFileParts` fetches the bytes and rewrites the parts before `convertToModelMessages`. Remove that and attaching an image still "works" — the model just answers about an image it never received, and no test or type will notice.
- `.docx` is accepted but NEVER sent to the model as a file. Gemini documents `application/pdf` and `text/plain` as its supported document types; DOCX parsing exists only as undocumented behaviour. `src/lib/docx-text.ts` extracts the text server-side — body, tables as `| cell | cell |`, list markers, headers, footers and footnotes — and it is sent as `text/plain`.
- **Both exporters branch on the PREPARED bytes' mediaType, never on the row's.** Preparation turns webp into PNG and .docx into text, so the two disagree by design. Branching on the row means two places have to be kept in step by hand, and that has already broken twice: webp was rejected before conversion could run, then .docx was rejected before extraction could run.
- Exports inline the CONTENT of `text/plain`, `text/markdown` and `text/csv` attachments, capped at `MAX_INLINED_TEXT_CHARS` with a visible "đã bị cắt bớt" note — silently truncating would let the reader believe they had the whole file. Bytes containing NUL fall back to filename-only, since that means a binary mislabelled as text. `application/pdf` stays filename-only on purpose: there is no sane way to put a PDF inside a PDF.
- Exports embed PNG, JPEG and webp. webp is not readable by react-pdf or docx — it is converted to PNG in `prepareForEmbedding` before it reaches either. That means two places must agree: the conversion, and `RENDERABLE_MEDIA_TYPES` in both builders. Drop webp from the latter and the picture is rejected before the conversion ever runs, so the feature looks finished while doing nothing. `sharp` is a real dependency for this, not a transitive one.
- Deleting a chat, all chats, or an account must delete the objects too (`removeStoredAttachments`). Nothing links `storage.objects` back to `chats`, so CASCADE does not cover this. `scripts/sweep-orphan-attachments.mjs` mops up files whose upload succeeded but whose message never landed.

# Conventions

- Server actions live next to their route (`src/app/(auth)/actions.ts`, `src/app/chat/actions.ts`) and are guarded by an auth check (`getRequiredUser()` or `supabase.auth.getUser()`). New actions must follow the same guard pattern.
- Don't duplicate DB-write logic between server actions and route handlers — reuse the existing action instead of inlining a second `db.insert` for the same table.
- Chat messages are written **incrementally** in `src/app/api/chat/route.ts`: the user's message is inserted when the request arrives, the assistant's from `toUIMessageStream`'s `onFinish`, both with `onConflictDoNothing` so a retried request cannot duplicate a row. A `delete` runs only when the client sends `truncateAfterMessageId` (edit or regenerate). This replaced an earlier delete-then-reinsert rewrite of the whole history — do not reintroduce that shape.
- The history sent to the model is **windowed** (`src/lib/history-window.ts`): last 30 messages, and old attachments dropped once they exceed 4MB walking back from newest. The full array still goes to `originalMessages` in `toUIMessageStream` — those two must stay separate, because passing the windowed array there deletes messages from the user's screen.
- Shared hooks live in `src/hooks/` (`use-is-mounted`, `use-search-param`, `use-smooth-text`). There is no `src/types/`; if a type ends up used in more than one file, export it from where it is defined — `MessageAttachment` and `MessageFeedback` are exported from `src/db/schema.ts` and imported everywhere else, which is the pattern to follow.
- The chat page has **three layout tiers**, and the narrowest one is decided by CSS, not JavaScript: at ≥1024px the sidebar sits in the layout (300px, or 68px if the user collapsed it, remembered in `localStorage`); at 640–1023px `NARROW_QUERY` in `chat-sidebar.tsx` forces the 68px form; at ≤639px the sidebar leaves the layout entirely and becomes an overlay drawer, driven by `max-sm:` classes plus a single `isDrawerOpen` state in `chat-shell.tsx`. Don't move the ≤639px tier to a JS media query — `isCollapsed` starts `false` and is only corrected in an effect, so a JS-driven layout visibly re-flows after the page has already painted.
- `isCompact = isCollapsed && !isDrawerOpen` in `chat-sidebar.tsx` is what decides whether the sidebar renders its full or icon-only content. Reaching for `isCollapsed` directly in JSX opens an empty drawer, because at 375px `isCollapsed` is always `true`.
- Tailwind scans `.md` files too, so a class name written in a doc under `docs/` ships as a real rule in the production stylesheet. Describe classes in prose rather than pasting variants nobody uses.

# Tooling available (installed user-scope, all projects on this machine)

- **Context7 MCP** — up-to-date library/API docs lookup. Use it when unsure whether a library API (Drizzle, Supabase, AI SDK, Next.js) matches training-data knowledge, in addition to checking `node_modules/next/dist/docs/` for Next.js specifically.
- **Superpowers plugin** — structured dev workflow (brainstorm → plan → implement via subagents → review), TDD/YAGNI/DRY oriented. Available for use on non-trivial features; skip the ceremony for small, obvious fixes.
