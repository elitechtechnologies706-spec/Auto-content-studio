# Auto Content Studio

An Africa-focused content SaaS for small businesses, starting in Kampala, with Google, email/password, and phone sign-in, brand-aware content workflows, WhatsApp lead generation, and local-time scheduling.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the shared Express API (routed under `/api`)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — schema push command; do not run against the user's Supabase project unless explicitly asked, as the user applies production schema changes manually
- Required Replit Secrets: `SUPABASE_URL`, `SUPABASE_KEY`, `SUPABASE_DB_URL`, `SESSION_SECRET`
- Social account publishing also needs provider OAuth secrets: `META_APP_ID` + `META_APP_SECRET`, `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET`, `LINKEDIN_CLIENT_ID` + `LINKEDIN_CLIENT_SECRET`, and `X_CLIENT_ID` (with `X_CLIENT_SECRET` for confidential clients).
- Set `SOCIAL_OAUTH_CALLBACK_BASE_URL` to the API origin and `/api` path (for example, `https://autocontentstudio.site/api`) and `SOCIAL_OAUTH_APP_URL` to the web app origin. Register `.../social-accounts/oauth/callback/{platform}` as each provider's callback URL.
- `SUPABASE_DB_URL` is used for Drizzle. Do not replace Replit's runtime-managed `DATABASE_URL`.
- The Supabase Session Pooler connection requires TLS; the database client enforces `sslmode=require` using libpq-compatible SSL semantics for Supabase's certificate chain.
- The user pushes Git changes manually. Do not commit or push on their behalf.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- API contract: `lib/api-spec/openapi.yaml`; regenerate React Query hooks and Zod schemas after edits.
- Database source of truth: `lib/db/src/schema/`.
- Express API routes: `artifacts/api-server/src/routes/`.
- Web app: `artifacts/auto-content-studio/`.
- Public UI and API share one public origin through the artifact router; the API service is routed under `/api`.

## Architecture decisions

- Phone OTP, email/password, and Google OAuth are handled by Supabase Auth; the server keeps Supabase access and refresh tokens in signed, HttpOnly cookies. Email signup requires confirmation while Supabase email confirmation is enabled.
- Supabase provider settings control whether phone OTP and Google sign-in can complete. Google OAuth needs provider credentials and the app callback path `/auth/google/callback` in Supabase's redirect allowlist; the current Supabase project has Google and phone providers disabled.
- Social provider access/refresh tokens are encrypted with AES-256-GCM using a key derived from `SESSION_SECRET`, never returned by the API, and must only be read by server publishing code. OAuth connections use state-bound, signed, HttpOnly cookies; provider app scopes and publishing products must be enabled before a business can connect.
- User-owned database operations must derive `user_id` from the verified Supabase session and scope every query by that ID.
- `SUPABASE_SERVICE_ROLE_KEY` must remain server-only; do not expose it to Vite or browser code.
- Do not apply schema changes to the user's live Supabase project automatically. Keep changes in Drizzle/OpenAPI source and provide migration instructions for the user to apply.
- Use Kampala time (`Africa/Kampala`, EAT) for content scheduling and month-based dashboard metrics.
- Product prices and business details must come from user-provided records; never invent them.
- Until a production payment provider is connected, any checkout interaction must be clearly labeled as demo/test mode and must not charge or claim a real payment.

## Product

The existing product includes Supabase sign-in, user-scoped client/profile data, content creation and approval, Kampala scheduling, analytics, social account settings, campaigns, media reuse, a six-step video-editor workflow, and desktop/mobile navigation. Continue building on this app; do not rebuild it or change sign-in behavior.

Latest owner-edition plan targets: Basic $25/month (15 posts, one account, no video/auto-post/campaigns), Gold $49/month (30 posts, three accounts, four videos, scheduled posting, one campaign), and Platinum $89/month (unlimited content, platforms, campaigns, voiceover/music/cutter, and WhatsApp alerts). Demo allowance is one week and one post. Admin-granted Lifetime is Platinum-level unlimited access. Keep test payments clearly simulated until the user connects a real provider; Flutterwave is the intended later integration.

## User preferences

- Keep the existing dark premium visual system (`#0F0F0F`, `#1E1E24`, `#FF6B00`, `#7C5CFF`) and provide a persisted light/dark toggle; mobile-first.
- On desktop, show navigation links without dropdown icons; on mobile, use a horizontally scrollable bottom navigation with all service tabs.
- WhatsApp is the primary conversion path. Campaigns target WhatsApp leads, and generated captions/flyers/videos should carry WhatsApp CTAs when that phase is implemented.
- Generated content must pass a policy/quality check before approval; only approved content may enter the publishing calendar.
- AI provider order must remain free-first (Groq, then Gemini); OpenRouter is a last-resort fallback. Never claim generation succeeded when no provider is configured.
- Free demo allowance is one generation, producing three watermarked flyers and captions; the next paid upgrade unlocks 27 more.

## Gotchas

- Supabase Auth HTTP is reachable. Use a Supabase Session Pooler connection string when direct PostgreSQL access times out.
- Production and development data remain in the external Supabase database; Replit's managed-database migration flow does not apply to it.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
