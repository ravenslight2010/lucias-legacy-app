#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
playwright_config=""
playwright_args=()
while (($#)); do
  case "$1" in
    --playwright-config=*)
      playwright_config="${1#*=}"
      shift
      ;;
    --playwright-config)
      if (($# < 2)); then
        echo "--playwright-config requires a file name." >&2
        exit 2
      fi
      playwright_config="$2"
      shift 2
      ;;
    --)
      shift
      playwright_args+=("$@")
      break
      ;;
    *)
      playwright_args+=("$1")
      shift
      ;;
  esac
done

if [[ ! "$playwright_config" =~ ^[A-Za-z0-9._-]+\.config\.ts$ ]]; then
  echo "Provide a Playwright config file name with --playwright-config." >&2
  exit 2
fi
config_path="$repo_root/artifacts/run-calculator/$playwright_config"
if [[ ! -f "$config_path" ]]; then
  echo "Playwright config was not found in artifacts/run-calculator." >&2
  exit 2
fi

cd "$repo_root"
postgres_tools="$(node --input-type=module -e '
  import { resolvePostgresTools } from "./scripts/src/postgres-tools.mjs";
  const tools = resolvePostgresTools();
  console.log([tools.initdb, tools.pg_ctl, tools.createdb].join("\t"));
')"
IFS=$'\t' read -r initdb_bin pg_ctl_bin createdb_bin <<<"$postgres_tools"
for tool in "$initdb_bin" "$pg_ctl_bin" "$createdb_bin"; do
  if [[ ! -x "$tool" ]]; then
    echo "Required PostgreSQL server tool is unavailable: $tool" >&2
    exit 2
  fi
done

free_port() {
  node -e 'const net=require("node:net"); const server=net.createServer(); server.listen(0,"127.0.0.1",()=>{console.log(server.address().port);server.close();});'
}

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/run-calc-browser-suite.XXXXXX")"
data_dir="$tmp_dir/data"
socket_dir="$tmp_dir/socket"
mkdir -p "$socket_dir"
database_port="$(free_port)"
api_port="$(free_port)"
web_port="$(free_port)"
database="run_calc_browser_e2e_$$"

cleanup() {
  if [[ -d "$data_dir" ]]; then
    "$pg_ctl_bin" -D "$data_dir" -m fast -w stop >/dev/null 2>&1 || true
  fi
  rm -rf -- "$tmp_dir"
}
trap cleanup EXIT

export DATABASE_URL="postgresql://postgres@127.0.0.1:${database_port}/${database}"
export NODE_ENV=test
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
export RELEASE_BROWSER_LOCAL_SERVERS=1
export RELEASE_BROWSER_API_PORT="$api_port"
export RELEASE_BROWSER_WEB_PORT="$web_port"
export PLAYWRIGHT_API_BASE_URL="http://127.0.0.1:${api_port}"
export PLAYWRIGHT_BASE_URL="http://127.0.0.1:${web_port}"
export STAFF_SIGNUP_CODE=ci-disposable-staff-code
export AUTH_TOKEN_SECRET=ci-only-disposable-session-key-not-for-production
export SESSION_SECRET=ci-only-disposable-session-key-not-for-production
export npm_config_manage_package_manager_versions=false
export BUILD_IDENTITY_MODE=development
if [[ -z "${PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH:-}" ]]; then
  chromium_bin="$(command -v chromium || command -v chromium-browser || command -v google-chrome || true)"
  if [[ -n "$chromium_bin" ]]; then
    export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$chromium_bin"
  fi
fi

"$initdb_bin" -D "$data_dir" --username=postgres \
  --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
"$pg_ctl_bin" -D "$data_dir" \
  -o "-h 127.0.0.1 -p $database_port -k $socket_dir -c listen_addresses=127.0.0.1" \
  -l "$tmp_dir/postgres.log" -w start
"$createdb_bin" --host=127.0.0.1 --port="$database_port" \
  --username=postgres "$database"

if [[ "${BROWSER_TEST_INSTALL_WEBKIT:-}" == "1" ]]; then
  bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator exec playwright install webkit
fi
bash scripts/src/run-project-pnpm.sh --filter @workspace/db run push

cd "$repo_root/artifacts/run-calculator"
bash ../../scripts/src/run-project-pnpm.sh \
  --filter @workspace/run-calculator exec playwright test \
  --config "$playwright_config" "${playwright_args[@]}"
