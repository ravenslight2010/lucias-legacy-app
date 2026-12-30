// Names a person brought back after a merge, kept until the server has actually
// dropped its "merged away" record. Without this a failed delete lets the next
// sync remove the name again.
import { deleteMergedAwayNames } from "./mergeSuggest";

const KEY = "run-calc-merged-away-restores";
const norm = (name: string) => name.trim().toLowerCase();

function load(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((n): n is string => typeof n === "string") : [];
  } catch {
    return [];
  }
}

function save(names: string[]): void {
  try {
    if (names.length) localStorage.setItem(KEY, JSON.stringify(names));
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable: the in-flight request is still attempted */ }
}

export function withoutPendingRestores(names: string[]): string[] {
  const pending = new Set(load().map(norm));
  return names.filter((name) => !pending.has(norm(name)));
}

/** A newer merge wins over an older restore that never reached the server. */
export function cancelPendingRestores(names: string[]): void {
  const drop = new Set(names.map(norm));
  save(load().filter((name) => !drop.has(norm(name))));
}

export async function flushMergedAwayRestores(): Promise<void> {
  const names = load();
  if (!names.length) return;
  await deleteMergedAwayNames(names);
  cancelPendingRestores(names);
}

export function restoreMergedAwayName(name: string): Promise<void> {
  save([...load().filter((n) => norm(n) !== norm(name)), name]);
  return flushMergedAwayRestores();
}
