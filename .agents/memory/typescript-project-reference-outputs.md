---
name: TypeScript project-reference outputs
description: Diagnose missing exports reported by dependent workspace typechecks.
---

When a dependent TypeScript check reports that a workspace package lacks an export that is present in its source, inspect the resolved declaration output before changing the source. Rebuild the owning project-reference package, then rerun the dependent typecheck.

**Why:** A frozen dependency install can leave generated declaration files behind, and a dependent package's typecheck may not build every referenced workspace package first.

**How to apply:** Compare the package's source entry point with its generated declarations. If the declarations lag, run `tsc -b <package-tsconfig> --force`, then rerun the consumer's typecheck.
