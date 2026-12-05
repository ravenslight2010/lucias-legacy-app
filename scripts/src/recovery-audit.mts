// Selectively recovered from the SOURCE.md-pinned upstream V1 audit tool.
// This reads checked-in evidence only; it does not change code or stored data.
import { readFile, access } from "node:fs/promises";
import { resolve, isAbsolute, relative } from "node:path";
import { pathToFileURL } from "node:url";

export type Evidence = { file: string; contains?: string };
export type RecoveryEntry = {
  id: string; feature: string; files: string[];
  wiring?: Evidence[]; contracts?: Evidence[]; tests?: Evidence[];
  intentionalDifference?: string;
};
export type RecoveryManifest = { version: number; description?: string; entries: RecoveryEntry[] };
type Result = Evidence & { present: boolean; reason?: string };
export type EntryAudit = {
  id: string; feature: string;
  status: "pass" | "missing" | "intentional-difference";
  intentionalDifference?: string;
  files: Result[]; wiring: Result[]; contracts: Result[]; tests: Result[];
  missing: string[];
};

async function checkEvidence(root: string, evidence: Evidence[]): Promise<Result[]> {
  return Promise.all(evidence.map(async item => {
    const filename = resolve(root, item.file);
    const local = relative(root, filename);
    if (isAbsolute(item.file) || local === ".." || local.startsWith("../") || local.startsWith("..\\")) {
      throw new Error("Recovery evidence must stay inside the repository");
    }
    try {
      await access(filename);
      if (item.contains === undefined) return { ...item, present: true };
      const text = await readFile(filename, "utf8");
      return text.includes(item.contains) ? { ...item, present: true }
        : { ...item, present: false, reason: `does not contain ${JSON.stringify(item.contains)}` };
    } catch {
      return { ...item, present: false, reason: "file is missing or unreadable" };
    }
  }));
}

export async function auditManifest(root: string, manifest: RecoveryManifest): Promise<EntryAudit[]> {
  if (manifest.version !== 1 || !Array.isArray(manifest.entries)) throw new Error("Unsupported recovery manifest");
  const seen = new Set<string>();
  const audits: EntryAudit[] = [];
  for (const entry of manifest.entries) {
    if (!entry.id || seen.has(entry.id) || !entry.feature || !Array.isArray(entry.files) || !entry.files.length) {
      throw new Error("Recovery entries need unique ids and explicit file evidence");
    }
    seen.add(entry.id);
    const files = await checkEvidence(root, entry.files.map(file => ({ file })));
    const wiring = await checkEvidence(root, entry.wiring ?? []);
    const contracts = await checkEvidence(root, entry.contracts ?? []);
    const tests = await checkEvidence(root, entry.tests ?? []);
    const missing = Object.entries({ file: files, wiring, contract: contracts, test: tests })
      .flatMap(([kind, results]) => results.filter(result => !result.present)
        .map(result => `${kind}: ${result.file} (${result.reason})`));
    audits.push({
      id: entry.id, feature: entry.feature,
      status: !missing.length ? "pass" : entry.intentionalDifference?.trim() ? "intentional-difference" : "missing",
      ...(entry.intentionalDifference ? { intentionalDifference: entry.intentionalDifference } : {}),
      files, wiring, contracts, tests, missing,
    });
  }
  return audits;
}

export function summarizeAudit(audits: EntryAudit[]) {
  return audits.reduce((summary, audit) => {
    if (audit.status === "intentional-difference") summary.intentionalDifference++;
    else summary[audit.status]++;
    return summary;
  }, { pass: 0, missing: 0, intentionalDifference: 0 });
}

export function formatAudit(audits: EntryAudit[], json = false): string {
  if (json) return JSON.stringify({ entries: audits, summary: summarizeAudit(audits) }, null, 2);
  return ["Recovery evidence audit", ...audits.flatMap(audit => [
    `${audit.status === "pass" ? "PASS" : audit.status === "missing" ? "MISSING" : "DIFFERENT"} ${audit.id} — ${audit.feature}`,
    ...(audit.intentionalDifference ? [`  ${audit.intentionalDifference}`] : []),
    ...audit.missing.map(item => `  ${item}`),
  ]), JSON.stringify(summarizeAudit(audits))].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(import.meta.dirname, "../..");
  const manifest = JSON.parse(await readFile(resolve(root, "scripts/recovery-manifest.json"), "utf8")) as RecoveryManifest;
  const audits = await auditManifest(root, manifest);
  console.log(formatAudit(audits, process.argv.includes("--json")));
  if (audits.some(audit => audit.status === "missing")) process.exitCode = 1;
}
