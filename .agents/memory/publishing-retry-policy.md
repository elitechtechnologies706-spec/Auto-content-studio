---
name: Publishing retry policy
description: Safe retry behavior when a platform may have accepted a scheduled post before the worker stopped.
---

Treat scheduled publishing as at-most-once when the platform's acceptance is uncertain. Do not automatically resend a job left processing or marked failed: a remote post may already exist even if the app did not record its response. A retry should require a deliberate, user-visible path that can account for destinations already known to have succeeded.

**Why:** Social platforms do not share one idempotency mechanism, so a network interruption between remote acceptance and local persistence can otherwise create duplicate posts.

**How to apply:** When changing scheduler claim, retry, or recovery behavior, preserve one active attempt per business and content piece, and avoid requeueing ambiguous attempts automatically.
