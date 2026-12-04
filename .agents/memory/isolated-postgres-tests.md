---
name: Disposable PostgreSQL tests
description: Local PostgreSQL cluster setup for isolated tests in this Replit environment.
---

When a test runner starts a temporary PostgreSQL cluster, configure
`unix_socket_directories` to a writable directory created for that test run.

**Why:** PostgreSQL startup can fail here because the default `/run/postgresql`
directory is absent, even when the temporary data directory and `initdb` are
valid.

**How to apply:** Use the temporary cluster directory for both server sockets
and cleanup, and keep the cluster isolated from configured development or
production database URLs.
