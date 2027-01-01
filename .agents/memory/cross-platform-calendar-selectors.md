---
name: Cross-platform calendar selectors
description: Keep browser date selectors stable across operating-system locales.
---

For calendar test selectors, expose and select local date-only keys in `YYYY-MM-DD` form, assembled from the date's local year, month, and day. Keep user-facing labels locale-aware.

**Why:** The same browser matrix runs across Linux, Windows, and macOS, where locale-formatted date labels can differ even when the selected local day is the same.

**How to apply:** Use the stable local ISO key for date attributes and test locators. Do not use `toISOString()` for a date-only key because UTC conversion can shift it to the previous or next local day.
