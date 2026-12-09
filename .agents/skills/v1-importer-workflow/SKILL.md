---
name: v1-importer-workflow
description: Use when changing or investigating any V1 workbook importer, parser, review screen, apply path, import history, or importer tests.
---

# V1 importer workflow

Use this guide for the V1 `lucias-legacy-app` repository only. Read
`docs/importer-coverage.md` before changing an importer and keep it aligned with
the tests and user-visible behavior. Do not copy V2/V3 schemas or assume their
import boundaries apply here.

## Trace the complete path

Before editing, identify and follow the relevant path through:

1. File selection and workbook decoding.
2. Parsing, normalization, source-cell evidence, and unresolved rows.
3. Name matching, aliases, and manager review.
4. Explicit apply, server/local persistence, history, and reload behavior.

Make a focused test at the source-of-truth layer first. Add a browser test when
the change affects user review, navigation, apply confirmation, persistence, or
reload behavior. A parser unit test alone does not prove that its UI result is
reviewable or saved.

## Importer safety rules

- Use synthetic fixtures in this public repository. Do not add customer
  workbooks, private workbook snapshots, credentials, or production data to
  source control or CI artifacts.
- Keep ordinary CI independent of paid AI calls. Stub the provider boundary and
  test canonicalization and user review separately.
- Preserve source workbook/sheet/cell information where the importer exposes
  it. Leave uncertain or unsupported values visible; do not silently guess or
  coerce them to zero.
- Keep ambiguous name matches unresolved until the user chooses. Do not learn
  aliases from a preview or a cancelled apply.
- Test re-imports for idempotency and safe correction. A blank or partial source
  must not erase populated saved values unless the user explicitly confirms the
  destructive change.
- Spec parser/prompt contract changes require checking
  `SPEC_PARSE_VERSION` in `artifacts/run-calculator/src/specImport.ts`. Bump it
  when cached parsed results would otherwise be reused under changed semantics.
- Schedule planner imports save dates independently, not atomically. A cancel
  after earlier dates were acknowledged must preserve those saves, report
  canceled/remaining dates as not sent, and never automatically retry an
  unconfirmed write. If changing schedule sync requests or date semantics, use
  `.agents/skills/sync-invariant-check/SKILL.md` too.

## Focused validation

Run the relevant package suite; for shared importer libraries, run its full
package test script:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/spec-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/recipe-guide-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/cheese-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/premix-import test
bash scripts/src/run-project-pnpm.sh --filter @workspace/shipping-import test
```

Schedule parsing and selected client import tests:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator exec vitest run \
  src/runExcel.test.ts src/importTemplates.test.ts src/shippingImport.test.ts \
  src/recipeGuideImport.commit.test.ts src/recipeGuideImportDialog.applyRows.test.tsx
```

The synthetic authenticated browser journey is
`artifacts/run-calculator/e2e/import-gold-apply.spec.ts`, configured by
`artifacts/run-calculator/playwright.import-gold.config.ts`. It needs the
isolated disposable database and browser setup used by GitHub Actions. Never
run destructive browser fixtures against production.

Report exactly which checks ran and which were blocked or skipped. Public
synthetic fixtures do not qualify private customer workbooks; see
`docs/importer-coverage.md` for that boundary.
