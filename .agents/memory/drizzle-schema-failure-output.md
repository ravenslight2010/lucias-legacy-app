---
name: Drizzle schema failure output
description: Drizzle Kit's noninteractive CLI can omit the underlying connection error while still failing a schema pull.
---

When testing a deliberately unreachable `DATABASE_URL`, do not require Drizzle Kit's redirected log to contain `ECONNREFUSED` or another socket error. Verify that the test-only config marker ran, that the CLI reached the database-pull progress message, and that the command returned nonzero.

**Why:** The same injected failure returned exit code 1 locally and on a Windows Actions runner, but the redirected non-TTY log contained the progress message and no low-level connection error.

**How to apply:** Use the stable progress output and an explicit synthetic target marker to prove the failure path reached schema introspection. Avoid weakening the assertion to accept unrelated setup failures.
