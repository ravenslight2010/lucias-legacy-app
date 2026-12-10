---
name: TypeScript 7 API transition
description: Compatibility guidance for migrating legacy JavaScript Compiler API consumers to TypeScript 7.
---

TypeScript 7's root `typescript` package no longer exposes the legacy JavaScript Compiler API. Its newer project interface is available through `typescript/unstable/sync`, and AST utilities are in `typescript/unstable/ast`.

**Why:** TypeScript 7 replaces the old in-process compiler API with a `tsgo`-backed project API. Existing source-check scripts and tests that call legacy parser or transpiler methods still need the compatibility package.

**How to apply:** Migrate and verify every legacy compiler-API consumer before removing the workspace TypeScript 6 alias. Converting a single diagnostics test does not make the package unused.

When invoking `tsc` with explicit source filenames in a directory containing `tsconfig.json`, TypeScript 7 reports TS5112 unless `--ignoreConfig` is supplied. **Why:** the CLI no longer silently mixes project settings with an explicit file list. **How to apply:** add `--ignoreConfig` to ad hoc file-level checks; keep normal project checks on their configured `tsconfig`.
