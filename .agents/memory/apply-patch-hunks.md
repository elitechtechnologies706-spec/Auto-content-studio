---
name: Patch hunk positioning
description: Safe use of V4A context markers for workspace edits.
---

Treat `@@ context` text as a search anchor, not a line to repeat in the replacement. Prefer one compact hunk per change and keep multiple hunks in file order.

**Why:** Repeating an anchor in the changed lines or overlapping nearby hunks caused patch application failures during a multi-file feature update.

**How to apply:** Anchor on the preceding stable line, then modify only the following lines. Split changes into separate calls when their locations overlap or their order is unclear.
