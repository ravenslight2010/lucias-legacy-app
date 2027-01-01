# Replit documentation search evidence

**Search date:** 2026-12-31
**Method:** `searchReplitDocs` with the queries below; this is a search-result summary, not a full-page capture.

## Agent Skills

- Query: “What do Replit Agent Skills do, and can they run scheduled GitHub branch synchronization in the background?”
- Page: [Agent Skills](https://docs.replit.com/features/agent/skills)
- Page: [Agent skills](https://docs.replit.com/learn/agent-skills)
- Official documentation search result: Agent Skills provide reusable instructions, patterns, and specialized knowledge; Agent loads the full skill when relevant. The docs do not say skills run scheduled jobs.

## Routines

- Query: “Can Agent Skills run recurring background work, or are they reusable instructions only?”
- Page: [Routines](https://docs.replit.com/chat/routines)
- Official documentation search result: A Routine schedules recurring work from a chat and returns results to that chat; it can use connected tools. The docs do not specify whether it can run Git commands or push GitHub branches.

## Repository access

- Query: “Can Replit Routines execute Git commands or push GitHub branches on a schedule, and what approvals or permissions apply?”
- Page: [Manage repository access](https://docs.replit.com/build/code/manage-repository-access)
- Official documentation search result: Replit’s GitHub connection can push branches when requested and permitted. The documentation does not establish that a Routine can safely perform scheduled branch pushes.

## Research limit

These results support the distinction between reusable instructions and scheduled work. They do not prove that scheduled Git synchronization is supported or safe; verify any Routine-based Git operation in a disposable branch before relying on it.
