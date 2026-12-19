---
name: Windows TypeScript virtual files
description: Custom TypeScript filesystem maps can miss virtual source paths after Windows path normalization.
---

TypeScript API virtual-file paths on Windows can differ from custom filesystem map keys by case or slash style. Tests may pass on Linux while the TypeScript project reports an opened virtual source as missing, even when it sits under the project root.

**Why:** Windows CI missed synthetic TypeScript sources until map insertion, filesystem callbacks, and source-file lookups used consistent normalized path keys.

**How to apply:** Normalize absolute paths at both insertion and lookup on Windows, use only the supported TypeScript Program APIs, and verify the full Windows suite plus package typecheck.
