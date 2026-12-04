#!/usr/bin/env bash
set -euo pipefail

# Disable pnpm's automatic version installer: it recurses in the imported
# project's Nix environment. dlx uses the pinned release and caches it locally.
export npm_config_manage_package_manager_versions=false
exec pnpm dlx pnpm@12.21.0 "$@"
