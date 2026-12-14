#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

postgres_tools="$(node --input-type=module -e '
  import { resolvePostgresTools } from "./scripts/src/postgres-tools.mjs";
  const tools = resolvePostgresTools();
  console.log([tools.initdb, tools.pg_ctl, tools.createdb].join("\t"));
')"
read -r initdb_bin pg_ctl_bin createdb_bin <<<"$postgres_tools"
for tool in "$initdb_bin" "$pg_ctl_bin" "$createdb_bin"; do
  if [[ ! -x "$tool" ]]; then
    echo "Required PostgreSQL server tool is unavailable: $tool" >&2
    exit 2
  fi
done

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/run-calc-a11y-smoke.XXXXXX")"
data_dir="$tmp_dir/data"
socket_dir="$tmp_dir/socket"
mkdir -p "$socket_dir"

cleanup() {
  if [[ -d "$data_dir" ]]; then
    "$pg_ctl_bin" -D "$data_dir" -m fast -w stop >/dev/null 2>&1 || true
  fi
  rm -rf -- "$tmp_dir"
}
trap cleanup EXIT

free_port() {
  node -e 'const net = require("node:net"); const server = net.createServer(); server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });'
}

database_port="$(free_port)"
api_port="$(free_port)"
web_port="$(free_port)"
database="calculator_a11y_test_$$"
export DATABASE_URL="postgresql://postgres@127.0.0.1:${database_port}/${database}"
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

"$initdb_bin" -D "$data_dir" --username=postgres \
  --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
"$pg_ctl_bin" -D "$data_dir" \
  -o "-h 127.0.0.1 -p $database_port -k $socket_dir -c listen_addresses=127.0.0.1" \
  -l "$tmp_dir/postgres.log" -w start
"$createdb_bin" --host=127.0.0.1 --port="$database_port" \
  --username=postgres "$database"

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
