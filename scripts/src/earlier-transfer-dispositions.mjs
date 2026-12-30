// Human-reviewed boundary decisions. Keep architecture differences explicit:
// references to native V1 evidence do not mean the other app's CAS/receipt,
// generic source-plan, inventory-ledger or zero-is-deliberate contracts exist.
const evidence = (path, title) => ({ path, title });
const browser = (title) => evidence("artifacts/run-calculator/e2e/release-webkit-smoke.spec.ts", title);
const ready = (title) => evidence("scripts/src/automated-readiness.test.mjs", title);
const guards = (title) => evidence("scripts/src/legacy-ci-guards.test.mjs", title);
const result = (status, reason, entries = []) => ({ status, reason, evidence: entries });
const incompatible = (reason) => result("not-applicable", reason);

export function disposition(file, title) {
  if (file === "test/browser/responsive-surfaces.spec.mjs") return result("ported",
    "Ported the six widths and named-control/outer-overflow assertions to V1's six real station tabs. Catalog, Imports, History, Account and Specs are not equivalent standalone V1 workspaces; their native dialogs retain existing accessibility coverage.",
    [browser("earlier transfer: station workspaces fit six widths and expose named controls")]);
  if (file === "test/browser/accessibility-smoke.spec.mjs") return result("ported",
    title.startsWith("account")
      ? "V1 has no Add team member Account workspace dialog. Ported the applicable keyboard loop, Escape and opener-focus assertions to the real manager Settings dialog instead."
      : "The native axe/keyboard suite already covers login semantics. The added station matrix now checks accessible control names on every station at all six source widths, without inventing the other app's landmark/navigation names.",
    [browser(title.startsWith("account")
      ? "earlier transfer: settings keyboard containment restores focus after Escape"
      : "earlier transfer: station workspaces fit six widths and expose named controls")]);
  if (file === "test/browser/offline-reconnect.spec.mjs") return result("adapted",
    "V1 deliberately supports retained offline edits, unlike the other app's offline read-only contract. Do not assert that every write control is disabled or no intent is queued. Ported canonical peer-value adoption, no stale autosave overwrite and reload persistence using the actual V1 sync endpoint.",
    [browser("earlier transfer: reconnect adopts peer values without stale autosave overwrite")]);
  if (file === "test/ci.test.mjs") {
    if (title.includes("credential signatures")) return result("ported",
      "Existing credential tests now also cover OpenAI-shaped keys and long credential-bearing database URLs; findings contain rule/line metadata rather than the matched credential.",
      [evidence("scripts/src/check-tracked-secrets.test.mjs", "detects private key headers and common provider key formats")]);
    if (title.includes("private workbooks")) return result("ported",
      "Ported retained-artifact path rejection to the public V1 archive and wired its tested CLI into the security workflow. SQL source migrations and reviewed visual PNG baselines remain allowed.",
      [guards("retained workbook, dump, session, recording and generated artifacts are rejected")]);
    if (title.includes("log filtering")) return result("ported",
      "Ported opaque runtime fixture/password and cookie redaction plus child exit-code preservation. The browser runner uses the filtered CLI; assertions and failure status are never suppressed.",
      [guards("CI redaction removes synthetic runtime credentials while preserving useful failures"),
        guards("filtered CI output preserves exit status and sanitizes both stdout and stderr")]);
    if (title.includes("missing browser")) return result("native-equivalent",
      "The new legacy aggregate result independently blocks missing, cancelled, skipped or unknown required workflows; it does not borrow a successful browser status from another run.",
      [ready("every required job must succeed")]);
    return result("adapted",
      "V1 already has extended CodeQL rather than the other app's Semgrep rule. Its orchestrator checks require native gates, reusable workflows, pull-request and main-push readiness, and guarded auto-merge; retaining that native scan avoids a redundant second SAST engine.",
      [evidence("scripts/src/ci-workflows.test.mjs", "one automatic orchestrator runs all gates on pull requests and main pushes")]);
  }
  if (file === "test/readiness-summary.test.mjs") return result("native-equivalent",
    "The equivalent legacy evaluator requires every native workflow result and preserves FAIL/BLOCKED distinctions. Its CLI also rejects malformed input; this is automated evidence, not production approval.",
    [ready("every required job must succeed"), ready("invalid shapes fail closed and failures take precedence over blocked jobs")]);
  if (file === "test/legacy-profile-authority.test.mjs") {
    if (title.startsWith("a minimal") || title.includes("profile writes")) return result("adapted",
      "The applicable manage-profiles capability separation is already asserted by V1's original unit and real API tests. The other app's eleven central mutation routes, archive commands and accepted receipts are not V1 APIs.",
      [evidence("artifacts/run-calculator/src/profileWriteAccess.test.ts", "a custom role with manage-profiles but NOT manage-staff may write profiles"),
        evidence("artifacts/api-server/src/routes/brandProfiles.integration.test.ts", "rejects profile writes from a plain operator with 403 (manage-profiles gate)")]);
    if (title.startsWith("a stale setup")) return result("adapted",
      "V1 protects stale autosave using LWW stamps and snapshot guards, not mandatory CAS revisions. Existing tests prove stale republish rejection and freeze all started production snapshots; explicit manager force-apply remains intentionally supported.",
      [evidence("artifacts/api-server/src/routes/brandProfiles.integration.test.ts", "ignores an upsert carrying an OLDER stamp (stale republish)"),
        evidence("artifacts/run-calculator/src/profileSnapshotGuard.test.ts", "refreshes every shared recipe family for pending runs and freezes production snapshots")]);
    return incompatible("This case relies on the other application's server revisioned product archive, accepted-receipt replay, or reviewed-source fill endpoint. V1 has different session/LWW/profile/fill contracts and no such endpoint; copying the assertions would require a product change, not a test transfer.");
  }
  if (file === "test/legacy-production-boundaries.test.mjs") {
    if (title.startsWith("profile management")) return result("adapted",
      "V1 already retains the original capability distinction that inspired this adapted test. Native authority tests are the evidence; the other app's combined request classifier and independent route list are not portable.",
      [evidence("artifacts/run-calculator/src/profileWriteAccess.test.ts", "a role with manage-staff but NOT manage-profiles may not write profiles")]);
    return incompatible("The exact native packaging/cadence/Chicago-production-day functions and setup fields tested here belong to the separate server-owned application. V1 retains its original calculation/date tests; its client-local day and packaging contracts must not be replaced with this app's different formulas or timezone policy.");
  }
  if (file === "test/legacy-inventory-demand.test.mjs") {
    if (title.startsWith("FEFO")) return result("adapted",
      "V1's native FEFO ordering is already tested, but it does not expose the other application's frozen-run allocation ledger or expiry-day reservation contract. Preserve the actual V1 ordering assertion rather than importing absent allocation APIs.",
      [evidence("lib/inventory-math/src/index.test.ts", "prioritizes lots used by today's runs above the rest, FEFO within each group")]);
    return incompatible("These assertions use the other application's frozen native-unit inventory requirements, FEFO reservation ledger, review holds and make-day schema. V1 uses pound-based recipe/inventory math and its own Mix Plan; introducing the other ledger/units/filter model would change the product rather than transfer a compatible test.");
  }
  if (file === "test/legacy-station-demand.test.mjs") return incompatible(
    "This declaration targets the separate app's explicit reviewed supply registers, native stock confirmations, holds, capacity, startup allowances or Chicago schedule projections. Those functions/data fields do not exist in the V1 archive; its retained live-calc/inventory/station tests remain authoritative. This row is not a parity or pass claim.");
  if (file === "test/legacy-import-boundaries.test.mjs") {
    if (title.startsWith("legacy blank-fill")) return result("adapted",
      "V1 already distinguishes deliberate zero import values from unknown fields. Its native safety test protects that applicable boundary; the source case's recursive all-fields false/empty-string fill rules are not V1's field-specific default semantics.",
      [evidence("lib/spec-import/src/importSafety.test.ts", "distinguishes links, creates and unknown fields without converting zero to missing")]);
    if (title.startsWith("legacy linked names")) return result("adapted",
      "Existing V1 premix tests prove exact native quantities and original cell coordinates without changing ordinary parser output. The other app's generic re-ordered worksheet ownership graph is not claimed as an identical legacy API.",
      [evidence("lib/premix-import/src/index.test.ts", "parses a single-block tab with sheet-exact quantities"),
        evidence("lib/premix-import/src/index.test.ts", "attaches review-only sheet and cell coordinates without changing the ordinary parse result")]);
    if (title.startsWith("an omitted workbook")) return result("native-equivalent",
      "V1's retained commit-merge regression proves omitted existing recipes survive import rather than being deleted or zeroed. This checks the native shared recipe-pool merge, not the other app's generic proposal schema.",
      [evidence("artifacts/run-calculator/src/importerCommitAudit.test.ts", "preserves existing recipes that are NOT in the import (non-destructive)")]);
    if (title.startsWith("cross-worksheet")) return result("adapted",
      "V1's actual source-review UI separately presents a formula and saved result and never fabricates an uncached result. These retained UI assertions are the applicable evidence; full CSV/TSV formatting and generic cross-worksheet coverage semantics are not asserted by them.",
      [evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.steps.test.tsx", "shows a formula separately from its saved result"),
        evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.steps.test.tsx", "states when a formula has no saved result instead of showing a calculated value")]);
    if (title.startsWith("schedule date")) return result("adapted",
      "V1's retained schedule tests prove ISO dates and per-section column validation. Its source-specific numeric policy is not the other app's universal strict-whole-case validator; do not claim identical fractional-case rejection behavior.",
      [evidence("artifacts/run-calculator/src/importTemplates.test.ts", "round-trips ISO schedule dates and planned case counts"),
        evidence("lib/spec-import/src/importSafety.test.ts", "validates each schedule section using that section's column positions")]);
    if (title.startsWith("explicit shipping")) return result("adapted",
      "The shared applicable rule is omit-don't-guess packaging counts. V1 already tests strictly numeric count mapping; the other app's explicit multipack-to-native-case parser does not exist and is not silently added.",
      [evidence("lib/shipping-import/src/index.test.ts", "maps counts only when strictly numeric")]);
    return incompatible("The declaration tests the other application's generic reviewed source graph, per-cell ownership, fillMissingSetup zero/false preservation, or strict whole-case proposal validator. V1's source-aware importers and field-specific default/zero semantics are different; this exact plan/schema/reader API is absent.");
  }
  if (file === "test/legacy-profile-fill.test.mjs") return incompatible(
    "V1 does not expose the other app's recursive fillMissingSetup API or its 16 KiB/eight-level plain-record contract. V1 builds field-specific advisory proposals, where some zero values mean missing. Do not graft those unrelated schema limits or zero-is-deliberate semantics onto V1 just to port this test.");
  if (file === "test/legacy-source-roundtrip.test.mjs" && title.startsWith("an uncached")) return result("adapted",
    "V1's real source-review interface explicitly exposes a missing formula result and supports a manager-entered replacement without inventing source evidence. These are the applicable native checks; the other app's mandatory per-cell coverage ledger is not a V1 API.",
    [evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.steps.test.tsx", "states when a formula has no saved result instead of showing a calculated value"),
      evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.warnings.test.tsx", "validates and applies a manager-entered value without adding source evidence")]);
  if (file === "test/legacy-source-roundtrip.test.mjs") return incompatible(
    "The tested universal CSV/TSV/XLSX readSource and validateImportPlan source-cell coverage APIs belong to the separate app. V1 has source-specific importers rather than this universal reader/coverage ledger, so its original workbook and template tests are retained without claiming these API-level assertions ran.");
  if (file === "test/legacy-workbook-review.test.mjs" && title.startsWith("all 51")) return result("adapted",
    "Ported 51-sheet cardinality, unique recipes, exact native quantities and per-sheet source-cell assertions using entirely synthetic V1-format sheets. This is public scale/ownership coverage, not qualification of the private workbook's real contents or the other app's all-ounce proposal schema.",
    [evidence("lib/premix-import/src/index.test.ts", "keeps all 51 synthetic worksheets distinct with exact quantities and source cells")]);
  if (file === "test/legacy-workbook-review.test.mjs" && title.startsWith("cached schedule")) return result("adapted",
    "The applicable formula/result distinction and absent-result warning are retained in V1's source-review UI tests. Its schedule parser does not expose the source app's identical per-cell case proposal flags or mandatory whole-case revision workflow.",
    [evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.steps.test.tsx", "shows a formula separately from its saved result"),
      evidence("artifacts/run-calculator/src/components/__tests__/SpecImportDialog.steps.test.tsx", "states when a formula has no saved result instead of showing a calculated value")]);
  if (file === "test/legacy-workbook-review.test.mjs") return incompatible(
    "The source case validates the other app's generic workbook-reader proposal schema, per-cell coverage, assignment-guide syntax, or fixed product-name limits. V1 has dedicated dough/sauce/premix/schedule parsers and different review records. The unchanged original V1 importer suites already remain in this repository; this different schema is not a drop-in test.");
  if (file === "test/legacy-transfer-http.test.mjs") {
    if (title.startsWith("reimporting one native")) return result("adapted",
      "Existing V1 commit tests protect non-destructive omitted recipes and overwrite an existing ID instead of inserting a duplicate. They are native merge/idempotence evidence, not a claim that the other app's full server Apply receipt transaction is available.",
      [evidence("artifacts/run-calculator/src/importerCommitAudit.test.ts", "preserves existing recipes that are NOT in the import (non-destructive)"),
        evidence("artifacts/run-calculator/src/importerCommitAudit.test.ts", "updates an existing recipe (overwrites) when the id already exists")]);
    if (title.startsWith("API success")) return result("adapted",
      "The applicable JSON-not-HTML error boundary is covered by native Express tests. The old app's native catalog-state snapshots and cache behavior assertions are not inferred from those error tests or presented as an exact full-case port.",
      [evidence("artifacts/api-server/src/errorHandler.test.ts", "returns a JSON { error } (not an HTML page) for an oversized body → 413"),
        evidence("artifacts/api-server/src/errorHandler.test.ts", "returns a JSON { error } for malformed JSON → 400")]);
    return incompatible("These HTTP assertions require the other app's revisioned generic preview/Apply/Undo transactions, accepted receipts, immutable run setup and idempotent schedule-command API. V1 has different routes and client-driven import application; adding that transactional subsystem is feature work, not copying compatible legacy tests.");
  }
  if (file === "test/browser/imports-source.spec.mjs") return incompatible(
    "This browser case addresses the other app's guided shared workspace, server-saved import-review paging, per-cell decisions or native revisioned Apply/Undo interface. V1's dedicated source-specific dialogs differ. Retained V1 audited-import/accessibility tests cover those actual dialogs; these exact selectors and transactional guarantees cannot be copied.");
  if (["test/legacy-case-map.test.mjs", "test/legacy-inventory.test.mjs", "test/supported-workflows.test.mjs"].includes(file)) return result("adapted",
    "The earlier documentation tests validate source-to-other-app maps or that app's src/web module ownership, so their exact paths are inapplicable here. Replaced their applicable anti-false-parity and executable-evidence guarantees with this source-pinned, declaration-level legacy-destination audit and its mutation tests.",
    [evidence("scripts/src/earlier-transfer-audit.test.mjs", "every earlier declaration has a source pin, reviewed disposition and live executable evidence")]);
  throw new Error(`Unreviewed earlier source declaration: ${file}: ${title}`);
}
