---
name: Sync mutation evidence
description: How to distinguish canonical content changes from transport and storage outcomes in recovery regressions.
---

Recovery integrity checks must compare authoritative canonical documents or fingerprints, including their conflict-resolution metadata.

**Why:** A response-cache miss can return a full document without changing saved content. Conversely, the storage layer can write an identical document. Treating either signal alone as a content mutation gave misleading regression results.

**How to apply:** Keep cache and storage outcomes as diagnostics. For a read-mostly peer recovery, compare its acknowledged canonical fingerprints with the active editor's acknowledged documents. Do not ignore version stamps merely because visible form values match; phantom stamps can affect lost-update protection.

Delayed form saves own only their changed fields, not their entire captured render.

**Why:** Two browsers repeatedly restored old recipe weights over an acknowledged manager edit when an unrelated delayed form write republished its whole snapshot.

**How to apply:** Rebase the captured baseline-to-edit field delta onto the latest durable values. Treat catalog ID enrichment separately, including when it accompanies a genuine counter edit, so it cannot restore stale quantities.

An optimistic display does not prove the rendered record has adopted the acknowledged write version.

**Why:** A rapid second mix-amount edit carried the old version after the first save succeeded, so the server correctly rejected it as stale.

**How to apply:** Sequence inline edits through acknowledgement and retain the newer own canonical version across render lag. Never turn a foreign stale-write rejection into an automatic overwrite; retain the draft for an explicit reviewed retry.

The live-form edit fence starts when a local edit is recognized, not when its delayed durable save completes.

**Why:** An old acknowledgement reset a newly selected applicator during the debounce window; that reset was then republished as a fresh edit.

**How to apply:** Protect pending UI intent immediately while keeping version stamps at the actual durability boundary. Explicit canonical rejection/rebase adoption must retain its authority.

Timer deadline advances are not interchangeable with produced case counts across foreground recovery.

**Why:** Recovery intentionally establishes a fresh client baseline without replaying hidden time. Treating its timer re-arm as production falsely required cases that no accepted client mutation produced.

**How to apply:** Separate server catch-up interval evidence from client continuation. For a client continuation, verify every accepted paired mutation forms a contiguous chain from the corrected canonical total, no server case claim intervenes, the delta stays within elapsed cadence, and the exact resulting total survives reload.

A captured server frame does not prevent later acknowledged client consumption, even at a frozen test clock.

**Why:** A reconnect test compared a live row with an older server projection after legitimate tray and batch claims had already been accepted.

**How to apply:** Preserve the exact captured baseline and continue it only through accepted, revision-ordered, same-run and same-generation mutation evidence. Validate both from/to continuity and the accepted response counters; do not replace exact counts with a range or treat unknown changes as legitimate continuation.

Validate a deferred run control's original owner before any fence can defer it again.

**Why:** A Stop captured for one run could be requeued for the newly selected run when that run had pending writes. A Stop during form loading could also disappear before reaching the existing deferral logic.

**How to apply:** Capture the displayed run identity in the button callback and retain it through form loading, adoption and write fences. Cancel with visible feedback if selection changes; never reinterpret the old action as a new command for the selected run.

Claim sequences measure accepted claims, not physical case totals, and browser coordination and worker bookkeeping are not independent counters to add.

**Why:** A delayed browser can legitimately coalesce multiple elapsed case intervals into one claim. Summing the two sequence views double-counts server-owned claims and can hide an ownership handoff error.

**How to apply:** Inspect accepted mutations, generation identity, and physical deadlines before changing an expected counter. Keep controlled one-interval, duplicate-beat, correction-hold, and reload assertions exact; distinguish a late worker adopting a correction from a genuine duplicated increment.

A zero-claim worker beat alone does not prove missing work, and a bootstrap advisory lease is not the persisted worker timer.

**Why:** Manual stock corrections deliberately invalidate the old register until a visible client establishes current-generation ownership. Separately, a freshly rearmed worker can have a different phase from a run-start advisory schedule. Either can make a test's assumed worker claim invalid without losing canonical stock.

**How to apply:** For a wake-alignment scenario that does not pin ownership, require an actual accepted current-generation claim from the legitimate owner and a canonical stock delta. For a worker-only scenario, establish valid worker ownership and retain its worker-only assertion; do not substitute client claims. Drive deterministic fixture beats from persisted arms rather than advisory deadlines.

Native WebKit fetch diagnostics do not identify the request method. Treat a sync-path error as a possible write, not automatically as a cancelled read.

**Why:** Exit-time fetch attempts can fail without appearing in the browser request stream. A nearby HTTP 200 at the same URL does not establish which attempt produced a methodless native error.

**How to apply:** Keep online write diagnostics as failures unless that same attempt is uniquely identified and independently acknowledged; URL and timing alone are insufficient. Never cancel durable writes just to remove a diagnostic. Read-only exceptions must also fail closed if another HTTP method used the same URL.

PostgreSQL JSON object order is not evidence of a local edit. Also distinguish an absent versioned configuration register from the form's populated defaults.

**Why:** Identical break schedules and identical clocks returned with different object key order, producing an extra stale-base conflict. Separately, a sparse baseline that omits the schedule makes the form's disabled defaults an additional unstamped intent.

**How to apply:** Compare JSON objects by values while preserving array order and clock ownership. A single-field recovery fixture must seed the versioned configuration represented by the form; do not loosen its conflict count or discard real register changes to compensate.

Receiving unchanged deletion metadata is not a new edit. Real local delete/re-add stamps must enter the durable queue at mutation time, not depend on a later sync echo.

**Why:** Two tabs can repeatedly re-save identical tombstones after each other's canonical snapshots, keeping pending writes nonzero even while every request succeeds.

**How to apply:** Keep lifecycle/write fences enforced, compare metadata by values before notifying the write-through hook, and preserve immediate delivery for genuinely newer local stamps.

Ordinary form autosave owns actual changes between observed form snapshots, not every difference between an old form and newer durable canonical data. Command-owned timer anchors and correction metadata are never ordinary edits.

**Why:** Canonical adoption can precede an awaited profile-to-form refresh. Treating the temporarily unchanged form as an edit both re-published old recipe quantities and repeatedly restamped a server-confirmed batch anchor, keeping the write queue busy.

**How to apply:** Coalesce genuinely changed fields across the durable delay, preserve unrelated newer canonical values, and retire adopted or undone edits. Keep the original form values as the edit baseline so ingredient-ID enrichment cannot restore old quantities over a newer recipe. Preserve explicit correction commands and all lifecycle fences.

Normalize canonical fields before treating a merged snapshot as a local divergence.

**Why:** A sparse server run can omit a counter that the client always stores as zero; comparing the unnormalized shapes falsely marked the snapshot stale and triggered an unnecessary write.

**How to apply:** Compare accepted values with the same normalized canonical shape used for persistence. Keep genuine pending edits distinct from client-only defaults.

Lost-acknowledgment recovery checks must track the original pending intent identity and canonical revision, not only the edited field value.

**Why:** After a committed daily-sync reply is aborted and the page reloads, a subsequent unrelated boot-time push can briefly write a fresh pending record carrying the same already-committed field value. Matching only by field value can mistake that fresh record for an uncleared original intent even when canonical state converged and the server revision did not advance.

**How to apply:** Capture the server's accepted canonical revision on the intercepted write and the original pending intent ID before reload. Verify separately that transport stays live while pending writes remain nonzero before reload, that a peer converges independently, and that after reload the original pending intent ID is cleared while the canonical revision remains unchanged.
