# Individual review of the 43 missing V1 test files

Archive provenance: [the actual upstream V1 baseline](https://github.com/ravenslight2010/Production-run-calculator/tree/5ef8ce1a9bfd181c0e48fa2ae214ee5e863d1e7e); standalone initial snapshot `587267735cf9f541b1ebd1513d8c68253163128a`.

The earlier comparison used a different reference branch, not the archive's exact V1 lineage. Missing imports alone were not sufficient evidence for the earlier blanket classification.

## Outcome

- **3 source suites restored/adapted**: retained shared recipe context, parse-version guard, and recovery audit.
- **27 suites explicitly retired upstream before the archive baseline**: each has its actual deletion commit below.
- **10 depend on omitted tooling/private inputs**: still legitimate candidates if that infrastructure is deliberately restored; not passing tests and not declared inherently incompatible.
- **3 belong to a different reference lineage**: no matching feature/tool exists in the pinned V1 baseline or initial archive.

The recovered audit reports 3 PASS and 40 DIFFERENT, not 43 passing suites. DIFFERENT records an explicit scope/lineage omission; it does not certify equivalent runtime coverage. No retired runtime feature, private workbook, production data or upstream deployment policy was restored.

Automatic GitHub repository checks execute both recovered tool suites; web unit discovery executes the six restored recipe-context cases. The parse-version guard can be invoked explicitly with two Git revisions; this transfer does not silently add a new PR policy.

## artifacts/api-server/src/routes/ai.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/ai.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiAsk.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiAsk.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiAsk.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiAsk.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiCommand.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiCommand.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiCostLimit.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiCostLimit.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiFillMissing.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiFillMissing.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/d063403b84ce8f6d5efe734b7a006b39d4a929c9).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiForecast.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiForecast.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiForecast.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiForecast.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiForecastVerify.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiForecastVerify.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiMixAssistant.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiMixAssistant.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiMixAssistant.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiMixAssistant.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiOptimize.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiOptimize.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiProactive.integration.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiProactive.integration.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiProactive.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiProactive.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiRecipeAssistant.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiRecipeAssistant.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiRecipeAssistant.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiRecipeAssistant.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiStream.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiStream.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiSuggestMerges.integration.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiSuggestMerges.integration.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/d063403b84ce8f6d5efe734b7a006b39d4a929c9).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/aiSuggestMerges.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/aiSuggestMerges.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/d063403b84ce8f6d5efe734b7a006b39d4a929c9).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/forecastAccuracy.route.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/forecastAccuracy.route.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/forecastAccuracy.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/forecastAccuracy.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/api-server/src/routes/incidentsRecurrence.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/api-server/src/routes/incidentsRecurrence.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/cf3fc5d6ecb4c753d2bd0242fdc40e5e3b45c19c).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/run-calculator/src/aiOptimize.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/aiOptimize.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/run-calculator/src/aiReview.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/aiReview.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/d063403b84ce8f6d5efe734b7a006b39d4a929c9).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/run-calculator/src/components/ProactiveAlertBanner.test.tsx

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/components/ProactiveAlertBanner.test.tsx).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/run-calculator/src/formResolver.test.tsx

**different-source-lineage** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/formResolver.test.tsx).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.

Neither the resolver nor its tests exists at the archive's pinned upstream baseline or initial snapshot. The supplied reference branch has a separate formResolver implementation. Restoring it would change current form validation, not recover a dropped archive test. This is a lineage difference, not proof the test is invalid.

## artifacts/run-calculator/src/recipeAssistApply.test.tsx

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/recipeAssistApply.test.tsx).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## artifacts/run-calculator/src/recipeAssistContext.test.ts

**restored-v1-tests** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/recipeAssistContext.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

The old assistant UI and tests were retired together, but buildRecipeAssistContext remains. The archived shared implementation is byte-identical to the pinned upstream baseline. Restored all six source cases without reviving the assistant UI.

Recovered evidence: `artifacts/run-calculator/src/recipeAssistContext.test.ts`, `lib/recipe-apply/src/index.ts`.

## artifacts/run-calculator/src/voiceCommandDispatch.test.ts

**retired-v1-feature** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/artifacts/run-calculator/src/voiceCommandDispatch.test.ts).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.
Upstream history: [explicit removal](https://github.com/ravenslight2010/Production-run-calculator/commit/c1a3ccba702b93893aae7e6d2425fedd14a82041).

Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer.

## lib/api-spec/check-generated.test.sh

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/lib/api-spec/check-generated.test.sh).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Tests isolated Orval regeneration, including concurrent runs and stale-output failure. The archive omitted lib/api-spec, its OpenAPI/toolchain configuration and package, while retaining generated consumers. Restoring generator coverage requires that complete compatible toolchain, not just this shell file.

## lib/corpus-harness/src/corpus.test.ts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/lib/corpus-harness/src/corpus.test.ts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Tests real customer source-library files and snapshots. SOURCE.md and README explicitly exclude customer workbooks and bundled reconciliation evidence. Existing synthetic parser tests remain valid, but they are not a replacement for private-corpus qualification.

## scripts/src/capability-catalog.test.mjs

**different-source-lineage** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/capability-catalog.test.mjs).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.

This cross-version feature-catalog generator is in the reference branch, not the pinned V1 baseline or archive. Its catalog inputs and generator are absent; it is not a runtime V1 regression suite.

## scripts/src/check-model-version-bump.test.sh

**restored-v1-tests** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/check-model-version-bump.test.sh).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

The archive omitted the script package, not an obsolete importer requirement. Adapted the four original shell acceptance cases to a Node guard that reads the actual shared SPEC_IMPORT_PARSE_VERSION alias. Added primary/backup model, comment, literal-version, unreadable-version and bad-revision cases. Its tests run automatically; invoking the guard on a proposed code diff remains explicit.

Recovered evidence: `scripts/src/check-model-version-bump.test.mjs`, `scripts/src/check-model-version-bump.mjs`.

## scripts/src/check-shell-inventory.test.sh

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/check-shell-inventory.test.sh).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Tests the upstream scripts/package.json shellcheck inventory. That package and guard were omitted from the archive. This is a restorable tooling candidate, not an unsupported V1 runtime feature; it requires defining the archive's own maintained shell inventory.

## scripts/src/check-workflows.test.sh

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/check-workflows.test.sh).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Tests upstream actionlint pins, release workflows and .replit workflow topology absent from the standalone archive. The legacy repository has native ci-workflows tests for its actual five-gate topology. Copying upstream configuration expectations would enforce the wrong pipelines.

## scripts/src/compare-source-audit.test.mts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/compare-source-audit.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Combines synthetic parser assertions with actual source-library workbooks and retained source-comparison report contracts. The comparison/capture tool and evidence are omitted from this public archive. Synthetic importer suites remain; this exact source-audit test needs separately scoped tooling/private inputs.

## scripts/src/push-main.test.sh

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/push-main.test.sh).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Tests the upstream direct-to-main commit/signature/push wrapper. The wrapper and its policy configuration are absent from the archive. Installing it would add a new delivery path, not merely archive test coverage; this transfer continues to use a PR.

## scripts/src/recovery-audit.test.mts

**restored-v1-tests** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/recovery-audit.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

A portable omitted V1 tool and its pass/missing/intentional-difference assertions were recovered. Added explicit Node test registration, duplicate-id and repository-path checks. It now audits this exact reviewed candidate manifest, not the upstream app's unrelated feature manifest.

Recovered evidence: `scripts/src/recovery-audit.test.mts`, `scripts/src/recovery-audit.mts`.

## scripts/src/release-concurrency-stress.test.mts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/release-concurrency-stress.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Requires the omitted release-check runner, capacity calibration and multi-process stage protocol. The archive's actual disposable workload and CI job tests are retained. Restoring the original test requires the release-runner subsystem.

## scripts/src/release-evidence.test.mts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/release-evidence.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Requires the omitted release-check stage runner and V2 browser-failure helper. The archive explicitly excludes V2. These source report-format assertions cannot execute by copying the test alone; the legacy readiness evaluator has its own coverage.

## scripts/src/release-resume.integration.test.mts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/release-resume.integration.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Executes the omitted release-check runner, checkpoints, shard budgets and resume artifacts in child processes. It needs the complete upstream release-stage contract. The legacy five-workflow readiness gate is a different, independently tested implementation.

## scripts/src/skill-catalog.test.mts

**requires-omitted-tooling** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/skill-catalog.test.mts).

Pinned upstream baseline: **present**. Initial archive snapshot: **absent**.

Requires the omitted upstream skill-catalog scanner and platform skill-root conventions. It checks agent tooling, not V1 app behavior. Restoring it requires defining this standalone repository's own skill roots and policy.

## scripts/src/v2-artifact-release-check.test.mjs

**different-source-lineage** — [reference test](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/scripts/src/v2-artifact-release-check.test.mjs).

Pinned upstream baseline: **absent**. Initial archive snapshot: **absent**.

Tests the V2 artifact publishing gate. It is absent from the pinned V1 baseline and archive; bringing it back requires V2 manifests/build outputs expressly outside this V1-only repository.

## Reproduce

```sh
pnpm run test:transfer-audit
pnpm run audit:recovery -- --json
node scripts/src/v1-missing-test-review.mjs
node scripts/src/check-model-version-bump.mjs BASE_REV TARGET_REV
```

Regeneration requires the reviewed upstream Git objects: `node scripts/src/v1-missing-test-review.mjs --capture /path/to/reference-checkout`, then regenerate the V1/V2 inventory. It reads source and Git metadata only.
