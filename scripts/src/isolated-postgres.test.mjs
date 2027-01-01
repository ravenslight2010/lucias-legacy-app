import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function executable(file, content) {
  writeFileSync(file, content, { mode: 0o755 });
}

for (const outcome of [
  { name: "successful test command", exitCode: 0 },
  { name: "failed test command", exitCode: 7 },
]) {
  test(`isolated PostgreSQL cleanup runs after a ${outcome.name}`, () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "isolated-postgres-helper-test."));
    try {
      const bin = path.join(root, "bin");
      mkdirSync(bin);
      executable(path.join(bin, "initdb"), "#!/bin/sh\nmkdir -p \"$2\"\n");
      executable(path.join(bin, "createdb"), "#!/bin/sh\nexit 0\n");
      executable(path.join(bin, "pg_ctl"), "#!/bin/sh\nprintf '%s\\n' \"$*\" >> \"$FAKE_PG_CTL_LOG\"\nexit 0\n");

      const command = [
        "if command -v cygpath >/dev/null 2>&1; then export TMPDIR=\"$(cygpath -u \"$TMPDIR\")\"; FAKE_PG_BIN=\"$(cygpath -u \"$FAKE_PG_BIN\")\"; FAKE_PG_CTL_LOG=\"$(cygpath -u \"$FAKE_PG_CTL_LOG\")\"; fi",
        "source scripts/src/isolated-postgres.sh",
        "isolated_postgres_resolve_tools() { printf '%s\\t%s\\t%s\\n' \"$FAKE_PG_BIN/initdb\" \"$FAKE_PG_BIN/pg_ctl\" \"$FAKE_PG_BIN/createdb\"; }",
        "isolated_postgres_prepare lifecycle-test || exit 90",
        "ports=$(isolated_postgres_allocate_ports 1) || exit 91",
        "isolated_postgres_start lifecycle_test \"$ports\" || exit 92",
        "if command -v cygpath >/dev/null 2>&1; then printf 'LIFECYCLE_TMP_DIR=%s\\n' \"$(cygpath -w \"$ISOLATED_POSTGRES_TMP_DIR\")\"; else printf 'LIFECYCLE_TMP_DIR=%s\\n' \"$ISOLATED_POSTGRES_TMP_DIR\"; fi",
        `exit ${outcome.exitCode}`,
      ].join("; ");
      const result = spawnSync("bash", ["-c", command], {
        cwd: repoRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
          TMPDIR: root,
          FAKE_PG_BIN: bin,
          FAKE_PG_CTL_LOG: path.join(root, "pg-ctl.log"),
        },
      });

      assert.equal(result.status, outcome.exitCode, result.stderr);
      const tempDir = result.stdout.match(/^LIFECYCLE_TMP_DIR=(.+)$/m)?.[1];
      assert.ok(tempDir, result.stdout);
      assert.equal(path.dirname(tempDir), root);
      assert.equal(readFileSync(path.join(root, "pg-ctl.log"), "utf8").includes("-m fast -w stop"), true);
      assert.equal(existsSync(tempDir), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
