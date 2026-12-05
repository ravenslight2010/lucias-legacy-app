---
name: Sync mutation evidence
description: How to distinguish canonical content changes from transport and storage outcomes in recovery regressions.
---

Recovery integrity checks must compare authoritative canonical documents or fingerprints, including their conflict-resolution metadata.

**Why:** A response-cache miss can return a full document without changing saved content. Conversely, the storage layer can write an identical document. Treating either signal alone as a content mutation gave misleading regression results.

**How to apply:** Keep cache and storage outcomes as diagnostics. For a read-mostly peer recovery, compare its acknowledged canonical fingerprints with the active editor's acknowledged documents. Do not ignore version stamps merely because visible form values match; phantom stamps can affect lost-update protection.
