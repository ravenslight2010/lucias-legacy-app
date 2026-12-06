# Agent skills audit

Audit scope: the V1 calculator workspace, its project-specific guidance, and
references in source and package documentation. The active application is the
standalone V1 archive described in `README.md` and `replit.md`.

## Findings and priority

1. **High — V2 browser guide does not fit this repository.** The
   workspace-only `.local/custom_skills/v2-browser-regression/SKILL.md` points
   to `artifacts/lucia-production-assistant-v2/test/browser/README.md` and
   V2 package scripts, none of which exist here. The root README identifies
   this as V1; actual browser coverage is under
   `artifacts/run-calculator/e2e/` with suite boundaries in its README. The
   tracked replacement is
   [V1 browser regression](../.agents/skills/v1-browser-regression/SKILL.md).
2. **High — sync invariant reference was broken.** The blank-run source guard
   linked to the absent `.agents/skills/sync-invariant-check/SKILL.md`.
   The focused tracked guide now documents its actual client/server defaults,
   legacy sentinel and normalization contract, and the verified focused test
   command. Source comments now point to that guide.
3. **Medium — V1 browser/release guidance has a missing matrix document.** The
   browser README pointed to `docs/test-release-matrix.md`, which is absent.
   That dead pointer is removed, and the README now identifies its own suite
   table and commands as the current browser guidance. The audit does not invent
   a broader release matrix.
4. **Medium — no tracked project-specific skills previously existed.** The
   `.agents/skills/` directory was empty even though source named a skill there.
   The two new guides capture V1-only workflows that are not covered by generic
   security, accessibility, or task-management guidance. Existing browser-suite
   and performance detail remains in
   `artifacts/run-calculator/e2e/README.md` and
   `artifacts/run-calculator/docs/performance-budgets.md`; it is linked rather
   than copied.
5. **Low — paired custom-skill variants overlap but have distinct activation
   metadata.** The `-dc9500` pairs have identical guidance bodies, while names
   and activation descriptions differ. The task-ownership pair also differs in
   how broadly it activates. Preserve all variants; do not consolidate them
   based only on their shared bodies.

## Availability and limits

`.local/` is ignored by the repository's root `.gitignore`, so its custom skill
files are workspace-local and do not travel with Git changes or this V1
snapshot. The V2 guide is therefore not edited or treated as a deliverable
here; this audit records the mismatch, and the tracked V1 guide provides the
valid project guidance in the repository. Keep future project-specific
guidance under tracked `.agents/skills/` unless a workspace-only skill is
intentionally needed.

## Verification order

1. Confirm guide links, paths, and commands against the current repository and
   the referenced package scripts.
2. Run the focused blank-run source guard:
   `bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator exec vitest run src/blankRunValueSync.test.ts`.
3. For future browser changes, use the specific scenario and safety setup
   documented in `artifacts/run-calculator/e2e/README.md`; do not use V2
   package paths.
