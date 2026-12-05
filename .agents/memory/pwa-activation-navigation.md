---
name: PWA activation and navigation
description: Browser and Vite PWA timing assumptions that can strand updates or reload before work is safe.
---

Do not assume a registration-based update helper can see a worker merely because its state is installed. That state event can precede registration.waiting. Observe the exact worker's actual activation rather than treating a resolved helper call as success.

**Why:** A helper can legitimately do nothing in that interval, leaving an installed worker stranded until the bounded activation stage fails.

Do not rely on updateServiceWorker(false) to prevent navigation. The installed Vite PWA client ignores that argument; its controlling callback invokes onNeedReload, or reloads directly if none is provided.

**Why:** Existing update-helper patterns from other versions can bypass this app's protection for unsaved work, active runs, and pending sync.

**How to apply:** Recheck the installed registration client's behavior before changing the integration. Treat worker activation and reload permission separately, retain final safety checks, and leave the coordinator responsible for navigation.

A delivered activation message can still stall inside Chromium. Its old-worker shutdown/restart race can restore the ordinary idle timeout, leaving skipWaiting pending even without unfinished JavaScript event promises.

**Why:** Chromium issue https://issues.chromium.org/40747492 documents this distinction, including cases where DevTools force activation works while the production message path does not. Assuming a missing listener in that situation leads to the wrong fix.

**How to apply:** Distinguish message delivery from browser lifecycle progress. Keep real activation and next-document identity checks; DevTools forcing is diagnostic evidence, not a valid passing handoff. Do not extend release-test deadlines to conceal the stall.

An announced ready phase is not proof that discovery has finished releasing its operation ownership.

**Why:** An explicit update request in the ready-notification window was discarded while discovery still owned the busy flag, leaving the button apparently unresponsive.

**How to apply:** Join the active discovery promise before deciding whether to accept a manual request, regardless of its published phase. Preserve cancellation, single-handoff ownership and all work-safety checks.
