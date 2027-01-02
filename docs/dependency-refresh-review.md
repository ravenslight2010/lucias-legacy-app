# Dependency refresh review

This refresh starts from the current workspace lockfile and updates supported
in-range packages without adding dependencies. The lockfile installs with the
workspace-pinned pnpm version, and `pnpm audit --audit-level=moderate` reports no
known vulnerabilities.

## TypeScript API boundary

The workspace uses TypeScript 7 directly. Source-analysis tooling must import
only the supported `typescript/unstable/ast` and `typescript/unstable/sync`
interfaces; importing the root package or legacy subpaths fails the boundary
test. There is no separate TypeScript 6 compatibility alias.

The boundary test runs as part of the workspace readiness checks. Keep its
allowed import list in sync with supported TypeScript APIs.

## GitHub Actions

The workflows continue to pin actions by full commit SHA. Their current pinned
versions were reviewed; no action version change was justified by this
dependency refresh.
