import type { FormValues } from "../types";
import { deepEqual } from "./runSyncPolicy";

export interface PersistedFieldSnapshot {
  present: boolean;
  value?: unknown;
}

export interface PendingRunValueEdit {
  before: PersistedFieldSnapshot;
  after: PersistedFieldSnapshot;
  /** Canonical field revision observed when this local edit began. */
  fieldVersion?: number;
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
  fieldVersions: Readonly<Partial<Record<keyof FormValues, number>>> = {},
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

    const existing = merged[field];
    const original = existing?.before ?? before;
    if (sameSnapshot(original, after)) {
      delete merged[field];
    } else {
      merged[field] = {
        before: original,
        after,
        fieldVersion: existing?.fieldVersion ?? fieldVersions[field] ?? 0,
      };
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
  fieldVersions: Readonly<Partial<Record<keyof FormValues, number>>> = {},
): { values: FormValues; pending: PendingRunValueEdits } {
  const values = structuredClone(remote);
  const remaining: PendingRunValueEdits = {};
  for (const [field, edit] of Object.entries(pending) as Array<
    [keyof FormValues, PendingRunValueEdit | undefined]
  >) {
    if (!edit) continue;
    const remoteVersion = fieldVersions[field];
    if (
      remoteVersion === undefined
        ? (edit.fieldVersion ?? 0) > 0
        : remoteVersion > (edit.fieldVersion ?? 0)
    ) continue;
    const canonical = snapshotField(remote, field);
    if (sameSnapshot(canonical, edit.after)) continue;
    if (!sameSnapshot(canonical, edit.before)) continue;
    setSnapshot(values, field, edit.after);
    remaining[field] = edit;
  }
  return { values, pending: remaining };
}

/**
 * Reconciles a complete local run against canonical field revisions.
 *
 * A newer remote field revision always wins, even if its value happens to
 * equal the local edit's old baseline. Pending journal entries survive only
 * when their baseline revision is still current. Fields missing a remote
 * revision use the caller's run-level winner; equal revisions otherwise leave
 * the canonical value in place unless a pending edit proves local intent.
 */
export function reconcileVersionedRunValues(
  remote: FormValues,
  local: FormValues,
  pending: PendingRunValueEdits,
  localFieldVersions: Readonly<Partial<Record<keyof FormValues, number>>>,
  remoteFieldVersions: Readonly<Partial<Record<keyof FormValues, number>>>,
  remoteWinsUnversionedFields = false,
): { values: FormValues; pending: PendingRunValueEdits } {
  const rebased = reconcilePendingRunValueEdits(remote, pending, remoteFieldVersions);
  const values = rebased.values;
  const fields = new Set([
    ...Object.keys(remote),
    ...Object.keys(local),
  ] as Array<keyof FormValues>);

  for (const field of fields) {
    if (rebased.pending[field]) continue;
    if (!Object.hasOwn(remoteFieldVersions, field)) {
      if (!remoteWinsUnversionedFields) {
        const localSnapshot = snapshotField(local, field);
        if (!sameSnapshot(snapshotField(remote, field), localSnapshot)) {
          setSnapshot(values, field, localSnapshot);
        }
      }
      continue;
    }
    const remoteVersion = remoteFieldVersions[field] ?? 0;
    const localVersion = localFieldVersions[field] ?? 0;
    if (localVersion > remoteVersion) {
      const localSnapshot = snapshotField(local, field);
      if (!sameSnapshot(snapshotField(remote, field), localSnapshot)) {
        setSnapshot(values, field, localSnapshot);
      }
    }
    // Otherwise the canonical value wins when revisions match; a real unsent
    // edit is preserved by the journal above.
  }

  return { values, pending: rebased.pending };
}

/**
 * Compare a reconciled form with the server values after applying the same
 * canonical normalization used before persistence. A partial legacy run may
 * omit the current-skid counter, while the client consistently stores it as 0.
 */
export function runValueSyncNeedsRepush(
  accepted: FormValues,
  remote: FormValues,
): boolean {
  const canonicalRemote = {
    ...remote,
    casesOnCurrentSkid: Math.round(Number(remote.casesOnCurrentSkid) || 0),
  };
  return !deepEqual(accepted, canonicalRemote);
}

/**
 * Adopt only fields whose canonical revision advanced into the visible form.
 * Other live fields may contain newer keystrokes that are not yet durable.
 */
export function applyAdvancedRunValueFieldsToLiveForm(
  live: FormValues,
  reconciled: FormValues,
  localFieldVersions: Readonly<Partial<Record<keyof FormValues, number>>>,
  remoteFieldVersions: Readonly<Partial<Record<keyof FormValues, number>>>,
): { values: FormValues; updatedFields: Array<keyof FormValues> } {
  const values = structuredClone(live);
  const updatedFields: Array<keyof FormValues> = [];
  for (const [field, remoteVersion] of Object.entries(remoteFieldVersions) as Array<
    [keyof FormValues, number]
  >) {
    if (remoteVersion <= (localFieldVersions[field] ?? 0)) continue;
    const remoteSnapshot = snapshotField(reconciled, field);
    if (sameSnapshot(snapshotField(values, field), remoteSnapshot)) continue;
    setSnapshot(values, field, remoteSnapshot);
    updatedFields.push(field);
  }
  return { values, updatedFields };
}

/** Removes edits already acknowledged by the server without applying stale data. */
export function removeAcknowledgedRunValueEdits(
  remote: FormValues,
  pending: PendingRunValueEdits,
  fieldVersions: Readonly<Partial<Record<keyof FormValues, number>>> = {},
): PendingRunValueEdits {
  const remaining: PendingRunValueEdits = {};
  for (const [field, edit] of Object.entries(pending) as Array<
    [keyof FormValues, PendingRunValueEdit | undefined]
  >) {
    if (!edit) continue;
    const remoteVersion = fieldVersions[field];
    if (
      remoteVersion === undefined
        ? (edit.fieldVersion ?? 0) > 0
        : remoteVersion > (edit.fieldVersion ?? 0)
    ) continue;
    if (!sameSnapshot(snapshotField(remote, field), edit.after)) {
      remaining[field] = edit;
    }
  }
  return remaining;
}
