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

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/run-calc-webkit-ci.XXXXXX")"
data_dir="$tmp_dir/data"
socket_dir="$tmp_dir/socket"
mkdir -p "$socket_dir"

cleanup() {
  if [[ -s "$data_dir/postmaster.pid" ]]; then
    if ! "$pg_ctl_bin" -D "$data_dir" -m fast -w stop >/dev/null 2>&1; then
      "$pg_ctl_bin" -D "$data_dir" -m immediate -w stop >/dev/null 2>&1 || true
    fi
  fi
  rm -rf -- "$tmp_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ports="$(node -e '
  const net = require("node:net");
  const servers = [];
  const values = [];
  function reserve() {
    const server = net.createServer();
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      values.push(server.address().port);
      if (values.length === 3) {
        console.log(values.join(" "));
        for (const active of servers) active.close();
      } else {
        reserve();
      }
    });
  }
  reserve();
')"
read -r database_port api_port web_port <<<"$ports"
database="webkit_e2e_$$"
database_url="postgresql://postgres@127.0.0.1:${database_port}/${database}"
api_url="http://127.0.0.1:${api_port}"
web_url="http://127.0.0.1:${web_port}"

# Every process in this run receives this one generated database URL. Do not
# inherit application or production credentials into the disposable API.
export DATABASE_URL="$database_url"
export NODE_ENV=test
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
export RELEASE_BROWSER_LOCAL_SERVERS=1
export RELEASE_BROWSER_API_PORT="$api_port"
export RELEASE_BROWSER_WEB_PORT="$web_port"
export PLAYWRIGHT_API_BASE_URL="$api_url"
export PLAYWRIGHT_BASE_URL="$web_url"
export STAFF_SIGNUP_CODE=local-webkit-disposable-signup-code
export AUTH_TOKEN_SECRET=local-webkit-disposable-session-secret
export SESSION_SECRET=local-webkit-disposable-session-secret
unset INITIAL_MANAGER_USERNAME INITIAL_MANAGER_ACCESS_CODE
# Child setup invokes pnpm directly; prevent the host's older pnpm from
# recursively attempting to install the workspace-pinned package manager.
export npm_config_manage_package_manager_versions=false

"$initdb_bin" -D "$data_dir" --username=postgres \
  --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
"$pg_ctl_bin" -D "$data_dir" \
  -o "-h 127.0.0.1 -p $database_port -k $socket_dir -c listen_addresses=127.0.0.1" \
  -l "$tmp_dir/postgres.log" -w start
"$createdb_bin" --host=127.0.0.1 --port="$database_port" \
  --username=postgres "$database"

bash scripts/src/run-project-pnpm.sh --filter @workspace/db run push-force
bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator \
  exec playwright test --config playwright.webkit-ci.config.ts \
  "$spec" --grep "$grep_pattern"
