# Active V1 application roadmap

The user selected `lucias-legacy-app` as the active development target. This is
a development direction, not a production cutover: this repository's current
setup has no imported production database or production credentials.

## Priority 0 — Keep the automatic GitHub readiness result trustworthy

**Status:** CI repair is being handled separately from this feature work.

- Keep the named readiness result required on pull requests and `main`.
- Preserve failure visibility: failed, skipped, cancelled, or missing required
  jobs must not be reported as a pass.
- Do not change tests, timeouts, or branch-protection semantics merely to turn a
  red result green.

**Evidence:** [`automated-test-coverage.md`](automated-test-coverage.md),
[`readiness.yml`](../.github/workflows/readiness.yml).

## Priority 1 — Import accuracy and safe review

**Status:** Active feature phase.

- Keep every supported source format mapped to parser, review/apply, and
  persistence evidence in [`importer-coverage.md`](importer-coverage.md).
- Add synthetic regression fixtures when they cover a real parser or review
  gap; preserve source cells and unresolved rows so managers can check the
  workbook against the proposed changes.
- Verify repeat imports, ambiguous matches, no-op/empty updates, cancellation,
  and partial outcomes at the layer where the behavior lives.
- Keep private customer workbooks out of public GitHub CI. Any private corpus
  qualification needs separately approved storage and access.

**Exit criteria:** relevant importer unit tests and synthetic review/apply
journeys pass; failures and partial results remain actionable; no change
silently discards an unrecognized value.

## Priority 2 — Profile editor and scheduled-run setup

**Status:** Queued for a separate feature phase.

- Make profile setup directly editable and understandable without opening a
  production run.
- Verify profile edits reach pending runs, while started runs retain their
  existing setup snapshot.
- Cover create/edit/delete, scheduled dates, reload persistence, and the
  capability boundary in unit/API/browser tests.

**Boundary:** keep profile and scheduled-run setup behavior out of the importer
phase except where the import review itself is under test.

## Priority 3 — Offline sync and recovery

**Status:** Queued for a separate feature phase.

- Verify offline edits, reconnect, stale-device recovery, and reload persistence
  against the actual V1 synchronization contract.
- Test reset epochs, client-date scoping, partial or uncertain writes, and
  conflicting-device recovery without using production data.
- Keep recovery evidence distinct from importer success; an import review does
  not prove that multiple devices converged.

## Priority 4 — Production activation and operational readiness

**Status:** Not approved by this roadmap.

- Before any production cutover, decide the target database, account/manager
  bootstrap, backup and restore, data migration, domain, monitoring, and rollback
  owner.
- Rehearse migration and restore using an isolated copy before touching live
  data.
- Treat “active app” as the chosen codebase only. Do not move production data,
  change live routing, or publish as a consequence of that choice alone.

**Exit criteria:** a separate, explicit go/no-go decision based on current
production evidence, not this roadmap or a green GitHub check.
