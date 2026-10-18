---
name: Supabase database URL handling
description: Safe one-time schema changes against this workspace's Supabase database.
---

For Supabase migrations, validate that `SUPABASE_URL` matches the intended project before running DDL. A raw `SUPABASE_DB_URL` with reserved characters in its user information can be parsed differently by `psql` and libpq; Node's `URL` normalization with the `pg` client worked reliably here. Never print or persist the connection URL.

**Why:** the command-line client misread a reserved `@` in the configured database URI, while the Node URL parser and PostgreSQL client connected successfully.

**How to apply:** use a single, transaction-wrapped migration against the verified project and report only schema-level verification results. In this monorepo, run a one-off Node `pg` script from `lib/db` so package resolution finds the database package's dependency.
