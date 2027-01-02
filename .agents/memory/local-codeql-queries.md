---
name: Local CodeQL query compatibility
description: Run focused JavaScript and TypeScript CodeQL checks on Replit.
---

The Nix CodeQL package is unfree. Enable it for a command with
`NIXPKGS_ALLOW_UNFREE=1 nix shell --impure nixpkgs#codeql`. Match the CLI with a
compatible query pack: CodeQL CLI 2.21.1 works with
`codeql/javascript-queries` 2.0.0 for the `UnusedVariable.ql` query, while the
newer 2.5.2 pack requires CLI 2.27.6.

**Why:** The newest query pack could not run with the CLI available from the
workspace's Nix channel, but the compatible older pack completed a focused scan.

**How to apply:** Check CLI and pack compatibility before starting a scan. Use a
fresh local database and report a focused local query as such; do not describe it
as a GitHub CodeQL workflow run.
