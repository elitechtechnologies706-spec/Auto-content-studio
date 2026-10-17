---
name: Sales-led captions
description: The required sales intent and factual guardrails for generated social captions.
---

Captions must be sales-led: focus on a verified customer benefit and include a clear, natural next step toward an inquiry or purchase. Use only facts supplied by the business profile, saved brand information, topic, or analyzed media. Never invent prices, discounts, stock, guarantees, testimonials, products, or urgency. Keep WhatsApp details out of caption text; the separate Chat on WhatsApp button is the contact path.

Each post's Chat on WhatsApp link must prefill `Hello! I'm interested in this post:` followed by that exact post's sanitized caption, including legacy posts and the live edited caption in the preview. The customer must tap Send in WhatsApp.

**Why:** The user explicitly requires sales-based captions and an enquiry prefill tied to the exact post, and has separately said not to invent prices or display WhatsApp phone numbers in generated copy.

**How to apply:** Use these constraints in caption prompts, deterministic fallbacks, WhatsApp link generation, and any future caption quality checks or optimization.
