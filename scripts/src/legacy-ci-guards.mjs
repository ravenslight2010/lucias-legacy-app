import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The public archive constructs synthetic workbooks at runtime. It should not
// retain source workbooks, session exports, database dumps or browser recordings.
export function forbiddenArtifact(file) {
  const normalized = file.replaceAll("\\", "/");
  return /(?:^|\/)(?:test-results|playwright-report|generated-artifacts|source-library)\//i.test(normalized)
    || /(?:^|\/)(?:\.env(?:\.[^/]+)?|storage[-_]?state[^/]*|[^/]*credentials[^/]*\.json)$/i.test(normalized)
      && !normalized.endsWith(".env.example")
    || /\.(?:har|lpa|dump|pgdump|backup|xlsx?|xlsm|xlsb|zip|mp4|webm)$/i.test(normalized);
}

export function redactCiOutput(text, fixtureValues = []) {
  let safe = String(text);
  for (const value of fixtureValues.filter((value) => value.length > 3)) {
    safe = safe.split(value).join("[redacted]");
  }
  return safe
    .replace(/\b(?:rc_auth|lucias_session)=["']?[A-Za-z0-9._~+/=-]+/g, "session=[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[redacted]")
    .replace(/\b(?:postgres(?:ql)?|mysql):\/\/[^\s/:]+:[^\s/@]+@/gi, "database://[redacted]@")
    .replace(/\b(?:password|access[_-]?token|session[_-]?secret)\s*[:=]\s*["']?[^\s"',;]+/gi, "credential=[redacted]")
    // Preserve the earlier runner's handling of unlabelled opaque fixture
    // passwords. This intentionally also masks long opaque diagnostic IDs.
    .replace(/(?<![A-Za-z0-9_+/-])[A-Za-z0-9_+/-]{22,}={0,2}(?![A-Za-z0-9_+/-])/g, "[redacted]");
}

export async function runFiltered(command, args) {
  // These are the documented synthetic credentials used by browser fixtures,
  // not workspace/production secrets. Never enumerate secret environment values.
  const fixtures = ["TestPass123!", "ci-disposable-staff-code", "ci-disposable-manager-code",
    "ci-only-disposable-session-key-not-for-production"];
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on("line", (line) => console.log(redactCiOutput(line, fixtures)));
  }
  const forwards = ["SIGTERM", "SIGINT"].map((signal) => {
    const handler = () => child.kill(signal);
    process.once(signal, handler);
    return [signal, handler];
  });
  return await new Promise((resolve) => {
    child.once("error", () => {
      console.error("Filtered CI command could not start.");
    });
    child.once("close", (code, signal) => {
      for (const [name, handler] of forwards) process.removeListener(name, handler);
      resolve(signal || code === null || code < 0 ? 1 : code);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--") {
    if (!process.argv[3]) {
      console.error("A filtered CI command is required.");
      process.exitCode = 1;
    } else {
      process.exitCode = await runFiltered(process.argv[3], process.argv.slice(4));
    }
  } else {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
    const findings = files.filter(forbiddenArtifact);
    for (const file of findings) console.error(`Forbidden retained test artifact: ${file}`);
    console.log(`Retained test artifact guard: ${findings.length} findings.`);
    process.exitCode = findings.length ? 1 : 0;
  }
}
