---
name: Content table mapping
description: Why content generation reuses the existing Supabase identity and content tables.
---

For this product, store client identity in `users`, Brand Brain data in `brand_profiles`, posts in `content_pieces`, and analytics in `analytics`. Add `content_plans` only when no equivalent plan table exists. Do not create parallel `clients`, `brand_brain`, or `posts` tables unless the user explicitly asks for those physical tables and the existing schema is reconciled first.

**Why:** The existing normalized tables already carry user ownership and support the current dashboard. Duplicating them could split records and weaken isolation.

**How to apply:** Inspect the live Supabase schema before adding tables; extend or reuse these tables and preserve `user_id` scoping.
