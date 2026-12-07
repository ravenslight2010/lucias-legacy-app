---
name: Browser CI cache measurements
description: GitHub branch scoping and evidence requirements for genuine cold/warm browser-cache comparisons.
---

Run cold/warm cache comparisons on the same GitHub branch and compatible
cache key. An ordinary dispatch on a sibling task branch is not a warm run,
even when another branch has already saved the identical key.

**Why:** GitHub scopes caches by branch; two sibling calibration branches
created separate browser caches with the same key. A successful restore step
only meant the action ran, not that it found a cache.

**How to apply:** Read the actual `cache-hit`/matched-key outputs or job logs
before labeling a result warm. Keep the first successful cache writer and
the subsequent measurement on the same ref. Cache saves can report a
reservation conflict without failing the action when another shard already
owns that key; check the repository's cache inventory rather than assuming
every green save step wrote a new asset.

Full-engine CI artifacts must not include raw Playwright traces unless they are
sanitized first. Traces can serialize HTTP-only session cookies in network
snapshots, even when the test account is disposable. Keep failure screenshots,
error context, and HTML/JSON reports available for shared CI review.

**Why:** A downloaded failed-run trace contained a temporary authenticated
session cookie, so shared browser evidence needed a safer default.

**How to apply:** Keep raw tracing off in GitHub Actions jobs that upload
artifacts. If a focused diagnostic genuinely needs a trace, sanitize it before
upload and keep the unsanitized copy local to the isolated runner.
