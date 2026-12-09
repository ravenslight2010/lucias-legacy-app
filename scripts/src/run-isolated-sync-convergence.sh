#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
spec="${1:-src/routes/sync.convergence.integration.test.ts}"
if [[ "$spec" != "src/routes/sync.convergence.integration.test.ts" ]]; then
  echo "Only the isolated sync-convergence integration spec is permitted." >&2
  exit 2
fi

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

tmp_dir="$(mktemp -d "${TMPDIR:-/tmp}/run-calc-sync-convergence.XXXXXX")"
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

port="$(node -e 'const net = require("node:net"); const server = net.createServer(); server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });')"
database="sync_convergence_test_$$"
database_url="postgresql://postgres@127.0.0.1:${port}/${database}"

"$initdb_bin" -D "$data_dir" --username=postgres --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
"$pg_ctl_bin" -D "$data_dir" \
  -o "-h 127.0.0.1 -p $port -k $socket_dir -c listen_addresses=127.0.0.1" \
  -l "$tmp_dir/postgres.log" -w start
"$createdb_bin" --host=127.0.0.1 --port="$port" --username=postgres "$database"

export DATABASE_URL="$database_url"
export NODE_ENV=test
export SYNC_CONVERGENCE_DISPOSABLE_DB=1
export E2E_TEST_DB=1
export E2E_APPROVED_DESTRUCTIVE_MODE=1
# Child setup invokes pnpm directly; prevent the host's older pnpm from
# recursively attempting to install the workspace-pinned package manager.
export npm_config_manage_package_manager_versions=false

bash scripts/src/run-project-pnpm.sh \
  --filter @workspace/api-server exec vitest run "$spec"
