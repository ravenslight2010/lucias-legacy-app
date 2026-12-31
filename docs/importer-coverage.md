# V1 importer coverage and limits

This guide maps each supported V1 import path from parsing through review and
application to its automated evidence. V1 uses dedicated importers; test results
from the V2 or V3 repositories do not establish coverage here.

## Import coverage

| Import family | Parsing and matching | Review and application | Automated evidence |
| --- | --- | --- | --- |
| Spec sheets and recipe blocks | Deterministic exported layouts and Lucia-style sheets; optional AI parsing for unsupported layouts; source-cell attribution, recipe linking, aliasing, chunk merge, and re-import behavior | Manager review, explicit Apply, import history, guarded correction/undo paths | `lib/spec-import/src/deterministicWorkbook.test.ts`, the other `lib/spec-import/src/*.test.ts` suites, `artifacts/run-calculator/src/specImport*.test.ts`, `SpecImportDialog.*.test.tsx`, `photo-spec-import.spec.ts`, and `task3494-audited-import.spec.ts` |
| Dough and sauce recipe guides | Worksheet guide parsing, flavor scope, exact/unique name matching, and ambiguous-match refusal | Review unresolved brands/recipes and apply accepted profile links | `lib/recipe-guide-import/src/recipeGuideImport.test.ts`, `artifacts/run-calculator/src/recipeGuideImport.commit.test.ts`, and `recipeGuideImportDialog.applyRows.test.tsx` |
| Cheese recipes | Deterministic workbook parsing, ingredient rows, flavor assignments, aliases, and merge/re-import behavior | Review recipes and destructive changes before applying | `lib/cheese-import/src/index.test.ts`, cheese import and dialog tests under `artifacts/run-calculator/src/` |
| Premix recipes | Workbook parsing, ingredient normalization, brand-aware matching, re-import merges, and stable identity | Per-mix review and explicit apply; freezer-pull updates use the existing commit path | `lib/premix-import/src/index.test.ts`, premix dialog/commit tests under `artifacts/run-calculator/src/` |
| Shipping guides | Deterministic workbook parsing and omission of unsupported or unknown values rather than guessing | Accepted settings are applied to the selected profile; empty patches are ignored | `lib/shipping-import/src/index.test.ts`, `artifacts/run-calculator/src/shippingImport.test.ts`, and template tests |
| Production schedules | Flat run sheets and dated, multi-sheet schedule planners; date filtering, row errors, source citations, and already-run deduplication | User matches brands/flavors, reviews each date's changes, and applies dates independently; importing into an open editor loads the selected date's baseline without replacing the draft, while today-save deletion only applies to runs the editor displayed | `artifacts/run-calculator/src/runExcel.test.ts`, `importTemplates.test.ts`, `artifacts/run-calculator/src/scheduleEditorReconciliation.test.ts`, and `artifacts/run-calculator/src/pages/homeDeferredActions.schedule.test.ts` for body-timeout handling, destination safety, and peer-run preservation |

The package-level importer suites run in the automatic workspace CI. The
authenticated synthetic review/apply journeys run in the automatic Playwright
workflow's importer lanes. `readiness.yml` aggregates those workflow results;
inspect the individual job reports for the tests that actually ran.

The V1 re-import regressions use generated `.xlsx` workbooks built from
deterministic rows. They cover spec alias merges, cheese blend de-duplication,
blend-name aliasing, and dough/sauce/cheese/premix merge and rename behavior.
`artifacts/run-calculator/src/workbookPreparationAudit.test.ts` also runs
synthetic workbooks through the web preparation boundary in ordinary CI to
check row/column ranges, total cell count, worksheet count, file size, and
canonical-value safeguards without customer files or AI calls.

The opt-in source-bound audit in that test reads the private-corpus evidence
only when `WORKBOOK_AUDIT=1` is explicitly set. That separately authorized,
source-specific qualification is not part of the automated regression result
and must not be reported as automated coverage. No committed test reads from
`attached_assets/source-library` or requires a customer workbook.

## Boundaries to preserve

- Keep test workbooks synthetic and purpose-built. The public archive excludes
  customer workbooks and the private corpus; do not commit or publish them.
- Synthetic fixtures verify known layouts and regression cases. They do not
  certify every real customer workbook or replace separately authorized private
  corpus qualification.
- AI-backed imports must remain testable without paid provider calls. Stub or
  intercept model boundaries and verify deterministic sanitization, unresolved
  rows, and review behavior.
- Ambiguous matches and unsupported source cells must remain visible for review;
  do not silently guess, discard, or turn an unknown amount into zero.
- Schedule imports are not one atomic multi-day write. Each date is reviewed
  and saved independently. A later cancellation preserves earlier confirmed
  dates and must report cancelled/remaining dates as not sent. Never retry an
  unconfirmed date automatically.
- Schedule import persistence uses the established sync API. If changing that
  write path, follow the sync-invariant checklist as well as these importer
  checks.

## Focused local checks

Run package suites through the repository's pinned package-manager helper:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/spec-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/recipe-guide-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/cheese-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/premix-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/shipping-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator exec vitest run \
  src/runExcel.test.ts src/importTemplates.test.ts src/shippingImport.test.ts \
  src/recipeGuideImport.commit.test.ts src/recipeGuideImportDialog.applyRows.test.tsx
```

PostgreSQL/browser environment configured by GitHub Actions; never point its
destructive fixtures at production.

When changing the spec parse prompt or parser contract, also review and bump
`SPEC_PARSE_VERSION` in `artifacts/run-calculator/src/specImport.ts` as needed.
Do not claim the private workbook corpus or real-AI qualification ran unless
the corresponding private, approved job actually ran.
