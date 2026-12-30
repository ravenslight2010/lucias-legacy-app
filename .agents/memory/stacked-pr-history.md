---
name: Stacked PR history
description: Preserve commit ancestry when merging dependent pull requests.
---

For a stacked pull request chain, merge each parent into the default branch with a normal merge commit, then ensure the child branch contains the latest parent head before retargeting it and rerunning checks. A child created before later parent fixes may need the updated default branch merged into it; changing the PR base alone does not add those commits.

**Why:** Squashing a parent removes its branch-head commit from the default branch's ancestry, and later parent fixes may not exist in an older child branch. Retargeting without checking ancestry can reintroduce parent changes or omit fixes.

**How to apply:** Confirm the repository allows merge commits. Merge one PR at a time through normal branch protections, then compare the child's ancestry with the new default branch. Merge the latest default branch into the child if needed, retarget only after the parent lands, and verify the child's diff, reviews, and checks before merging it.
