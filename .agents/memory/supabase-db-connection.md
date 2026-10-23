---
name: Supabase database URL handling
description: Safe one-time schema changes against this workspace's Supabase database.
---

For Supabase migrations, validate that `SUPABASE_URL` matches the intended project before running DDL. A raw `SUPABASE_DB_URL` with reserved characters in its user information can be parsed differently by `psql` and libpq; Node's `URL` normalization with the `pg` client worked reliably here. Never print or persist the connection URL.

**Why:** the command-line client misread a reserved `@` in the configured database URI, while the Node URL parser and PostgreSQL client connected successfully.

**How to apply:** use a single, transaction-wrapped migration against the verified project and report only schema-level verification results. In this monorepo, run a one-off Node `pg` script from `lib/db` so package resolution finds the database package's dependency.

## Separate Replit and Netlify database runtimes

Replit preview can reject SSL even when Netlify's `DATABASE_URL` is confirmed to use a Supabase transaction pooler. Environment-variable presence and anonymous 401 responses do not prove that an authenticated database query works.

**Why:** Replit preview and Netlify use separate runtime configuration; the preview's endpoint rejected TLS while Netlify's production endpoint was separately confirmed as a pooler.

**How to apply:** verify the runtime serving users with sanitized function logs or an authenticated/explicit database-connectivity probe. Keep TLS enabled and never log credentials or full database URLs.
