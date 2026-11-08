---
name: Development sandbox isolation
description: Security boundary for temporary unauthenticated feature testing.
---

DEV MODE uses a fixed synthetic identity only with a separate local test store. Do not accept that identity in the regular authenticated API or allow it to reach Supabase or production client data. Disable the sandbox in production and Netlify runtimes.

Local DEV sandbox routes are intentionally public without session headers. Keep this bypass limited to routes backed only by the isolated SQLite store; regular APIs and all production routes remain authenticated.

Admin actions in the local sandbox that resemble WhatsApp delivery, payment approval, or refunds must remain local previews/status changes. Never send external messages, claim a refund moved money, or contact a live payment provider from these routes.

**Why:** the user chose isolated development data for no-login testing while keeping live client records protected.

**How to apply:** keep local test routes separately mounted and strictly runtime-gated; accept no auth header only on those routes, and keep production behavior on Supabase authentication. While the sandbox flag is active, also stop the global content scheduler because it uses the regular database rather than the isolated SQLite store. Keep message actions in an unsent outbox, and describe payment status changes as local records rather than money movement. If a customer-facing sandbox link must display uploaded media, use a short-lived signature scoped to that image; never put the predictable synthetic session ID in the shared URL.
