---
name: TypeScript 7 API transition
description: Compatibility guidance for migrating legacy JavaScript Compiler API consumers to TypeScript 7.
---

TypeScript 7's root `typescript` package no longer exposes the legacy JavaScript Compiler API. Its newer project interface is available through `typescript/unstable/sync`, and AST utilities are in `typescript/unstable/ast`. The AST package has no standalone parser factory or top-level `forEachChild`; obtain source files from a sync API project and recurse with `node.forEachChild(visitor)`. For source-only transpilation, use an existing transformer such as Vite's esbuild integration rather than recreating removed compiler methods.

**Why:** TypeScript 7 replaces the old in-process compiler API with a `tsgo`-backed project API. Existing source-check scripts and tests that call legacy parser or transpiler methods still need the compatibility package.

**How to apply:** Use only `typescript/unstable/ast` and `typescript/unstable/sync` for source-analysis tooling. Do not restore root-package imports or the TypeScript 6 compatibility alias.

When wrapping `typescript/unstable/sync` for source-only checks, keep the API instance alive for the process and let the package's registered exit cleanup stop its child. Calling `api.close()` from an `exit` handler can race that cleanup and fail with an unexpected-EOF error.

**Why:** The sync API owns a child process and registers its own exit handler before client modules load; closing it later during process exit can attempt a final RPC after that child has already been stopped.

**How to apply:** Do not call `api.close()` from a process `exit` handler. For checks that use physical temporary files, create them under the OS temporary directory, cache identical parses within the process, and remove the files on exit without issuing a late API request.

For analyzing synthetic TypeScript source with the TypeScript 7 API, provide it through the sync API's virtual filesystem and open it as a `.ts` file. Use a new virtual path for each source; reusing one path across snapshots can return a stale parsed tree.

**Why:** The API caches source files across snapshots, and a changed virtual file at the same path did not reliably refresh the AST in the architecture test.

**How to apply:** In tests that analyze source strings, back the API with `fileExists` and `readFile` callbacks, open unique temporary paths, and close prior files as snapshots advance.

When invoking `tsc` with explicit source filenames in a directory containing `tsconfig.json`, TypeScript 7 reports TS5112 unless `--ignoreConfig` is supplied. **Why:** the CLI no longer silently mixes project settings with an explicit file list. **How to apply:** add `--ignoreConfig` to ad hoc file-level checks; keep normal project checks on their configured `tsconfig`.
