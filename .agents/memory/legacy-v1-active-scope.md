---
name: Legacy V1 active scope
description: The owner selected the legacy V1 repository as the active development target, without authorizing a production cutover.
---

The owner selected `lucias-legacy-app` as the active application to strengthen.
That choice identifies the development target only; it does not authorize
moving production data or credentials, changing live routing, or publishing.
Keep V2/V3 changes separate unless the owner explicitly requests them.

**Why:** The legacy repository was archived without production database contents
or credentials, and “make it active” did not specify a data migration or release.

**How to apply:** Scope feature work to the legacy repository. Treat production
data migration, live routing, and deployment as separate decisions requiring
current evidence and explicit approval.
