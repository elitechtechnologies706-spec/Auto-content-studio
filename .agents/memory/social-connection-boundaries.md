---
name: Social connection boundaries
description: Durable choices for account setup, token privacy, production OAuth callbacks, and X compatibility.
---

Use the existing `social_accounts` table for every connected platform. WhatsApp is manual setup with Phone Number ID, token, and business name; do not add Embedded Signup. Telegram is also manually configured. Store all account and refresh tokens encrypted, and expose only account labels/status plus safe PASS/FAIL checks. Social OAuth redirects must come from configured HTTPS production callback variables; never fall back to a Replit URL.

Store new X connections as `twitter` for the account UI, then map to the existing `x` publishing identifier at selection/publishing boundaries.

**Why:** The user explicitly chose manual WhatsApp setup and production-only OAuth callbacks. Existing posts and analytics use the `x` platform identifier, so preserving it at publishing boundaries avoids breaking current content behavior.

**How to apply:** Keep manual WhatsApp/Telegram forms separate from OAuth. When changing platform identifiers, preserve encrypted tokens and account ownership, and normalize Twitter only where existing publishing schemas require `x`.
