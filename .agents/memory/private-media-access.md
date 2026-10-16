---
name: Private media access
description: Account isolation rules for uploaded business media.
---

Uploaded business media must remain private and scoped to the authenticated account. Requests to read or use another account's media must be rejected.

**Why:** The user requires account-level data isolation and 403 responses for cross-account access.

**How to apply:** For future upload, preview, or publishing work, scope media ownership and reads to the authenticated user; do not expose user uploads through public URLs.
