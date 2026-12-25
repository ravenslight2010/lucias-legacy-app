# V1 repository review safeguards

Reviewed on 2026-12-06 for
[`ravenslight2010/lucias-legacy-app`](https://github.com/ravenslight2010/lucias-legacy-app).

## Reviewed

- Default branch: `main`.
- The latest successful
  [Legacy automated readiness run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47683114359)
  passed its aggregate result after the workspace, security, browser, mobile, and
  API-load groups completed. At that time, the configured optional device-service
  lane and pull-request-only dependency check were skipped. The current workflow
  calibration removes physical-device-dependent jobs; it does not change branch
  protection or dependency-review behavior.
- CodeRabbit was present as a check provider on PR #21. Its check was skipped,
  so it is not treated as a required status check.
- GitHub lists `ravenslight2010` as the only collaborator with admin access.
  Recent pull requests were opened by that account, and no separate human
  reviewer was identified.
- CodeRabbit's PR #21 comment said automatic reviews were unavailable below
  10 repository stars and that no repository configuration had applied.
  A manual trigger is needed to evaluate this guidance after it reaches `main`.
- Before this change, `main` had no branch protection or repository rulesets.
- Repository settings already had secret scanning and push protection enabled.
- GitHub reported automatic merge disabled.

## Changed

- Added `.coderabbit.yaml` using the documented V2 schema. Reviews are advisory:
  automatic approvals are explicitly disabled, and CodeRabbit is not a required
  merge check.
- Protected `main` by requiring pull requests, the verified
  `Legacy automated readiness result` check, and resolved review conversations.
  The maintainer chose to keep zero required human approvals: the repository
  currently has one listed maintainer and no identified second human reviewer.
  CodeRabbit remains advisory and is not a required approval.
- Force pushes and branch deletion are blocked. Admin enforcement remains off so
  authorized administrators can recover from a misconfiguration.
- Secret scanning, push protection, and automatic-merge settings were left
  unchanged because they were already enabled, enabled, and disabled respectively.

No workflow, application, dependency, release, or deployment settings were changed.
The GitHub credential value was not displayed, written to the repository, or included
in this record.
