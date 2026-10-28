---
name: Development sandbox isolation
description: Security boundary for temporary unauthenticated feature testing.
---

DEV MODE uses a fixed synthetic identity only with a separate local test store. Do not accept that identity in the regular authenticated API or allow it to reach Supabase or production client data. Disable the sandbox in production and Netlify runtimes.

**Why:** the user chose isolated development data after being warned that a public fake session against the shared database could expose or alter client records.

**How to apply:** keep local test routes separately mounted and strictly runtime-gated; make production behavior require the existing Supabase authentication. While the sandbox flag is active, also stop the global content scheduler because it uses the regular database rather than the isolated SQLite store.
