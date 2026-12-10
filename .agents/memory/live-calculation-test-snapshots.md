---
name: Live calculation test snapshots
description: Keep browser assertions tied to the exact server calculation frame rendered by the live UI.
---

When a browser test needs an expected live calculation, bind it to the server snapshot the UI actually adopted. Do not compare visible outputs with a separate fresh projection unless the run and snapshot receipt match.

**Why:** server projections advance independently of a page's visible clock. A later API read can be correct for its timestamp while the UI still correctly displays the prior confirmed frame, creating a false mismatch.

**How to apply:** assert the displayed run, server source, snapshot receipt, and captured time, then compare the visible formatting with the calculation from that same frame. Keep independent checks for canonical inputs and operational state.
