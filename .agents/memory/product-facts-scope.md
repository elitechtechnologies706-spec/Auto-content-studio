---
name: Client-scoped product facts
description: Keep prices and product details attached to the business they describe.
---

Product facts used to generate content must be scoped to the matching client workspace, or to the main business profile when no client is selected. Never mix one client's product facts into another client's content.

**Why:** one account can manage multiple businesses, and using a different client's price or product claim can mislead customers.

**How to apply:** require a workspace assignment for client-specific product records, verify that client belongs to the authenticated user, and query only the exact client scope during generation.
