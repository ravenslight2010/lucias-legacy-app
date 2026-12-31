#!/usr/bin/env bash

isolated_postgres_resolve_tools() {
  local postgres_tools
  postgres_tools="$(node --input-type=module -e '
    import { resolvePostgresTools } from "./scripts/src/postgres-tools.mjs";
    const tools = resolvePostgresTools();
    console.log([tools.initdb, tools.pg_ctl, tools.createdb].join("\t"));
  ')"
  printf '%s\n' "$postgres_tools"
}

isolated_postgres_prepare() {
  local prefix="${1:-isolated-postgres}"
  if [[ ! "$prefix" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "Invalid temporary PostgreSQL directory prefix: $prefix" >&2
    return 2
  fi

  local postgres_tools
  postgres_tools="$(isolated_postgres_resolve_tools)"
  read -r ISOLATED_POSTGRES_INITDB ISOLATED_POSTGRES_PG_CTL \
    ISOLATED_POSTGRES_CREATEDB <<<"$postgres_tools"
  for local_tool in "$ISOLATED_POSTGRES_INITDB" "$ISOLATED_POSTGRES_PG_CTL" \
    "$ISOLATED_POSTGRES_CREATEDB"; do
    if [[ ! -x "$local_tool" ]]; then
      echo "Required PostgreSQL server tool is unavailable: $local_tool" >&2
      return 2
    fi
  done

  ISOLATED_POSTGRES_TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/${prefix}.XXXXXX")"
  ISOLATED_POSTGRES_DATA_DIR="$ISOLATED_POSTGRES_TMP_DIR/data"
  ISOLATED_POSTGRES_SOCKET_DIR="$ISOLATED_POSTGRES_TMP_DIR/socket"
  mkdir -p "$ISOLATED_POSTGRES_SOCKET_DIR"
  trap isolated_postgres_cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
}

isolated_postgres_allocate_ports() {
  local count="${1:-}"
  if [[ ! "$count" =~ ^[1-9][0-9]*$ ]]; then
    echo "Port count must be a positive integer." >&2
    return 2
  fi

  node -e '
    const net = require("node:net");
    const count = Number(process.argv[1]);
    const servers = [];
    const ports = [];
    function fail(error) {
      console.error(`Could not allocate local ports: ${error.message}`);
      for (const server of servers) server.close();
      process.exitCode = 1;
    }
    function reserveNext() {
      const server = net.createServer();
      servers.push(server);
      server.once("error", fail);
      server.listen(0, "127.0.0.1", () => {
        ports.push(server.address().port);
        if (ports.length === count) {
          console.log(ports.join(" "));
          for (const active of servers) active.close();
        } else {
          reserveNext();
        }
      });
    }
    reserveNext();
  ' "$count"
}

isolated_postgres_start() {
  local database="${1:-}"
  local port="${2:-}"
  if [[ ! "${ISOLATED_POSTGRES_TMP_DIR:-}" || ! -d "$ISOLATED_POSTGRES_TMP_DIR" ]]; then
    echo "Prepare the isolated PostgreSQL lifecycle before starting it." >&2
    return 2
  fi
  if [[ ! "$database" =~ ^[A-Za-z0-9_]+$ || ! "$port" =~ ^[0-9]+$ ]]; then
    echo "A valid database name and port are required for isolated PostgreSQL." >&2
    return 2
  fi

  "$ISOLATED_POSTGRES_INITDB" -D "$ISOLATED_POSTGRES_DATA_DIR" --username=postgres \
    --auth-local=trust --auth-host=trust --no-locale --encoding=UTF8
  "$ISOLATED_POSTGRES_PG_CTL" -D "$ISOLATED_POSTGRES_DATA_DIR" \
    -o "-h 127.0.0.1 -p $port -k $ISOLATED_POSTGRES_SOCKET_DIR -c listen_addresses=127.0.0.1" \
    -l "$ISOLATED_POSTGRES_TMP_DIR/postgres.log" -w start
  "$ISOLATED_POSTGRES_CREATEDB" --host=127.0.0.1 --port="$port" \
    --username=postgres "$database"
  ISOLATED_POSTGRES_PORT="$port"
  ISOLATED_POSTGRES_DATABASE="$database"
  ISOLATED_POSTGRES_DATABASE_URL="postgresql://postgres@127.0.0.1:${port}/${database}"
}

isolated_postgres_cleanup() {
  if [[ -n "${ISOLATED_POSTGRES_DATA_DIR:-}" && -d "$ISOLATED_POSTGRES_DATA_DIR" ]]; then
    if ! "$ISOLATED_POSTGRES_PG_CTL" -D "$ISOLATED_POSTGRES_DATA_DIR" \
      -m fast -w stop >/dev/null 2>&1; then
      "$ISOLATED_POSTGRES_PG_CTL" -D "$ISOLATED_POSTGRES_DATA_DIR" \
        -m immediate -w stop >/dev/null 2>&1 || true
    fi
  fi
  if [[ -n "${ISOLATED_POSTGRES_TMP_DIR:-}" ]]; then
    rm -rf -- "$ISOLATED_POSTGRES_TMP_DIR"
  fi
}
