---
name: Netlify runtime target
description: The user's deployment target for Auto Content Studio's frontend, APIs, and scheduled work.
---

The user wants Auto Content Studio APIs and scheduled work on Netlify, with Cloudinary authenticated delivery for new private media. Do not route production API traffic to Replit.

Netlify is the sole production runtime; Replit is for code edits. Gemini/Groq, Cloudinary, social OAuth, Stripe, and WhatsApp credentials are optional. When absent, keep the app runnable and show affected integrations as disconnected; Supabase remains the live authentication/data dependency for real workspaces. WhatsApp V1 is limited to optional notifications after publishing and must not publish to Status.

New media should be stored as Cloudinary authenticated assets and served through owner-checked application routes that issue signed delivery URLs. Existing public Cloudinary assets and Replit App Storage files are not automatically made private or migrated.

Netlify's esbuild function bundler re-bundles the ESM API entry as CommonJS; a banner that calls `createRequire(import.meta.url)` becomes `createRequire(undefined)` and crashes every API route. Resolve `createRequire` from an absolute runtime path instead, and verify with a CJS-style function bundle. Disable Pino pretty transport in Lambda/Netlify runtimes; its worker transport can produce intermittent runtime exits.

When the API function uses the v2 `config.path = "/api/*"` binding, remove any legacy forced `/api/*` rewrite to `/.netlify/functions/api/:splat`. The rewrite can bypass the v2 path binding, leaving API calls to return Netlify's static 404 page even when the SPA loads.

Bundle `@google-cloud/storage` into the API server's Netlify build instead of externalizing it: its dependency is installed in the API workspace, not beside the Netlify function, so leaving it external makes the deployed function crash at startup with `ERR_MODULE_NOT_FOUND`.

**Why:** the user explicitly chose Netlify as the production host, Cloudinary authenticated delivery for private media, and optional provider integrations for a shareable V1 demo; live requests exposed an ESM-to-CJS startup failure, intermittent function exits, an obsolete API rewrite that hid the v2 route, and an externalized workspace package missing from Netlify.

**How to apply:** Use Netlify Functions for request handlers and scheduled functions for periodic jobs. Keep runtime bundles compatible with Netlify's CommonJS wrapper and avoid worker-thread log transports in serverless mode. Set Cloudinary credentials in Netlify separately, scope media by authenticated user/client, and account for serverless limits and legacy-media migration before claiming full parity. Verify the deployed asset bundle matches the commit before calling a Netlify build live; an HTTP 200 or healthy API can still accompany a stale frontend deployment.
