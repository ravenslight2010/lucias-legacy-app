# Dependency refresh review

This refresh starts from the current workspace lockfile and updates supported
in-range packages without adding dependencies. The lockfile installs with the
workspace-pinned pnpm version, and `pnpm audit --audit-level=high` reports no
known vulnerabilities.

## Deliberately retained compatibility pin

`lib/typescript-api-v6` remains pinned to TypeScript 6.0.3. Its runtime wrapper
checks that exact compiler API version and fails explicitly if it changes. The
guard documents the compatibility boundary: upgrading the alias directly can
silently break consumers of the legacy JavaScript compiler API.

Unblock this update by migrating every compiler-API consumer to the supported
TypeScript 7 API, then updating the wrapper and its boundary tests together and
passing the full typecheck, build, and test suites. Do not change the pin before
that migration is verified.

## GitHub Actions

The workflows continue to pin actions by full commit SHA. Their current pinned
versions were reviewed; no action version change was justified by this
dependency refresh.
