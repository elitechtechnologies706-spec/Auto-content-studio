---
name: Free support AI
description: Provider and fallback policy for the customer-support assistant.
---

Customer-support AI must use a free-tier provider only. Do not fall back to paid OpenAI for support. If no free provider is connected or it is unavailable, show an honest unavailable state and keep the WhatsApp handoff available.

**Provider maintenance:** Check Groq's official model list and free-tier eligibility before changing the model. Groq retired `llama-3.1-8b-instant` for free/developer usage on 2026-08-16 and recommends `openai/gpt-oss-20b`.

**Why:** the user chose free-to-use AI after being told the existing OpenAI integration can spend workspace credits.

**How to apply:** keep support provider selection separate from other AI features, test the active free-tier model with a short request, and do not enable paid fallbacks without a new explicit choice.
