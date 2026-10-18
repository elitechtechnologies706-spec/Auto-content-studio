---
name: Netlify runtime target
description: The user's deployment target for Auto Content Studio's frontend, APIs, and scheduled work.
---

The user wants all Auto Content Studio functionality to work on Netlify, including API routes and scheduled work. Do not route production API traffic to a Replit-hosted API.

**Why:** the user explicitly selected moving the API into Netlify Functions and said they want everything working on Netlify.

**How to apply:** For Netlify deployment work, use Netlify Functions for request handlers and scheduled functions for periodic jobs. Account for external secret configuration, serverless execution limits, and the Replit-specific media-storage sidecar before claiming full parity.
