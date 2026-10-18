---
name: Netlify runtime target
description: The user's deployment target for Auto Content Studio's frontend, APIs, and scheduled work.
---

The user wants Auto Content Studio APIs and scheduled work on Netlify, with Cloudinary authenticated delivery for new private media. Do not route production API traffic to Replit.

New media should be stored as Cloudinary authenticated assets and served through owner-checked application routes that issue signed delivery URLs. Existing public Cloudinary assets and Replit App Storage files are not automatically made private or migrated.

Netlify's esbuild function bundler re-bundles the ESM API entry as CommonJS; a banner that calls `createRequire(import.meta.url)` becomes `createRequire(undefined)` and crashes every API route. Resolve `createRequire` from an absolute runtime path instead, and verify with a CJS-style function bundle. Disable Pino pretty transport in Lambda/Netlify runtimes; its worker transport can produce intermittent runtime exits.

**Why:** the user explicitly chose Netlify Functions for the API and Cloudinary authenticated delivery for private media; live requests exposed both an ESM-to-CJS startup failure and intermittent function exits.

**How to apply:** Use Netlify Functions for request handlers and scheduled functions for periodic jobs. Keep runtime bundles compatible with Netlify's CommonJS wrapper and avoid worker-thread log transports in serverless mode. Set Cloudinary credentials in Netlify separately, scope media by authenticated user/client, and account for serverless limits and legacy-media migration before claiming full parity.
