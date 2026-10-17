---
name: Free support AI
description: Provider and fallback policy for the customer-support assistant.
---

Customer-support AI must use a free-tier provider only. Do not fall back to paid OpenAI for support. If no free provider is connected or it is unavailable, show an honest unavailable state and keep the WhatsApp handoff available.

**Why:** the user chose free-to-use AI after being told the existing OpenAI integration can spend workspace credits.

**How to apply:** keep support provider selection separate from other AI features, and do not enable paid fallbacks without a new explicit choice.
