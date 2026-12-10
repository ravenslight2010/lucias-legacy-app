---
name: Live calculation test snapshots
description: Keep browser assertions tied to the exact server calculation frame rendered by the live UI.
---

When a browser test needs an expected live calculation, bind it to the frame the UI is rendering. If the provider adopted a server calc, compare against that exact receipt; if it is using local fallback after wake, compare against the exact wake response. Do not compare against a separate fresh projection unless the run and receipt match.

**Why:** server projections advance independently of a page's visible clock. A later API read can be correct for its timestamp while the UI still correctly displays the prior confirmed frame, creating a false mismatch.

**How to apply:** assert the displayed run and source, then compare formatted output with the server receipt or wake response selected by that source. Keep independent checks for canonical inputs and operational state.
