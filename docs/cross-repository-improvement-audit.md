# Cross-repository improvement audit

Audit baseline: `lucias-legacy-app` `main` at `8b4951cae1f5a2b1143cbe981df34ec3bec83c47`.
The review covered the current heads and unique commits of every branch in the
owner's eight repositories, plus open legacy PR #83. The legacy recovery audit
reported no unexplained missing entries before these changes.

## Included source work

The following focused changes were recovered from the legacy review branch. They
were cherry-picked individually, with current-main test registrations and later
runtime fixes preserved.

| Source commit | Improvement                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------- |
| `fb9f74ab`    | Keep case projections finite when a projection or its previous estimate is invalid.           |
| `3a0bdb25`    | Disable automatic timers for invalid production settings instead of inventing cadence.        |
| `9f4c39a2`    | Re-arm only timer channels whose active deadlines actually changed.                           |
| `88996e07`    | Invalidate stale Summary totals after linked recipe edits and restore focused browser checks. |
| `79e6ef8a`    | Keep unsent local edits ahead of cached server-derived totals and add regression coverage.    |
| `da86cbff`    | Avoid duplicate recovery submissions for in-flight manual corrections.                        |
| `46e858db`    | Acknowledge committed sync writes without waiting for peer fan-out.                           |
| `9df9c1e7`    | Add Windows HTTPS hosting, encrypted backups, renewal/restart controls, and host tray status. |
| `f74ef967`    | Submit the staged checkbox's displayed desired state and strengthen recovery diagnostics.     |
| `5e47a5d`     | Harden schedule and sync browser recovery assertions.                                         |
| `c6222257`    | Correct the host-advertisement typecheck and die browser regression.                          |
| `c943fe88`    | Fence detached broadcasts by reset epoch and preserve fresh client projections.               |

## Reviewed but not imported

- **Production-run-calculator:** the selected `Replit` source head is already the
  legacy archive's pinned baseline. Its `main` contains useful CI and sync fixes,
  but the relevant wake recovery, outbox, dependency-anchor, installer, and public
  CI behavior is already represented in legacy `main` or is covered by this PR.
  Old integration and installer branches were not replayed wholesale.
- **Replit-v2-main:** the unique remaining application work is V2-specific. The
  archived V1 tree is reference evidence, not a second implementation to merge.
- **Lucias-production-assistant-v2:** the application and authentication model
  differ from V1. Dependency branches and the isolated CI health fix do not
  justify a runtime port.
- **Production-assistant-v3:** its server-owned QC, account, and workflow model is
  not drop-in compatible with the V1 React/Express application. No V3 runtime
  was silently substituted.
- **Lucias-Production-Assisstant:** its server-first station application contains
  useful reviewed-import, warehouse, recovery, and native-test ideas, but it is a
  separate architecture. Those ideas require an explicit experimental port, not
  copying files into the stable legacy branch.
- **local-coding-assistant:** useful installer/credential-safety lessons were
  noted, but the coding-assistant product itself is unrelated to the calculator.
- **Production-assistant-v3-test-data:** private workbook fixtures and reviewed
  expectations were not copied into this public repository.
- **Legacy PR #83:** its large browser/readiness calibration remains with that
  open PR. Only the focused runtime and self-hosting improvements listed above
  were selected for `main`.

Dependency-only branches were not merged indiscriminately. Existing dependency
automation and reviewed lockfiles remain the source of dependency updates.

## Boundaries

No production data, credentials, private workbook bytes, schema migration,
production deployment, or V2/V3 architectural replacement is included here.
Windows acceptance still requires the documented disposable elevated-host
procedure; Linux and GitHub checks are not evidence of a physical Windows,
Android, or iOS release.
