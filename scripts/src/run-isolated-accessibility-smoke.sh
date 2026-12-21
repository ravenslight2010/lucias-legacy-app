#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

source "$repo_root/scripts/src/isolated-postgres.sh"
isolated_postgres_prepare run-calc-a11y-smoke
read -r database_port api_port web_port <<<"$(isolated_postgres_allocate_ports 3)"
database="calculator_a11y_test_$$"
isolated_postgres_start "$database" "$database_port"
export DATABASE_URL="$ISOLATED_POSTGRES_DATABASE_URL"
export NODE_ENV=test
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
export RELEASE_BROWSER_LOCAL_SERVERS=1
export RELEASE_BROWSER_API_PORT="$api_port"
export RELEASE_BROWSER_WEB_PORT="$web_port"
export PLAYWRIGHT_API_BASE_URL="http://127.0.0.1:${api_port}"
export PLAYWRIGHT_BASE_URL="http://127.0.0.1:${web_port}"
export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="${PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH:-$(command -v chromium || command -v chromium-browser || command -v google-chrome)}"
export STAFF_SIGNUP_CODE=ci-disposable-staff-code
export AUTH_TOKEN_SECRET=ci-only-disposable-session-key-not-for-production
export SESSION_SECRET=ci-only-disposable-session-key-not-for-production
# Keep the host's package-manager auto-download behavior from recursing into pnpm.
export npm_config_manage_package_manager_versions=false

bash scripts/src/run-project-pnpm.sh --filter @workspace/db run push
if [[ -n "${A11Y_SMOKE_GREP:-}" || -n "${A11Y_SMOKE_PROJECT:-}" ]]; then
  playwright_args=(--config playwright.a11y.config.ts)
  if [[ -n "${A11Y_SMOKE_GREP:-}" ]]; then
    playwright_args+=(--grep "$A11Y_SMOKE_GREP")
  fi
  if [[ -n "${A11Y_SMOKE_PROJECT:-}" ]]; then
    playwright_args+=(--project "$A11Y_SMOKE_PROJECT")
  fi
  bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator \
    exec playwright test "${playwright_args[@]}"
else
  bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator run test:e2e:a11y
fi
