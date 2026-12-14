# V1/V2 tests in the legacy repository

Target: **ravenslight2010/lucias-legacy-app**, not either similarly named
production application. This supplements the earlier 82-declaration transfer
audit; it compares the actual V1/V2 reference repository instead.

## Source and scope

The [machine-readable inventory](v1-v2-test-inventory.json) records **521
JavaScript/TypeScript, SQL and shell app test files** from
[Replit-v2-main at the pinned revision](https://github.com/ravenslight2010/Replit-v2-main/tree/b28f1264fa27b28013aca1f8339836908650bd8e).
That includes **456 V1 files** and **65 V2 files**. The latter includes four
integration/browser programs whose names do not end in `.test.mjs`.

Each record has a source permalink, SHA-256, disposition, explanation, and
legacy executable evidence where applicable. The destination comparison is
pinned to main before this transfer; future agent changes do not silently
rewrite the historical comparison.

Temporary V3 checkouts, screenshots, helper fixtures, generated assets,
Python platform-tool benchmarks and private workbooks are excluded. These are
**file counts, not passing test counts**.

| Disposition | Files | Meaning |
| --- | ---: | --- |
| Retained, identical | 186 | Already present byte-for-byte; not duplicated |
| Retained, version differs | 227 | Same-path native suite exists, but assertions/implementation may differ |
| Adapted V2 scenarios | 3 | Specific compatible scenarios executed against actual V1 code |
| Restored/adapted V1 suites | 3 | Retained recipe builder and two useful omitted tooling suites |
| V1 features explicitly retired upstream | 27 | Verified removal commits precede the archive baseline |
| V1 tooling/private-input dependencies | 10 | Legitimate candidates requiring omitted infrastructure; not passing or inherently invalid |
| Different reference lineage | 3 | Feature/tool absent from the archive's actual pinned baseline |
| V2 architecture-specific | 62 | Requires V2-only schema, commands, workers, setup model or offline policy |

The original blanket classification of 43 missing V1 files was corrected after
[individual historical investigation](v1-missing-test-review.md).
The archive is pinned to `Production-run-calculator`'s V1 baseline, not to the
different `Replit-v2-main` reference lineage used for the initial inventory.

**Presence is not equivalence.** For changed native files, static source test
titles absent from the same target file are listed for inspection. Renamed
tests, dynamic declarations, changed nested contexts and different assertions
cannot be evaluated from title matching. This report does not certify that
all assertions in the 227 changed suites are interchangeable, nor mark
untransferred tests as passed.

## Executable additions

### V2 mix planning → V1's real shared planner

[`lib/mixes/src/v2ScenarioTransfer.test.ts`](../../lib/mixes/src/v2ScenarioTransfer.test.ts):

1. Inclusive make-day boundaries over daylight saving, without input mutation.
2. Repeated product runs aggregate before subtracting already-prepared pounds.
3. Excess prepared stock cannot create negative remaining pounds or batches.
4. Disabled recipes and unrelated products do not create invented links.
5. Missing amounts stay flagged, and absent batch size does not invent batches.

These preserve V1's actual ounce-to-pound calculation, 15% loss, 20lb startup,
name-based recipe matching and fractional batch calculation. They do **not**
pretend V1 has V2's stock-unit ledger, frozen active setup or prep-output mapping.

### V2 die selection → V1's real resolver

[`artifacts/run-calculator/src/v2DieScenarioTransfer.test.ts`](../../artifacts/run-calculator/src/v2DieScenarioTransfer.test.ts):

1. Manager defaults fill missing values, preserve operator edits and do not
   mutate the saved snapshot.
2. An explicit switch replaces recognized defaults but preserves custom values.
3. Unknown dies do not invent defaults; explicit station zeroes are preserved.

V1 has field-specific zero sentinels. V2's universal reviewed-zero rule and
unknown-die clearing expectations must not overwrite V1 behavior.

### Importer scale already transferred

The earlier synthetic **51-sheet premix** regression in
[`lib/premix-import/src/index.test.ts`](../../lib/premix-import/src/index.test.ts)
already covers distinct recipes, exact native quantities, source cells and
immutable input. The inventory links that existing executable test rather
than duplicating it or publishing private customer workbooks.

## Existing V1 coverage remains

The 413 retained native files include importer/sanitizer/linking tests,
profile and recipe setup, planning/math, inventory, API/auth/roles, sync,
database integration, browser lifecycle, PWA, accessibility and operational
tests. Their normal package and browser discovery remains in place.

The 43 initially missing source files were investigated individually against
the archive's actual upstream baseline and initial snapshot, not dismissed on
missing imports. Three suites were restored or adapted: six retained recipe
builder cases, nine parse-version guard cases, and two recovery-audit cases.
The other 40 have individual source/history evidence and explicit limitations.
Ten require omitted infrastructure or private inputs; their tests are **not**
declared inherently incompatible or counted as passing.

V2 SQL and API suites cannot run against V1's unrelated tables, Express routes
and synchronization model. Similarly, V1 intentionally queues offline edits;
V2's read-only-offline tests would enforce the wrong product behavior.

## Automatic GitHub checks

No self-hosted runner or new credentials are required:

- Existing Linux/Windows library discovery runs the new mix-planning suite.
- Existing Linux/Windows web unit discovery runs the new die-default suite.
- `pnpm test` runs `test:transfer-audit`, including the new inventory integrity
  tests alongside the earlier transfer audit.
- Integrity checks reject missing/duplicate/unsafe entries, invalid source
  identities/hashes, absent executable references and disconnected CI wiring.

Verification also exposed a pre-existing mismatch after the API-load workflow
was added to main: the result evaluator still required only four gates.
The evaluator now requires all five, and its test compares the declared
workflow dependencies with that required set. The API-load reusable workflow
no longer separately triggers duplicate automatic runs; the readiness
orchestrator still runs it for every PR and main push.

Focused local commands:

```sh
pnpm run test:transfer-audit
pnpm --filter @workspace/mixes exec vitest run src/v2ScenarioTransfer.test.ts
pnpm --filter @workspace/run-calculator exec vitest run src/v2DieScenarioTransfer.test.ts
node scripts/src/v1-v2-test-inventory.mjs
```

Regenerate only when deliberately redoing the source comparison:

```sh
node scripts/src/v1-v2-test-inventory.mjs --capture /path/to/Replit-v2-main
```

The source checkout must contain the pinned Git objects. Generation reads
tracked source at that revision, not the working tree or workspace secrets.
It uses batched Git reads so historical repository size does not cause hundreds
of process launches.

## What this does not certify

Passing these additions is not a complete main-branch green result, production
GO decision, private workbook qualification, or physical-device test. Read
the current GitHub run for the submitted revision. Do not disable existing
checks, change V1 semantics, or copy production modules just to inflate a
transfer count.
