# Keeping GitHub `Replit` current

The bridge direction is deliberate:

- A push to `main`, a six-hour catch-up, or a manual run fetches current `main` and `Replit`, then merges `main` into `Replit`.
- Changes from `Replit` return to `main` through a pull request. The protected `main` branch requires the `Legacy automated readiness result` check.
- The sync uses a normal merge commit and a normal push. It never rewrites branch history.

The sync workflow serializes its own runs. Before pushing, it confirms that both remote tips still match the tips it fetched. If either tip moved, Git reports a conflict, or the normal push is rejected, the workflow stops and writes a summary with the next action. Rerunning fetches both branches again.

GitHub does not start ordinary push-triggered workflows for commits pushed with `GITHUB_TOKEN`. After a successful bridge update, the workflow explicitly dispatches `Legacy automated readiness` against `Replit`. If dispatch fails, the summary says to run readiness manually on that branch.

## Branch protection

As checked on December 31, 2026, GitHub protects `main`, requires the `Legacy automated readiness result` check and one approving review, and enforces those rules for administrators. `Replit` has no branch protection or repository ruleset, so the main-to-Replit sync can update it directly. Keep promotions to `main` in reviewed pull requests; do not bypass its checks or approval requirement.
