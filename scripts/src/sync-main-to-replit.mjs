import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const mainRef = "refs/heads/main";
const replitRef = "refs/heads/Replit";
let summaryWritten = false;

function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || `git ${args[0]} exited ${result.status}`;
    throw new Error(detail);
  }
  return result.stdout.trim();
}

function writeOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function writeSummary(markdown) {
  if (summaryWritten) return;
  summaryWritten = true;
  console.log(markdown.trimEnd());
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown.trimEnd()}\n`);
}

function shaForRef(output, ref) {
  const line = output.split(/\r?\n/).find((candidate) => candidate.endsWith(`\t${ref}`));
  return line?.split(/\s+/)[0] ?? null;
}

function escapeInlineCode(value) {
  return value.replaceAll("`", "'").replaceAll("\n", " ");
}

try {
  writeOutput("updated", "false");
  const dirty = git(["status", "--porcelain"]);
  if (dirty) {
    throw new Error("The checkout has local changes. No remote branch was changed; rerun with a clean checkout.");
  }

  git([
    "fetch",
    "--no-tags",
    "origin",
    `${mainRef}:refs/remotes/origin/main`,
    `${replitRef}:refs/remotes/origin/Replit`,
  ]);
  const mainTip = git(["rev-parse", "refs/remotes/origin/main"]);
  const replitTip = git(["rev-parse", "refs/remotes/origin/Replit"]);
  const ancestry = spawnSync("git", [
    "merge-base", "--is-ancestor", "refs/remotes/origin/main", "refs/remotes/origin/Replit",
  ]);
  if (ancestry.error) throw ancestry.error;
  if (ancestry.status === 0) {
    writeOutput("updated", "false");
    writeSummary([
      "## Replit sync: already current",
      "",
      "`main` is already an ancestor of `Replit`; no push was needed.",
    ].join("\n"));
    process.exit(0);
  }
  if (ancestry.status !== 1) throw new Error("Could not verify whether main is already included in Replit.");

  git(["checkout", "--detach", "refs/remotes/origin/Replit"]);
  const merge = spawnSync("git", [
    "-c", "user.name=github-actions[bot]",
    "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "merge", "--no-ff", "--no-edit", "refs/remotes/origin/main",
  ], { encoding: "utf8" });
  if (merge.error) throw merge.error;
  if (merge.status !== 0) {
    const conflicts = spawnSync("git", ["diff", "--name-only", "--diff-filter=U"], { encoding: "utf8" });
    const paths = conflicts.status === 0 ? conflicts.stdout.trim() : "";
    spawnSync("git", ["merge", "--abort"], { encoding: "utf8" });
    writeOutput("updated", "false");
    writeSummary([
      "## Replit sync stopped: merge conflict",
      "",
      "No push was attempted. Resolve the conflict on a review branch, merge current `main` into `Replit`, and rerun this workflow.",
      paths ? `\nConflicting paths:\n\`\`\`\n${paths}\n\`\`\`` : "",
    ].join("\n"));
    process.exit(1);
  }

  const currentTips = git(["ls-remote", "--heads", "origin", mainRef, replitRef]);
  const currentMainTip = shaForRef(currentTips, mainRef);
  const currentReplitTip = shaForRef(currentTips, replitRef);
  if (currentMainTip !== mainTip || currentReplitTip !== replitTip) {
    writeSummary([
      "## Replit sync stopped: a remote branch moved",
      "",
      "No push was attempted because `main` or `Replit` changed after the workflow fetched it.",
      "Rerun the workflow; it will fetch both current tips and retry without rewriting history.",
      `Fetched main: \`${mainTip}\`; current main: \`${currentMainTip ?? "missing"}\`.`,
      `Fetched Replit: \`${replitTip}\`; current Replit: \`${currentReplitTip ?? "missing"}\`.`,
    ].join("\n"));
    process.exit(1);
  }

  const push = spawnSync("git", ["push", "origin", `HEAD:${replitRef}`], { encoding: "utf8" });
  if (push.error) throw push.error;
  if (push.status !== 0) {
    const detail = escapeInlineCode(push.stderr.trim() || push.stdout.trim() || "Git rejected the push.");
    writeSummary([
      "## Replit sync stopped: push rejected",
      "",
      "No force-push was used. Git rejected the update, usually because the remote changed after the tip check.",
      "Rerun the workflow to fetch both current branches and retry safely.",
      `Git reported: ${detail}`,
    ].join("\n"));
    process.exit(1);
  }

  const mergeTip = git(["rev-parse", "HEAD"]);
  writeOutput("updated", "true");
  writeSummary([
    "## Replit sync: updated",
    "",
    `Merged current \`main\` into \`Replit\` with a merge commit at \`${mergeTip}\`.`,
    "The update used a normal fast-forward-only push; history was not rewritten.",
  ].join("\n"));
} catch (error) {
  writeOutput("updated", "false");
  writeSummary([
    "## Replit sync stopped before pushing",
    "",
    "No successful push was made. Check the workflow log, correct the reported issue, and rerun the workflow.",
    `Reason: ${escapeInlineCode(error instanceof Error ? error.message : String(error))}`,
  ].join("\n"));
  process.exitCode = 1;
}
