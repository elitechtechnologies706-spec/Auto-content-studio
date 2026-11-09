---
name: Development sandbox isolation
description: Security boundary for temporary unauthenticated feature testing.
---

Supabase is the canonical database and auth provider in both Replit Preview and the hosted Netlify app. Keep SQLite sandbox routes test-only; normal Preview must use Supabase Auth and the same Supabase-backed APIs as production. Local storage may queue authenticated offline edits until they sync.

**Why:** the user changed the product boundary: Replit is the IDE only, and Preview must exercise the same live backend architecture as Netlify.

**How to apply:** never enable the synthetic dev-user or anonymous route bypass in a normal development server. Keep SQLite only for isolated automated tests or an explicit offline fallback; do not use Replit DB/Auth or let test identities reach Supabase. When adding new user data, scope records to the authenticated user and client, and keep per-platform social tokens in the existing encrypted `social_accounts` flow.
