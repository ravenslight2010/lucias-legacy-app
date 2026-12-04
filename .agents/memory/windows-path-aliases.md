---
name: Windows path aliases
description: Windows CI can report the same temporary directory using short and long physical paths.
---

Windows hosted runners can return an 8.3 short-name temporary directory while pnpm reports its long-name equivalent. Lexical comparisons can then incorrectly treat a workspace as outside itself.

**Why:** Cross-platform CI exposed this mismatch in both source-identity verification and disposable workspace fixtures; the equivalent Linux checks passed.

**How to apply:** Canonicalize existing physical roots before comparing paths reported by different tools. Preserve rejection of genuinely escaping paths rather than weakening containment checks to accommodate aliases.
