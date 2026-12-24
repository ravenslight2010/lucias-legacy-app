export type RunValueFieldVersions = Record<string, Record<string, number>>;

type JsonRecord = Record<string, unknown>;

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
  const versions: RunValueFieldVersions = {};

  for (const [runId, rawNextValues] of Object.entries(next.runValues)) {
    if (!isRecord(rawNextValues)) continue;
    const oldValues = isRecord(previousValues[runId]) ? previousValues[runId] : {};
    const oldVersions = isRecord(previousVersions[runId]) ? previousVersions[runId] : {};
    const runVersions: Record<string, number> = {};

    for (const [field, version] of Object.entries(oldVersions)) {
      if (typeof version === "number" && Number.isSafeInteger(version) && version >= 0) {
        runVersions[field] = version;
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
        runVersions[field] = validVersion(oldVersions[field]) + 1;
      }
    }

    if (Object.keys(runVersions).length > 0) versions[runId] = runVersions;
  }

  const result = { ...next };
  if (Object.keys(versions).length > 0) result.runValueFieldVersions = versions;
  else delete result.runValueFieldVersions;
  return result;
}
