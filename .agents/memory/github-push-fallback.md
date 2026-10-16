---
name: GitHub push fallback
description: Publishing code when the workspace Git CLI cannot authenticate.
---

When Git push fails despite an attached GitHub source-control connection, an authorized GitHub App connection can publish a tree, commit, and branch ref through the GitHub API. Verify `main` still points to the commit's parent before advancing it. The API-generated commit SHA may differ from the local commit SHA even when the trees match, so do not assume local refs are synchronized.

**Why:** In this workspace, shell Git authentication remained rejected after the GitHub connection reported healthy; the API path published the exact code tree but created a different commit hash.

**How to apply:** Verify the remote parent and resulting tree, report the remote SHA, and reconcile local refs before attempting later pushes.
