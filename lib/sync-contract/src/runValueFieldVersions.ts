export type RunValueFieldVersions = Record<string, Record<string, number>>;

type JsonRecord = Record<string, unknown>;
export type RunValueVersionIdMapping = { from: string; to: string };

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== typeof right || left === null || right === null) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((value, index) => sameValue(value, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
  }
  return false;
}

function validVersion(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

/**
 * Carry field-version history with run values when schedule operations relocate
 * them. The source values themselves are not copied; only server-owned counters
 * are mapped into the destination's previous document before it is stamped.
 */
export function carryRunValueFieldVersions(
  destination: unknown,
  source: unknown,
  mappings: readonly RunValueVersionIdMapping[],
): Record<string, unknown> {
  const target = isRecord(destination) ? destination : {};
  const targetVersions = isRecord(target.runValueFieldVersions) ? target.runValueFieldVersions : {};
  const sourceRecord = isRecord(source) ? source : {};
  const sourceVersions = isRecord(sourceRecord.runValueFieldVersions)
    ? sourceRecord.runValueFieldVersions
    : {};
  const versions = new Map<string, Map<string, number>>();

  const getRun = (runId: string) => {
    let fields = versions.get(runId);
    if (!fields) {
      fields = new Map();
      versions.set(runId, fields);
    }
    return fields;
  };
  const mergeRun = (toId: string, raw: unknown) => {
    if (!isRecord(raw)) return;
    const fields = getRun(toId);
    for (const [field, value] of Object.entries(raw)) {
      if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
        fields.set(field, Math.max(fields.get(field) ?? 0, value));
      }
    }
  };

  for (const [runId, fields] of Object.entries(targetVersions)) mergeRun(runId, fields);
  for (const { from, to } of mappings) mergeRun(to, sourceVersions[from]);

  return {
    ...target,
    runValueFieldVersions: Object.fromEntries(
      [...versions].map(([runId, fields]) => [runId, Object.fromEntries(fields)]),
    ),
  };
}

/**
 * Advance only the per-field versions whose canonical values changed.
 *
 * Versions are server-owned counters. The caller supplies the previous
 * canonical document; any version map carried by `next` is intentionally
 * ignored so clients cannot forge revision history.
 */
export function stampChangedRunValueFieldVersions(
  previous: unknown,
  next: unknown,
): Record<string, unknown> {
  if (!isRecord(next) || !isRecord(next.runValues)) return isRecord(next) ? next : {};

  const previousRecord = isRecord(previous) ? previous : {};
  const previousValues = isRecord(previousRecord.runValues) ? previousRecord.runValues : {};
  const previousVersions = isRecord(previousRecord.runValueFieldVersions)
    ? previousRecord.runValueFieldVersions
    : {};
  const versions = new Map<string, Record<string, number>>();

  for (const [runId, rawNextValues] of Object.entries(next.runValues)) {
    if (!isRecord(rawNextValues)) continue;
    const oldValues = isRecord(previousValues[runId]) ? previousValues[runId] : {};
    const oldVersions = isRecord(previousVersions[runId]) ? previousVersions[runId] : {};
    const runVersions = new Map<string, number>();

    for (const [field, version] of Object.entries(oldVersions)) {
      if (typeof version === "number" && Number.isSafeInteger(version) && version >= 0) {
        runVersions.set(field, version);
      }
    }

    const fields = new Set([...Object.keys(oldValues), ...Object.keys(rawNextValues)]);
    for (const field of fields) {
      const wasPresent = Object.hasOwn(oldValues, field);
      const isPresent = Object.hasOwn(rawNextValues, field);
      if (
        wasPresent !== isPresent
        || (wasPresent && !sameValue(oldValues[field], rawNextValues[field]))
      ) {
        runVersions.set(field, validVersion(oldVersions[field]) + 1);
      }
    }

    if (runVersions.size > 0) {
      versions.set(runId, Object.fromEntries(runVersions));
    }
  }

  const result = { ...next };
  result.runValueFieldVersions = Object.fromEntries(versions);
  return result;
}
