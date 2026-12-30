# Open behavior questions

These are the questions from the December 2026 review (`REVIEW.md`, now removed) that the code still showed when it was re-checked on December 22, 2026. Some may be on purpose. The full review, including its research notes and recommendations, is in git history.

The check was done by reading the code, not by using the running app.

All twelve were answered on December 30, 2026.

| # | Question | Decision |
|---|---|---|
| 1 | A failed delete could remove a restored ingredient name again | Fixed: the restore is retried until the server accepts it |
| 2 | Dismissing a sync error could hide unsent edits | The unsent warning stays; Dismiss only clears other errors |
| 3 | "Unsaved edits are not confirmed" hid after six seconds | Stays until confirmed or tapped |
| 4 | PIN off made everyone a supervisor | With no PIN, only supervisor roles are supervisors. The PIN gives temporary supervisor permissions (not password-reset approval) until exit or five idle minutes; one shared PIN |
| 5 | Supervisor accounts never type the PIN | Kept |
| 6 | "Edit production rules" could not edit recipe setup | It can now |
| 7 | Quality photo history needed the inventory permission | Inventory or quality management permission |
| 8 | Anyone could record substitutions | Supervisor, manager or QC manager (the review incidents permission) |
| 9 | Rejecting a recipe change left it in production | Renamed to "Flag for follow-up" |
| 10 | Rejecting an import did not undo it | Renamed the same way |
| 11 | Closing "Case counts changed" dropped the choice | A reminder stays until a choice is made |
| 12 | Multi-file review was lost on reload | Kept on the device until finished or sign-out |
