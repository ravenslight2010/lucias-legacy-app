# Active application roadmap

`lucias-legacy-app` is the published application and the active development
target. The current work is focused on making its self-hosted deployment
repeatable and safe. Production credentials and production data remain outside
the repository and must never be added to it.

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

## Priority 4 — Self-hosting and operational readiness

**Status:** Active.

- Document the self-host target, runtime versions, environment variables,
  database migration process, account bootstrap, domain, monitoring, and
  rollback owner.
- Rehearse backup, isolated restore, migration, and rollback before changing
  the live deployment.
- Use `/api/livez` for liveness and `/api/readyz` for readiness; do not treat an
  open TCP port as proof that the application is ready.
- Keep production credentials and data in the hosting environment, never in Git.

**Exit criteria:** self-host deployment documentation, isolated restore evidence,
validated health probes, and an explicit rollback plan are available before
moving live traffic.
