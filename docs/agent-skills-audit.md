# Agent skills audit

Audit date: 2026-12-26.

Scope: the standalone V1 calculator/API repository, its tracked
`.agents/skills/` guides, installed skill catalog matches, and read-only
research into public skill sources. The active application is the V1 archive
identified in `README.md` and `replit.md`, not the separate V2 application.

## Summary and decisions

- The three tracked V1 guides remain useful and their repository paths and
  focused commands were checked against the current files and package scripts.
- The sync guide's activation wording was narrowed to the blank-run template
  contract it actually documents. It now explicitly routes other sync changes
  to their owning tests and the browser-suite guide.
- `README.md` now points readers to the four tracked V1 guides, including the
  Fast-check guide added after approval.
- No external skill was installed, enabled, or executed. After user approval,
  the public V1 property-testing skill informed a short project-owned guide
  focused on `lib/live-calc`; the upstream file itself was not copied or
  enabled.
- Windows installer testing does not currently need a separate project skill:
  its distinct CI, opt-in acceptance, and physical-host limits are already
  documented in the Windows self-hosting runbook and exercised by dedicated
  scripts.
- No application behavior, test expectation, remote repository, or managed
  `.local/` skill file changed.

## Tracked V1 skill validation

### `v1-browser-regression`

- **Activation:** adding, changing, or verifying browser regressions in this V1
  calculator/API repository. This matches the active React/Vite app and
  Express API.
- **References:** `artifacts/run-calculator/e2e/README.md` exists and remains
  the suite-boundary authority. It documents destructive/live-day suites,
  account and disposable-database fixtures, browser/device evidence limits,
  cleanup, and per-scenario commands. No V2 path is used by this tracked guide.
- **Commands:** the focused Vitest and `check:e2e:syntax` commands match
  `artifacts/run-calculator/package.json` and the repository's pnpm wrapper.
  The syntax command checks Playwright specs without starting a browser or
  connecting to a database.
- **Safety:** the guide correctly requires isolated disposable databases for
  data-writing browser tests, disallows production/shared databases and
  production data in fixtures, and distinguishes emulation from physical
  device evidence.
- **Status:** current; no change needed.

### `sync-invariant-check`

- **Activation:** narrowed to changes to the V1 blank-run default/protection
  contract and checks comparing the client defaults with server blank-run
  values. General transport, reset, replay, and lifecycle work is explicitly
  outside this guide's scope.
- **References:** the client defaults are in
  `artifacts/run-calculator/src/types.ts`; current and legacy blank-run
  sentinels are in `artifacts/api-server/src/lib/protectRunValues.ts`; the
  guard is `artifacts/run-calculator/src/blankRunValueSync.test.ts`. All exist.
- **Command:** the focused guard command is present and uses the repository's
  pnpm wrapper:

  ```sh
  bash scripts/src/run-project-pnpm.sh \
    --filter @workspace/run-calculator exec vitest run src/blankRunValueSync.test.ts
  ```

- **Safety:** its advice to preserve compatibility-only legacy values and
  supported literal parsing is consistent with the source guard. Runtime sync
  changes still require their owning client/API tests and, where appropriate,
  isolated browser/database verification from
  `artifacts/run-calculator/e2e/README.md`.
- **Status:** one scope mismatch was corrected; the documented blank-run
  contract itself remains current.

### `v1-importer-workflow`

- **Activation:** changing or investigating V1 workbook importers, parsers,
  review/apply flows, import history, or importer tests. This matches the
  current V1 code and is distinct from the V2-only importer guides reviewed
  below.
- **References:** `docs/importer-coverage.md`,
  `artifacts/run-calculator/src/specImport.ts`, and
  `artifacts/run-calculator/e2e/README.md` exist. The referenced synthetic
  importer client tests exist under `artifacts/run-calculator/src/`; the
  package tests exist for `@workspace/spec-import`,
  `@workspace/recipe-guide-import`, `@workspace/cheese-import`,
  `@workspace/premix-import`, and `@workspace/shipping-import`.
- **Commands:** package test commands match each package's `test` script.
  The listed schedule/client test paths exist. `SPEC_PARSE_VERSION` still
  exists and is derived from the parser's version constant.
- **Safety:** synthetic fixtures, explicit review for ambiguous mappings,
  apply/re-import preservation, explicit cancellation boundaries, and the
  isolated database requirement for the authenticated browser flow match the
  current importer coverage documentation and browser suite.
- **Status:** current; no change needed.

## Installed skill catalog

Dynamic `skillSearch` queries were run for browser regression, synchronization,
workbook imports, Windows installer testing, CI/security, and dependencies.
The search returned the tracked V1 browser, sync, and importer guides for their
matching tasks. Broader searches returned installed Replit-managed guidance
such as `security-scan`, `threat-modeling`, `validation`, and
`package-management`. The available managed catalog also includes `testing`
and `site-reliability-engineer` for their own triggers.

After the sync guide's tracked description was narrowed, further
`skillSearch` calls in this session still returned its earlier broader
description. The updated activation text is verified in the tracked
`SKILL.md`, but the live search result did not refresh during this audit. A
fresh catalog query after this change is available in a new session; do not
treat the old returned text as the current file content.

These installed skills are usable in their stated scopes and remain
platform/workspace managed. They do not replace the V1 suite's isolation
rules, importer contracts, or V1-specific commands. No `.local/skills/`,
`.local/secondary_skills/`, or `.local/custom_skills/` files were edited.
The workspace-only `v2-browser-regression` guide still names V2 paths and
scripts and is not suitable for this V1 repository; it is not a tracked
deliverable and was left untouched.

## Public skill and repository candidates

Only source files were read. GitHub API repository/code search was used for
multiple angles covering Playwright, importer testing, sync, CI/security,
dependency work, and Windows installer testing. GitHub code search required
authentication and some later repository searches were rate-limited; those
results are not treated as exhaustive.

### Reviewed and adapted after approval

#### Property-based testing from the V1 upstream repository

- **Source:** [`property-based-testing/SKILL.md`](https://github.com/ravenslight2010/Production-run-calculator/blob/main/.agents/skills/property-based-testing/SKILL.md)
  in the related public V1 upstream repository. The repository declares MIT
  licensing and was last pushed 2026-12-06.
- **Purpose:** choose useful algebraic properties, shape generators,
  distinguish meaningful invariants from weak “does not crash” checks, and
  reason about shrunk counterexamples. It supports `fast-check`.
- **Fit:** high enough to review because this workspace already has
  `fast-check` property tests in `lib/live-calc/src/autoTrackEngine.test.ts`.
  The tracked browser/import/sync guides do not teach property-based test
  design.
- **Overlap:** complements the existing focused guides and generic testing
  skill; it does not replace them.
- **Limitations:** the upstream skill spans several languages and libraries,
  and the upstream repository is a related but separate checkout with no
  release process guaranteeing that its current files match this archive.
  Its small public adoption and mutable `main` branch are additional
  provenance limits.
- **Decision:** the user approved a focused adaptation. The tracked guide is
  `.agents/skills/v1-fast-check-invariants/SKILL.md`; it uses original wording,
  V1-owned examples, and commands verified against the current package. The
  upstream skill remains neither installed nor enabled.

### Reviewed, not recommended for this V1 archive

#### V1 upstream import and external-skill guides

- **Sources:** [`spec-import-guard/SKILL.md`](https://github.com/ravenslight2010/Production-run-calculator/blob/main/.agents/skills/spec-import-guard/SKILL.md)
  and [`external-skill-import/SKILL.md`](https://github.com/ravenslight2010/Production-run-calculator/blob/main/.agents/skills/external-skill-import/SKILL.md)
  in the same public MIT V1 upstream repository.
- **Purpose:** the first prescribes spec-import parser/cache/corpus checks; the
  second reviews provenance, license, archive safety, compatibility, and
  approval before external skill installation.
- **Fit and overlap:** the current importer guide already covers the
  `SPEC_PARSE_VERSION` boundary, package suites, user review, re-import safety,
  and synthetic/isolated browser fixtures. The external-skill review procedure
  is a separate meta-workflow, not a recurring V1 application workflow.
- **Limitations:** the importer source includes upstream package/corpus
  assumptions that were not verified as present in this archive. Both
  sources are mutable upstream files, not installed guidance.
- **Decision:** do not import either file. The importer guide already covers
  this project's needs; use approval and platform-managed skill guidance for
  any future third-party skill addition.

#### V1 upstream CI security review

- **Source:** [`ci-security-review/SKILL.md`](https://github.com/ravenslight2010/Production-run-calculator/blob/main/.agents/skills/ci-security-review/SKILL.md)
  in the related public MIT V1 upstream repository.
- **Purpose:** read-only review of GitHub Actions permissions, untrusted
  inputs, secrets, action pinning, caches/artifacts, and release boundaries.
- **Fit and overlap:** useful for workflow changes, but it overlaps installed
  security guidance and the current repository's CI/security documentation.
  CI calibration work is already tracked separately; this audit did not
  repeat or modify it.
- **Limitations:** it is a separate upstream skill and has not been reviewed
  as a V1-specific policy.
- **Decision:** do not copy or enable it in this task.

#### V2 sibling importer, sync, and browser guides

- **Sources:** [`import-bug-investigation`](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/.agents/skills/import-bug-investigation/SKILL.md),
  [`sync-invariant-check`](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/.agents/skills/sync-invariant-check/SKILL.md),
  and [`operational-browser-verification`](https://github.com/ravenslight2010/Replit-v2-main/blob/b28f1264fa27b28013aca1f8339836908650bd8e/.agents/skills/operational-browser-verification/SKILL.md)
  in the related V2 repository, last pushed 2026-12-16.
- **Purpose:** distinguish parsed import data from applied data, enumerate
  deeper sync invariants, and plan evidence-backed manager browser journeys.
- **Fit and overlap:** the diagnosis pattern is relevant, but the instructions
  refer to V2 schemas, routes, auth, and test facilities. The V1 importer guide
  already traces parse-to-persistence; the V1 browser guide points to this
  archive's own suite boundaries.
- **Limitations:** this is a distinct V2 product and its exact routes and
  fixtures must not be assumed to exist in V1. The repository is public and
  MIT-licensed, but that does not establish compatibility.
- **Decision:** use only as comparative background; do not copy or enable.

#### Anthropic `webapp-testing`

- **Source:** [`skills/webapp-testing/SKILL.md`](https://github.com/anthropics/skills/blob/719bc4d770751e89b8937629f83a2f87bcdef070/skills/webapp-testing/SKILL.md)
  and its [Apache-2.0 license](https://github.com/anthropics/skills/blob/719bc4d770751e89b8937629f83a2f87bcdef070/skills/webapp-testing/LICENSE.txt).
  The public repository was updated 2026-12-22.
- **Purpose:** interact with local web apps using Playwright and helper scripts.
- **Fit and overlap:** some browser inspection ideas are general, but the
  skill is centered on Python scripts and its server helper; the V1 guide uses
  package-owned TypeScript Playwright projects and requires the local suite's
  database and cleanup rules. The V1 guide and installed `testing` skill cover
  the relevant browser workflow more directly.
- **Limitations:** it is a broad vendor-provided example rather than V1
  guidance. Its `networkidle` and fixed-wait examples do not match this
  repository's preferred auto-waiting assertions and scenario-specific
  readiness.
- **Decision:** reference only; do not add it.

#### Testence QA skills

- **Source:** [`testence-author/SKILL.md`](https://github.com/kiselas/testence/blob/4648f3b69467e81883a9445e0303308575abca6f/src/testence/agent/skills/testence-author/SKILL.md),
  [`testence-plan/SKILL.md`](https://github.com/kiselas/testence/blob/4648f3b69467e81883a9445e0303308575abca6f/src/testence/agent/skills/testence-plan/SKILL.md),
  and [`testence-triage/SKILL.md`](https://github.com/kiselas/testence/blob/4648f3b69467e81883a9445e0303308575abca6f/src/testence/agent/skills/testence-triage/SKILL.md).
  The repository is Apache-2.0, had 11 stars, and was updated 2026-12-24.
- **Purpose:** plan claim-based UI tests, author them with independent oracles,
  and classify failures from bounded evidence.
- **Fit and overlap:** the evidence and “do not weaken the claim” principles
  are relevant in concept, but the workflows require Testence's PlanSpec,
  CLI, and Python/pytest integration. This repository uses its own
  TypeScript/Playwright suite inventory and evidence.
- **Limitations:** low adoption and an additional framework make it a poor
  direct fit; its instructions were read only and no scripts were executed.
- **Decision:** do not add or enable it.

### Public web references

- [Playwright: Setting up CI](https://playwright.dev/docs/ci-intro) confirms
  general GitHub Actions setup, browser installation, reports, and timeouts.
  It is current general documentation, not an agent skill; it does not replace
  the V1 shard, database-isolation, or evidence rules.
- [GitHub Actions security hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)
  is the general platform reference for workflow permissions, secrets, and
  untrusted execution. It complements, rather than duplicates, the installed
  security tools and repo-specific CI contract.

## Windows installer skill-gap assessment

The current evidence in `docs/windows-self-hosting.md`,
`docs/automated-test-coverage.md`, `.github/workflows/ci.yml`,
`scripts/legacy/test-installer.ps1`,
`scripts/legacy/test-real-installer.ps1`, and
`scripts/src/windows-host-smoke.mjs` covers distinct risk levels:

1. The ordinary Windows lane runs a temporary-root installer lifecycle test
   and a production web/API loopback smoke. The smoke accepts the readiness
   endpoint's documented `200` or `503` response shape; it does not claim
   database-backed readiness.
2. Main/manual CI runs a separate disposable-PostgreSQL SYSTEM startup/recovery
   simulation. It is not a real machine reboot or Windows PostgreSQL service
   autostart test.
3. The real elevated installer acceptance job is opt-in and runs only on a
   disposable GitHub-hosted Windows runner.
4. The self-hosting runbook reserves actual elevated installation, reboot,
   host service-order, and live-host acceptance for an isolated disposable VM.
   It clearly states that CI does not prove those claims.

These checks form a repeatable safety-bounded verification workflow, but the
runbook already describes its levels, commands, approvals, and evidence limits.
A new skill that merely repeats those instructions would duplicate existing
guidance. Keep machine-specific observations, such as the disabled PostgreSQL
service and PowerShell null-string behavior, in
`.agents/memory/windows-installer-host.md`; do not promote them into a general
installer skill. Reconsider a dedicated skill only if the runbook stops being
the reliable entry point or installer changes repeatedly miss the required
verification lane.

## Search limits and safe-use boundaries

- `skillSearch` was available and queried the current installed catalog.
- The `webSearch` and `webFetch` callbacks returned HTTP 402 for the requested
  searches. A direct DuckDuckGo request returned a bot challenge, and Google
  returned only a search shell without usable results. To avoid presenting
  those as successful broad-web searches, the audit records this limitation.
- Public GitHub repository search and read-only raw file/API requests worked
  for the sources listed above. GitHub code search required authentication and
  some repository queries were rate-limited. Public skill-source coverage is
  therefore useful but not exhaustive.
- This workspace contains only the current Git repository; the V1 upstream
  and V2 sibling repositories were inspected through their public GitHub
  files, not cloned or modified.
- No external scripts, workflows, or skill instructions were executed.
  `.local/` remains unchanged.

## Verification record

1. Recheck skill activation descriptions, referenced paths, test file paths,
   package scripts, and safety claims after any future app or suite changes.
2. Run the focused blank-run source guard:

   ```sh
   bash scripts/src/run-project-pnpm.sh \
     --filter @workspace/run-calculator exec vitest run src/blankRunValueSync.test.ts
   ```

3. For browser or importer behavior changes, follow the suite- and scenario-
   specific commands in `artifacts/run-calculator/e2e/README.md` and
   `docs/importer-coverage.md`; do not substitute V2 package paths or a
   non-disposable database.
