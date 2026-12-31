import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const scriptPath = fileURLToPath(new URL("./sync-main-to-replit.mjs", import.meta.url));
const git = (cwd, args, env = {}) => execFileSync("git", args, {
  cwd,
  encoding: "utf8",
  env: { ...process.env, ...env },
  stdio: ["ignore", "pipe", "pipe"],
}).trim();

function createFixture({ conflict = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sync-main-to-replit-"));
  const remote = join(root, "remote.git");
  const seed = join(root, "seed");
  const worker = join(root, "worker");
  const summary = join(root, "summary.md");
  const output = join(root, "output.txt");
  writeFileSync(summary, "");
  writeFileSync(output, "");
  mkdirSync(seed, { recursive: true });
  git(root, ["init", "--bare", remote]);
  git(root, ["clone", remote, seed]);
  git(seed, ["config", "user.name", "Sync test"]);
  git(seed, ["config", "user.email", "sync-test@example.invalid"]);
  git(seed, ["checkout", "-b", "main"]);
  writeFileSync(join(seed, "shared.txt"), "base\n");
  git(seed, ["add", "shared.txt"]);
  git(seed, ["commit", "-m", "base"]);
  git(seed, ["push", "origin", "main"]);
  git(seed, ["checkout", "-b", "Replit"]);
  if (conflict) {
    writeFileSync(join(seed, "shared.txt"), "Replit version\n");
    git(seed, ["commit", "-am", "Replit edit"]);
  } else {
    writeFileSync(join(seed, "replit-only.txt"), "bridge change\n");
    git(seed, ["add", "replit-only.txt"]);
    git(seed, ["commit", "-m", "Replit-only change"]);
  }
  git(seed, ["push", "origin", "Replit"]);
  git(seed, ["checkout", "main"]);
  writeFileSync(join(seed, "shared.txt"), conflict ? "main version\n" : "base\n");
  writeFileSync(join(seed, "main-only.txt"), "main change\n");
  git(seed, ["add", "shared.txt", "main-only.txt"]);
  git(seed, ["commit", "-m", "main change"]);
  git(seed, ["push", "origin", "main"]);
  git(root, ["clone", remote, worker]);
  const env = {
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_OUTPUT: output,
  };
  return { root, remote, worker, summary, output, env };
}

test("Replit sync merges main, preserves both histories, and does not create another merge on rerun", () => {
  const fixture = createFixture();
  try {
    const initialReplit = git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]).split(/\s+/)[0];
    execFileSync(process.execPath, [scriptPath], { cwd: fixture.worker, env: { ...process.env, ...fixture.env } });

    const mergeLine = git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]);
    const mergedTip = mergeLine.split(/\s+/)[0];
    assert.notEqual(mergedTip, initialReplit);
    const parents = git(fixture.worker, ["show", "-s", "--format=%P", mergedTip]).split(" ");
    assert.equal(parents.length, 2, "the bridge update must retain a two-parent merge commit");
    assert.ok(git(fixture.worker, ["show", `${mergedTip}:main-only.txt`]));
    assert.ok(git(fixture.worker, ["show", `${mergedTip}:replit-only.txt`]));
    assert.match(readFileSync(fixture.summary, "utf8"), /Replit sync: updated/);
    assert.match(readFileSync(fixture.output, "utf8"), /updated=true/);

    execFileSync(process.execPath, [scriptPath], { cwd: fixture.worker, env: { ...process.env, ...fixture.env } });
    assert.equal(git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]).split(/\s+/)[0], mergedTip);
    assert.match(readFileSync(fixture.summary, "utf8"), /Replit sync: already current/);
    assert.match(readFileSync(fixture.output, "utf8"), /updated=false/);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("Replit sync aborts conflicts and leaves the remote bridge untouched", () => {
  const fixture = createFixture({ conflict: true });
  try {
    const initialReplit = git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]).split(/\s+/)[0];
    let failure;
    try {
      execFileSync(process.execPath, [scriptPath], { cwd: fixture.worker, env: { ...process.env, ...fixture.env } });
    } catch (error) {
      failure = error;
    }
    assert.ok(failure, "conflicting changes must fail instead of pushing");
    assert.equal(git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]).split(/\s+/)[0], initialReplit);
    assert.equal(git(fixture.worker, ["status", "--porcelain"]), "", "the failed merge must be aborted");
    assert.match(readFileSync(fixture.summary, "utf8"), /Replit sync stopped: merge conflict/);
    assert.match(readFileSync(fixture.summary, "utf8"), /shared\.txt/);
    assert.match(readFileSync(fixture.output, "utf8"), /updated=false/);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("Replit sync stops when the target branch moves after fetch", {
  skip: process.platform === "win32" ? "uses a temporary Git executable wrapper" : false,
}, () => {
  const fixture = createFixture();
  const intruder = join(fixture.root, "intruder");
  const bin = join(fixture.root, "bin");
  const marker = join(fixture.root, "remote-moved");
  const wrapper = join(bin, "git");
  try {
    git(fixture.root, ["clone", fixture.remote, intruder]);
    git(intruder, ["checkout", "-b", "Replit", "--track", "origin/Replit"]);
    git(intruder, ["config", "user.name", "Concurrent writer"]);
    git(intruder, ["config", "user.email", "concurrent@example.invalid"]);
    writeFileSync(join(intruder, "concurrent.txt"), "another writer\n");
    git(intruder, ["add", "concurrent.txt"]);
    git(intruder, ["commit", "-m", "concurrent bridge update"]);
    const concurrentTip = git(intruder, ["rev-parse", "HEAD"]);

    mkdirSync(bin);
    const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    writeFileSync(wrapper, [
      "#!/bin/sh",
      'if [ "$1" = "ls-remote" ] && [ ! -e "$SYNC_STALE_TIP_MARKER" ]; then',
      '  : > "$SYNC_STALE_TIP_MARKER"',
      '  "$SYNC_REAL_GIT" -C "$SYNC_INTRUDER" push origin HEAD:refs/heads/Replit >/dev/null',
      "fi",
      'exec "$SYNC_REAL_GIT" "$@"',
      "",
    ].join("\n"));
    chmodSync(wrapper, 0o755);
    const staleTipEnv = {
      ...process.env,
      ...fixture.env,
      PATH: `${bin}${process.platform === "win32" ? ";" : ":"}${process.env.PATH}`,
      SYNC_STALE_TIP_MARKER: marker,
      SYNC_REAL_GIT: realGit,
      SYNC_INTRUDER: intruder,
    };
    let failure;
    try {
      execFileSync(process.execPath, [scriptPath], { cwd: fixture.worker, env: staleTipEnv });
    } catch (error) {
      failure = error;
    }
    assert.ok(failure, "a stale fetched target must stop the workflow before pushing");
    assert.equal(git(fixture.worker, ["ls-remote", "origin", "refs/heads/Replit"]).split(/\s+/)[0], concurrentTip);
    assert.match(readFileSync(fixture.summary, "utf8"), /Replit sync stopped: a remote branch moved/);
    assert.match(readFileSync(fixture.output, "utf8"), /updated=false/);
  } finally {
    rmSync(fixture.root, { recursive: true, force: true });
  }
});
