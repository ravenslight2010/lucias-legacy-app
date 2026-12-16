#!/usr/bin/env bash
set -euo pipefail

# Disable pnpm's automatic version installer as defense-in-depth and use the
# workspace-aligned pnpm release directly.
export npm_config_manage_package_manager_versions=false
exec pnpm "$@"
