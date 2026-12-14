---
name: Hidden worktree file serving
description: Why Express SPA fallback tests can fail only in a hidden worktree.
---

When serving a fixed application-shell file, use a relative filename with an explicit trusted root rather than an absolute path.

**Why:** A worktree under `.local/` caused Express `sendFile` to return 404 even when the target file existed. Its default dotfile filtering inspects the absolute path. Static middleware rooted at the build directory succeeded, which made the homepage work while direct client routes failed. The same absolute-path call succeeded only when its hidden ancestors were removed from the served path.

**How to apply:** Reproduce file-serving errors with a direct HTTP request before changing browser expectations or route matching. Do not broadly allow dotfiles; retain the trusted root boundary.
