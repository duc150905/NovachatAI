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

# Database rules

- Schema lives in `src/db/schema.ts`. Tables: `chats` (id, user_id, title, pinned, created_at), `messages` (id, chat_id → chats.id ON DELETE CASCADE, role, content, attachments, created_at).
- Any schema change must ship with a matching migration in `supabase/migrations/` (via `drizzle-kit`, config in `drizzle.config.ts`). Never hand-edit the DB without a migration.
- `chats.user_id` has no DB-level FK to `auth.users` (separate Supabase-managed schema) — ownership must be enforced in application code (`eq(chats.userId, user.id)`) in every route/action that touches a chat.

# Environment variables

- Required (see `.env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GOOGLE_GENERATIVE_AI_API_KEY`.
- Keep `.env.example` in sync with every env var actually read via `process.env` in `src/`.
- `SUPABASE_SERVICE_ROLE_KEY` must stay server-only if it's ever wired up — never expose it to client components or client bundles.

# Conventions

- Server actions live next to their route (`src/app/(auth)/actions.ts`, `src/app/chat/actions.ts`) and are guarded by an auth check (`getRequiredUser()` or `supabase.auth.getUser()`). New actions must follow the same guard pattern.
- Don't duplicate DB-write logic between server actions and route handlers — reuse the existing action instead of inlining a second `db.insert` for the same table. For chat messages specifically, the single write path is the `db.transaction` delete-then-reinsert reconciliation inside `onFinish` in `src/app/api/chat/route.ts`.
- No shared `src/types/` or `src/hooks/` directories exist yet — if a type or hook ends up used in more than one file, extract it there instead of duplicating the definition.

# Tooling available (installed user-scope, all projects on this machine)

- **Context7 MCP** — up-to-date library/API docs lookup. Use it when unsure whether a library API (Drizzle, Supabase, AI SDK, Next.js) matches training-data knowledge, in addition to checking `node_modules/next/dist/docs/` for Next.js specifically.
- **Superpowers plugin** — structured dev workflow (brainstorm → plan → implement via subagents → review), TDD/YAGNI/DRY oriented. Available for use on non-trivial features; skip the ceremony for small, obvious fixes.
