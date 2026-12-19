---
name: CI service image registry limits
description: GitHub-hosted service-container pulls can hit registry data quotas even when another image source works.
---

The public ECR mirror for the official PostgreSQL image returned `Data limit exceeded` in hosted CI, while the official Docker Hub `postgres:16` image downloaded successfully in sibling CI jobs.

**Why:** public image mirrors have independent data limits; choosing a mirror to avoid one registry's throttling can introduce a different quota failure.

**How to apply:** inspect the exact pull error and verify an alternate source in a live CI job before changing the registry. Keep the image version and service configuration unchanged, then confirm parallel service jobs can all start.
