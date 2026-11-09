---
name: Free support AI
description: Provider and fallback policy for the customer-support assistant.
---

Customer-support AI must use a free-tier provider only. Do not fall back to paid OpenAI for support. If no free provider is connected or it is unavailable, show an honest unavailable state and keep the WhatsApp handoff available.

**Provider maintenance:** Check Groq's official model list and free-tier eligibility before changing the model. Groq retired `llama-3.1-8b-instant` for free/developer usage on 2026-08-16 and recommends `openai/gpt-oss-20b`.

**Why:** the user chose free-to-use AI after being told the existing OpenAI integration can spend workspace credits.

**How to apply:** keep support provider selection separate from other AI features, test the active free-tier model with a short request, and do not enable paid fallbacks without a new explicit choice.

Support conversations may be saved. Each client can read only their own thread; global inbox access is restricted to server-side allowlisted admins. Do not hardcode admin emails or trust workspace headers for admin access.

**Why:** the user explicitly requested persistent support chats with client-only visibility and an admin-only inbox.

**How to apply:** scope client read/write routes to the authenticated account, enforce the email allowlist on every global admin route, and never include AI/provider credentials in inbox responses.

For the support popup, preserve local history as the fallback: save each message to browser storage immediately, then sync to Supabase only when signed in. If storage or the network fails, keep composing available, show no red load error, and acknowledge local-only messages with a 24-hour support reply.

**Why:** the user requires support to remain usable without login or connectivity, with local persistence instead of a blocking error.

**How to apply:** hydrate local history first, bound remote history requests to three seconds, merge without dropping unsynced messages, and retry pending messages when connectivity returns.
