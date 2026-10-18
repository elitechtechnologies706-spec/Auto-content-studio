---
name: Netlify runtime target
description: The user's deployment target for Auto Content Studio's frontend, APIs, and scheduled work.
---

The user wants Auto Content Studio APIs and scheduled work on Netlify, with Cloudinary authenticated delivery for new private media. Do not route production API traffic to Replit.

New media should be stored as Cloudinary authenticated assets and served through owner-checked application routes that issue signed delivery URLs. Existing public Cloudinary assets and Replit App Storage files are not automatically made private or migrated.

**Why:** the user explicitly chose Netlify Functions for the API and Cloudinary authenticated delivery for private media; silently changing legacy asset access could break existing posts.

**How to apply:** Use Netlify Functions for request handlers and scheduled functions for periodic jobs. Set Cloudinary credentials in Netlify separately, scope media by authenticated user/client, and account for serverless execution limits and legacy-media migration before claiming full parity.
