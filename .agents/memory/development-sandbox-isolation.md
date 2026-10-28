---
name: Development sandbox isolation
description: Security boundary for temporary unauthenticated feature testing.
---

DEV MODE uses a fixed synthetic identity only with a separate local test store. Do not accept that identity in the regular authenticated API or allow it to reach Supabase or production client data. Disable the sandbox in production and Netlify runtimes.

Admin actions in the local sandbox that resemble WhatsApp delivery, payment approval, or refunds must remain local previews/status changes. Never send external messages, claim a refund moved money, or contact a live payment provider from these routes.

**Why:** the user chose isolated development data because a public fake session could expose client records; billing and messaging integrations are also not configured for this sandbox.

**How to apply:** keep local test routes separately mounted and strictly runtime-gated; make production behavior require the existing Supabase authentication. While the sandbox flag is active, also stop the global content scheduler because it uses the regular database rather than the isolated SQLite store. Keep message actions in an unsent outbox, and describe payment status changes as local records rather than money movement. If a customer-facing sandbox link must display uploaded media, use a short-lived signature scoped to that image; never put the predictable synthetic session ID in the shared URL.
