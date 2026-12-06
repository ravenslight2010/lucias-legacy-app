---
name: TypeScript 7 API transition
description: Compatibility guidance for migrating legacy JavaScript Compiler API consumers to TypeScript 7.
---

TypeScript 7's root `typescript` package no longer exposes the legacy JavaScript Compiler API. Its newer project interface is available through `typescript/unstable/sync`, and AST utilities are in `typescript/unstable/ast`. The AST package has no standalone parser factory or top-level `forEachChild`; obtain source files from a sync API project and recurse with `node.forEachChild(visitor)`. For source-only transpilation, use an existing transformer such as Vite's esbuild integration rather than recreating removed compiler methods.

**Why:** TypeScript 7 replaces the old in-process compiler API with a `tsgo`-backed project API. Existing source-check scripts and tests that call legacy parser or transpiler methods still need the compatibility package.

**How to apply:** Migrate and verify every legacy compiler-API consumer before removing the workspace TypeScript 6 alias. Converting a single diagnostics test does not make the package unused.

When wrapping `typescript/unstable/sync` for source-only checks, keep the API instance alive for the process and let the package's registered exit cleanup stop its child. Calling `api.close()` from an `exit` handler can race that cleanup and fail with an unexpected-EOF error.

**Why:** The sync API owns a child process and registers its own exit handler before client modules load; closing it later during process exit can attempt a final RPC after that child has already been stopped.

**How to apply:** Create short-lived source files under the OS temporary directory, cache identical parses within the process, and remove temporary files on exit without issuing a late API request.
