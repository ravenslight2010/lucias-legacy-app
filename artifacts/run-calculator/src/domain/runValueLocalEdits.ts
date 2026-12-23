import type { FormValues } from "../types";
import { deepEqual } from "./runSyncPolicy";

export interface PersistedFieldSnapshot {
  present: boolean;
  value?: unknown;
}

export interface PendingRunValueEdit {
  before: PersistedFieldSnapshot;
  after: PersistedFieldSnapshot;
}

export type PendingRunValueEdits = Partial<
  Record<keyof FormValues, PendingRunValueEdit>
>;

function snapshotField(
  values: FormValues,
  field: keyof FormValues,
): PersistedFieldSnapshot {
  const value = values[field];
  return value === undefined
    ? { present: false }
    : { present: true, value: JSON.parse(JSON.stringify(value)) };
}

function sameSnapshot(
  left: PersistedFieldSnapshot,
  right: PersistedFieldSnapshot,
): boolean {
  return left.present === right.present
    && (!left.present || deepEqual(left.value, right.value));
}

function setSnapshot(
  values: FormValues,
  field: keyof FormValues,
  snapshot: PersistedFieldSnapshot,
): void {
  const record = values as unknown as Record<string, unknown>;
  if (snapshot.present) record[field] = structuredClone(snapshot.value);
  else delete record[field];
}

/**
 * Extends a durable edit journal with a newly persisted form write. Keeping the
 * earliest baseline lets later edits to the same field remain attributable.
 */
export function mergePendingRunValueEdits(
  pending: PendingRunValueEdits,
  baseline: FormValues,
  next: FormValues,
): PendingRunValueEdits {
  const merged = { ...pending };
  const fields = new Set([
    ...Object.keys(baseline),
    ...Object.keys(next),
  ] as Array<keyof FormValues>);

  for (const field of fields) {
    const before = snapshotField(baseline, field);
    const after = snapshotField(next, field);
    if (sameSnapshot(before, after)) continue;

    const original = merged[field]?.before ?? before;
    if (sameSnapshot(original, after)) {
      delete merged[field];
    } else {
      merged[field] = { before: original, after };
    }
  }
  return merged;
}

/**
 * Applies only pending local fields that the canonical snapshot did not change.
 * Same-field canonical edits win; unrelated local form edits survive.
 */
export function reconcilePendingRunValueEdits(
  remote: FormValues,
  pending: PendingRunValueEdits,
): { values: FormValues; pending: PendingRunValueEdits } {
  const values = structuredClone(remote);
  const remaining: PendingRunValueEdits = {};
  for (const [field, edit] of Object.entries(pending) as Array<
    [keyof FormValues, PendingRunValueEdit | undefined]
  >) {
    if (!edit) continue;
    const canonical = snapshotField(remote, field);
    if (sameSnapshot(canonical, edit.after)) continue;
    if (!sameSnapshot(canonical, edit.before)) continue;
    setSnapshot(values, field, edit.after);
    remaining[field] = edit;
  }
  return { values, pending: remaining };
}

/** Removes edits already acknowledged by the server without applying stale data. */
export function removeAcknowledgedRunValueEdits(
  remote: FormValues,
  pending: PendingRunValueEdits,
): PendingRunValueEdits {
  const remaining: PendingRunValueEdits = {};
  for (const [field, edit] of Object.entries(pending) as Array<
    [keyof FormValues, PendingRunValueEdit | undefined]
  >) {
    if (!edit) continue;
    if (!sameSnapshot(snapshotField(remote, field), edit.after)) {
      remaining[field] = edit;
    }
  }
  return remaining;
}
