#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
spec="${1:-src/routes/sync.convergence.integration.test.ts}"
if [[ "$spec" != "src/routes/sync.convergence.integration.test.ts" ]]; then
  echo "Only the isolated sync-convergence integration spec is permitted." >&2
  exit 2
fi

cd "$repo_root"
source "$repo_root/scripts/src/isolated-postgres.sh"
isolated_postgres_prepare run-calc-sync-convergence
port="$(isolated_postgres_allocate_ports 1)"
database="sync_convergence_test_$$"
isolated_postgres_start "$database" "$port"

export DATABASE_URL="$ISOLATED_POSTGRES_DATABASE_URL"
export NODE_ENV=test
export SYNC_CONVERGENCE_DISPOSABLE_DB=1
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
# Child setup invokes pnpm directly; prevent the host's older pnpm from
# recursively attempting to install the workspace-pinned package manager.
export npm_config_manage_package_manager_versions=false

bash scripts/src/run-project-pnpm.sh \
  --filter @workspace/api-server exec vitest run "$spec"
