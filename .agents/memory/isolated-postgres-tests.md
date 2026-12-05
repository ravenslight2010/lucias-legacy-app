---
name: Disposable PostgreSQL tests
description: Portable disposable PostgreSQL setup in Replit and GitHub Actions.
---

When a test runner starts a temporary PostgreSQL cluster, configure
`unix_socket_directories` to a writable directory created for that test run.

**Why:** PostgreSQL startup can fail here because the default `/run/postgresql`
directory is absent, even when the temporary data directory and `initdb` are
valid.

**How to apply:** Use the temporary cluster directory for both server sockets
and cleanup, and keep the cluster isolated from configured development or
production database URLs.

A PostgreSQL service in GitHub Actions does not guarantee that server tools
are on the host PATH. Discover a complete host installation separately.

**Why:** The service container supplies a database over the network, not host
executables. Ubuntu can expose client commands while keeping server binaries
in a versioned directory reported by pg_config.

**How to apply:** Resolve one complete server-tool directory before starting
an isolated cluster, and use the same installation for startup and cleanup.
Do not substitute the project's configured database when local tools are missing.
