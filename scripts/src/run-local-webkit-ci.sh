#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

if [[ "${1:-}" == "--" ]]; then
  shift
fi
spec="${1:-}"
grep_flag="${2:-}"
grep_pattern="${3:-}"
if [[ "$spec" != e2e/*.spec.ts || ! -f "artifacts/run-calculator/$spec" \
  || "$grep_flag" != "--grep" || -z "$grep_pattern" || "$#" -ne 3 ]]; then
  cat >&2 <<'USAGE'
Usage: test:e2e:webkit-ci:local -- e2e/<one-spec>.spec.ts --grep "<one case>"
This runner accepts exactly one existing spec and one non-empty case pattern.
USAGE
  exit 2
fi

source "$repo_root/scripts/src/isolated-postgres.sh"
isolated_postgres_prepare run-calc-webkit-ci
ports="$(isolated_postgres_allocate_ports 3)"
read -r database_port api_port web_port <<<"$ports"
database="webkit_e2e_$$"
api_url="http://127.0.0.1:${api_port}"
web_url="http://127.0.0.1:${web_port}"
isolated_postgres_start "$database" "$database_port"

# Every process in this run receives this one generated database URL. Do not
# inherit application or production credentials into the disposable API.
export DATABASE_URL="$ISOLATED_POSTGRES_DATABASE_URL"
export NODE_ENV=test
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
export RELEASE_BROWSER_LOCAL_SERVERS=1
export RELEASE_BROWSER_API_PORT="$api_port"
export RELEASE_BROWSER_WEB_PORT="$web_port"
export PLAYWRIGHT_API_BASE_URL="$api_url"
export PLAYWRIGHT_BASE_URL="$web_url"
export PLAYWRIGHT_WEBKIT_FOCUSED_LOCAL=1
export STAFF_SIGNUP_CODE=local-webkit-disposable-signup-code
export AUTH_TOKEN_SECRET=local-webkit-disposable-session-secret
export SESSION_SECRET=local-webkit-disposable-session-secret
unset INITIAL_MANAGER_USERNAME INITIAL_MANAGER_ACCESS_CODE
# Child setup invokes pnpm directly; prevent the host's older pnpm from
# recursively attempting to install the workspace-pinned package manager.
export npm_config_manage_package_manager_versions=false

bash scripts/src/run-project-pnpm.sh --filter @workspace/db run push-force
bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator \
  exec playwright test --config playwright.webkit-ci.config.ts \
  "$spec" --grep "$grep_pattern"
