import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const REMOTE_REFS = [
  "refs/heads/main:refs/remotes/origin/main",
  "refs/heads/Replit:refs/remotes/origin/Replit",
];

export class BranchDriftCheckError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "BranchDriftCheckError";
  }
}

export function parseRevListCounts(output) {
  const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(output);
  if (!match) {
    throw new BranchDriftCheckError(
      `Unexpected git rev-list count output: ${JSON.stringify(output)}`,
    );
  }
  return { leftOnly: Number(match[1]), rightOnly: Number(match[2]) };
}

export function formatCountSummary({
  leftName,
  rightName,
  leftOnly,
  rightOnly,
}) {
  return `${leftName} ahead: ${leftOnly}; behind: ${rightOnly} (${rightName})`;
}

function runGit(args, cwd = process.cwd()) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function getCommitSha(ref, git) {
  try {
    const sha = git(["rev-parse", "--verify", `${ref}^{commit}`]);
    if (!/^[0-9a-f]{40,64}$/i.test(sha)) {
      throw new Error(`Git returned an invalid commit SHA for ${ref}.`);
    }
    return sha;
  } catch (error) {
    throw new BranchDriftCheckError(
      `Required branch ref is missing or invalid: ${ref}`,
      { cause: error },
    );
  }
}

function getCounts(leftRef, rightRef, git) {
  try {
    return parseRevListCounts(
      git(["rev-list", "--left-right", "--count", `${leftRef}...${rightRef}`]),
    );
  } catch (error) {
    if (error instanceof BranchDriftCheckError) throw error;
    throw new BranchDriftCheckError(
      `Could not compare ${leftRef} with ${rightRef}.`,
      { cause: error },
    );
  }
}

function fetchRemoteBranches(git) {
  try {
    git(["fetch", "--no-tags", "origin", ...REMOTE_REFS]);
  } catch (error) {
    throw new BranchDriftCheckError(
      "Could not fetch origin/main and origin/Replit; branch drift was not checked.",
      { cause: error },
    );
  }
}

export function checkBranchDrift({ mode = "local", git = runGit } = {}) {
  if (mode !== "local" && mode !== "remote") {
    throw new BranchDriftCheckError(`Unknown branch drift mode: ${mode}`);
  }

  fetchRemoteBranches(git);

  const remoteMain = "refs/remotes/origin/main";
  const remoteReplit = "refs/remotes/origin/Replit";
  const remoteComparison = {
    mainSha: getCommitSha(remoteMain, git),
    replitSha: getCommitSha(remoteReplit, git),
    counts: getCounts(remoteMain, remoteReplit, git),
  };

  if (mode === "remote") {
    return [
      "Remote branch drift",
      `origin/main: ${remoteComparison.mainSha}`,
      `origin/Replit: ${remoteComparison.replitSha}`,
      `main-only (ahead of Replit): ${remoteComparison.counts.leftOnly}`,
      `Replit-only (ahead of main): ${remoteComparison.counts.rightOnly}`,
    ].join("\n");
  }

  const localMain = "refs/heads/main";
  const localReplit = "refs/heads/Replit";
  const localMainSha = getCommitSha(localMain, git);
  const localReplitSha = getCommitSha(localReplit, git);
  const localMainCounts = getCounts(localMain, remoteMain, git);
  const localReplitCounts = getCounts(localReplit, remoteReplit, git);

  return [
    "Local pre-sync branch drift",
    `local main: ${localMainSha}`,
    `origin/main: ${remoteComparison.mainSha}`,
    formatCountSummary({
      leftName: "local main",
      rightName: "origin/main",
      ...localMainCounts,
    }),
    `local Replit: ${localReplitSha}`,
    `origin/Replit: ${remoteComparison.replitSha}`,
    formatCountSummary({
      leftName: "local Replit",
      rightName: "origin/Replit",
      ...localReplitCounts,
    }),
    `remote main-only (ahead of Replit): ${remoteComparison.counts.leftOnly}`,
    `remote Replit-only (ahead of main): ${remoteComparison.counts.rightOnly}`,
  ].join("\n");
}

function main(args) {
  const mode =
    args.length === 0
      ? "local"
      : args.length === 1 && args[0] === "--local"
        ? "local"
        : args.length === 1 && args[0] === "--remote"
          ? "remote"
          : null;
  if (!mode) {
    console.error(
      "Usage: node scripts/src/check-branch-drift.mjs [--local|--remote]",
    );
    process.exitCode = 2;
    return;
  }

  try {
    console.log(checkBranchDrift({ mode }));
  } catch (error) {
    console.error(error.message);
    if (error.cause?.stderr) {
      console.error(error.cause.stderr.toString().trim());
    }
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main(process.argv.slice(2));
}
