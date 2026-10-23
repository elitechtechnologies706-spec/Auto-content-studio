---
name: Supabase database URL handling
description: Safe one-time schema changes against this workspace's Supabase database.
---

For Supabase migrations, validate that `SUPABASE_URL` matches the intended project before running DDL. A raw `SUPABASE_DB_URL` with reserved characters in its user information can be parsed differently by `psql` and libpq; Node's `URL` normalization with the `pg` client worked reliably here. Never print or persist the connection URL.

**Why:** the command-line client misread a reserved `@` in the configured database URI, while the Node URL parser and PostgreSQL client connected successfully.

**How to apply:** use a single, transaction-wrapped migration against the verified project and report only schema-level verification results. In this monorepo, run a one-off Node `pg` script from `lib/db` so package resolution finds the database package's dependency.

## Local preview SSL failures

The Replit API workflow can start and pass its health check while database-backed scheduler queries fail with `The server does not support SSL connections`. Do not disable SSL globally or assume this proves Netlify's database is broken; verify the target runtime and its database endpoint before changing connection settings.

**Why:** Replit preview and Netlify are separate runtimes, and the current preview's configured database endpoint rejected the SSL mode required by the shared database client.

**How to apply:** diagnose the environment that actually serves the user before changing database connection options; keep credentials and full database URLs out of logs.
