---
name: sync-invariant-check
description: >-
  Use when changing client/server synchronization defaults, blank-run
  protection, canonical sync payloads, or tests that compare sync invariants.
---

# Sync invariant checks

Use this guide for V1 calculator sync contracts that must remain aligned across
the browser, API, and shared packages. Start with the invariant named by the
test; do not turn a failed check into a looser expectation without confirming
the intended contract.

## Blank-run template contract

`artifacts/run-calculator/src/blankRunValueSync.test.ts` guards the relationship
between `DEFAULT_VALUES` in `artifacts/run-calculator/src/types.ts` and
`CURRENT_BLANK_RUN_VALUE` in
`artifacts/api-server/src/lib/protectRunValues.ts`. The server uses exact
key/value equality to recognize blank runs before protecting populated values.
A missing field or drifted default can therefore weaken empty-over-populated
protection.

When a default changes:

1. Confirm whether the client default or the server's blank-run contract is
   intended to change; update both when they represent the same current shape.
2. Keep `LEGACY_BLANK_RUN_VALUE` compatibility-only. Do not make it mirror
   current defaults unless the compatibility contract itself changes.
3. Preserve shared factory constants and normalization rules. The test checks
   the baseline consumers, timing defaults, and the allowed zero-or-default
   machine-time fields.
4. Keep values in `CURRENT_BLANK_RUN_VALUE` as supported literals. The source
   guard intentionally reports expressions it cannot resolve instead of
   silently treating them as equal.
5. Read the failure detail and update only the relevant invariant; do not
   change application behavior as part of a documentation-only investigation.

## Focused verification

Run the focused source guard from the repository root:

```sh
bash scripts/src/run-project-pnpm.sh \
  --filter @workspace/run-calculator exec vitest run src/blankRunValueSync.test.ts
```

If the change also alters runtime sync behavior, run the owning client/API
tests and follow `artifacts/run-calculator/e2e/README.md` for any browser or
database-backed verification. Database-writing browser tests require an
isolated disposable database; a preview URL or `REPLIT_DEV_DOMAIN` is not proof
that the target database is safe.
