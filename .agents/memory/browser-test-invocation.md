---
name: Browser test command boundaries
description: Avoid Playwright consuming spec paths as extra project names.
---

Put spec paths before Playwright's project option in focused test commands.

**Why:** The variadic project option consumed following spec paths as additional project names, so valid tests never reached collection.

**How to apply:** Pass spec files first, then configuration, project, and grep options. Use the repository's existing configuration names rather than inventing a release configuration.
