# Open behavior questions

These are the questions from the December 2026 review (`REVIEW.md`, now removed) that the code still showed when it was re-checked on December 22, 2026. Some may be on purpose. The full review, including its research notes and recommendations, is in git history.

The check was done by reading the code, not by using the running app.

## Saves and sync

1. Merging ingredients: clearing a "merged away" name ignores a failed server delete, so the name can disappear again after the next sync. (`clearMergedAwayBoth` in `artifacts/run-calculator/src/pages/home.tsx`)
2. The sync failure banner's Dismiss button hides the written error while the unsent edits can remain. Is that intended?
3. The "Latest production snapshot received. Unsaved edits are not confirmed" notice hides itself after six seconds. Should it wait for a tap? (`hooks/useHomeSyncCoordination.ts`)

## Who is allowed to do what

4. With the facility PIN turned off, every signed-in person is a supervisor. Is that intended on a shared tablet? (`isSupervisor` in `pages/home.tsx`)
5. A person whose role is "supervisor" never types the PIN; others must, and must be online. Is that intended?
6. Someone with only "edit production rules" still cannot edit recipe setup unless in supervisor mode. Is that intended? (`components/SetupRecipesRoleGate.tsx`)
7. Quality photo history requires the inventory permission, not a quality permission. (`canViewPhotos={canManageInventory}` in `pages/home.tsx`)
8. Every signed-in person can record substitutions, while transfers and adjustments are restricted. Is that intended? (`components/InventoryTab.tsx`)

## Quality decisions

9. Rejecting a recipe change in quality review leaves it in production. The screen says so; should the action be named differently? (`components/QcRecipeReview.tsx`)
10. Rejecting an import in quality review does not undo the import. Same question. (`components/QcImportReview.tsx`)

## Easy-to-miss choices

11. Closing "Case counts changed" with the X drops the choice without a reminder. (`pages/home.tsx`)
12. A multi-file workbook review lives only in the browser tab and is lost on reload or sign-out. The screen says so; should it be kept? (`components/MixedImportReviewQueue.tsx`)
