import { execFileSync } from "node:child_process";
import { readFileSync, lstatSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rules = [
  ["private key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{70,255})\b/g],
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ["Google API key", /\bAIza[A-Za-z0-9_-]{35}\b/g],
  ["live Stripe key", /\b(?:sk|rk)_live_[A-Za-z0-9]{24,}\b/g],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
  ["OpenAI API key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/g],
  // Ignore short, obvious local fixture passwords, but detect the long
  // credential-bearing database URLs covered by the earlier transfer.
  ["database URL password", /\b(?:postgres(?:ql)?|mysql):\/\/[^\s/:]+:[A-Za-z0-9_~+/-]{24,}@/g],
];

// Findings never include the matched value. This is a high-confidence current
// tree check, not a substitute for provider revocation or history scanning.
export function findCredentialPatterns(text) {
  const findings = [];
  for (const [rule, pattern] of rules) {
    for (const match of text.matchAll(pattern)) {
      findings.push({ rule, line: text.slice(0, match.index).split("\n").length });
    }
  }
  return findings;
}

export function scanTrackedFiles(root) {
  const files = execFileSync("git", ["ls-files", "-z"], {
    cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  }).split("\0").filter(Boolean);
  const findings = [];
  for (const file of files) {
    const absolute = path.join(root, file);
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) continue;
    const bytes = readFileSync(absolute);
    if (bytes.includes(0)) continue;
    for (const finding of findCredentialPatterns(bytes.toString("utf8"))) {
      findings.push({ file, ...finding });
    }
  }
  return findings;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const findings = scanTrackedFiles(root);
  for (const { file, line, rule } of findings) {
    console.error(`${file}:${line}: possible ${rule}; matched value withheld`);
  }
  console.log(`Tracked-file credential patterns: ${findings.length} findings.`);
  process.exitCode = findings.length ? 1 : 0;
}
