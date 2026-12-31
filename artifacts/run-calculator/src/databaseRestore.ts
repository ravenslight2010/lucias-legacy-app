// Devices treat a restore like a server update: show a notice while it runs,
// then drop everything saved from before it and reload.
import { blockDayStatePersistenceForReset } from "./adapters/dayStatePersistenceFence";

export const RESTORE_GENERATION_KEY = "lucia-restore-generation";

export type RestoreState = { restoring: boolean; generation: number };

export async function fetchRestoreState(): Promise<RestoreState | null> {
  try {
    const response = await fetch("/api/database-backup/state", { cache: "no-store" });
    const body = response.ok ? await response.json() as Partial<RestoreState> : null;
    return typeof body?.restoring === "boolean" && typeof body.generation === "number" ? body as RestoreState : null;
  } catch {
    return null;
  }
}

/** True when this device held data from before a restore and has now cleared it. */
export function adoptRestoreGeneration(generation: number, storage: Storage = localStorage): boolean {
  if (generation <= Number(storage.getItem(RESTORE_GENERATION_KEY) ?? 0)) return false;
  blockDayStatePersistenceForReset();
  const stale = Array.from({ length: storage.length }, (_, index) => storage.key(index)!)
    .filter((key) => key.startsWith("run-calc"));
  for (const key of stale) storage.removeItem(key);
  storage.setItem(RESTORE_GENERATION_KEY, String(generation));
  return stale.length > 0;
}
