import {
  DEFAULT_VALUES,
  MACHINE_TIME_DEFAULTS,
  INGREDIENT_RENAMES,
  PEP_TYPE_RENAMES,
  canonicalDieTypeName,
  RUN_KEY,
  type FormValues,
} from "../types";
import { browserRecordStore, recordCodec } from "./browserRecordStore";
import { legacyFrontlineConsumption } from "@workspace/live-calc";
import type {
  PendingRunValueEdit,
  PendingRunValueEdits,
  PersistedFieldSnapshot,
} from "../domain/runValueLocalEdits";

/** Browser-only cache adapter. Domain conflict policy deliberately lives elsewhere. */
const UPDATED_KEY = "run-calc-runvalues-updated";
const FIELD_VERSIONS_KEY = "run-calc-runvalues-field-versions";
const LOCAL_EDITS_PREFIX = "run-calc-runvalues-local-edits:";
const WRITE_EVENT = "run-calculator:run-values-written";
const EDIT_STAMP_EVENT = "run-calculator:run-values-edited";
const FORM_VALUE_FIELDS = new Set([
  ...Object.keys(DEFAULT_VALUES),
  "pressOvenMin",
  "frontlineMin",
]);

function isFieldSnapshot(value: unknown): value is PersistedFieldSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  return typeof snapshot.present === "boolean"
    && (!snapshot.present || Object.prototype.hasOwnProperty.call(snapshot, "value"));
}

function decodePendingRunValueEdits(value: unknown): PendingRunValueEdits | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const decoded: PendingRunValueEdits = {};
  for (const [field, candidate] of Object.entries(value)) {
    if (!FORM_VALUE_FIELDS.has(field) || !candidate || typeof candidate !== "object") continue;
    const edit = candidate as Record<string, unknown>;
    if (!isFieldSnapshot(edit.before) || !isFieldSnapshot(edit.after)) continue;
    const persistedAfter = isFieldSnapshot(edit.persistedAfter) ? edit.persistedAfter : undefined;
    const localHistory = Array.isArray(edit.localHistory)
      ? edit.localHistory.filter(isFieldSnapshot).slice(-8)
      : [];
    decoded[field as keyof FormValues] = {
      before: edit.before,
      after: edit.after,
      fieldVersion:
        typeof edit.fieldVersion === "number"
        && Number.isSafeInteger(edit.fieldVersion)
        && edit.fieldVersion >= 0
          ? edit.fieldVersion
          : 0,
      ...(persistedAfter ? { persistedAfter } : {}),
      ...(localHistory.length ? { localHistory } : {}),
    } satisfies PendingRunValueEdit;
  }
  return decoded;
}

function decodeRunValueFieldVersions(value: unknown): Record<string, Record<string, number>> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const decoded: Record<string, Record<string, number>> = {};
  for (const [runId, candidate] of Object.entries(value).slice(0, 50)) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const versions: Record<string, number> = {};
    for (const [field, version] of Object.entries(candidate).slice(0, 300)) {
      if (
        FORM_VALUE_FIELDS.has(field)
        && typeof version === "number"
        && Number.isSafeInteger(version)
        && version >= 0
      ) versions[field] = version;
    }
    if (Object.keys(versions).length > 0) decoded[runId] = versions;
  }
  return decoded;
}

function normalize(values: Record<string, unknown>, raw: Record<string, unknown>): FormValues {
  Object.assign(values, legacyFrontlineConsumption(raw));
  for (const key of Object.keys(MACHINE_TIME_DEFAULTS) as Array<keyof typeof MACHINE_TIME_DEFAULTS>) {
    const value = Number(values[key]);
    if (!Number.isFinite(value) || value <= 0) values[key] = MACHINE_TIME_DEFAULTS[key];
  }
  if (typeof raw.pep1Combined !== "boolean") values.pep1Combined = !(typeof values.pep2Type === "string" && values.pep2Type.trim());
  for (const key of ["pep1Type", "pep2Type", "pep1TypeB", "pep2TypeB"]) {
    if (typeof values[key] === "string" && PEP_TYPE_RENAMES[values[key] as string]) values[key] = PEP_TYPE_RENAMES[values[key] as string];
  }
  if (typeof values.dieType === "string") values.dieType = canonicalDieTypeName(values.dieType);
  for (const key of ["app1Type", "app2Type", "app3Type", "app4Type"]) {
    if (typeof values[key] === "string" && INGREDIENT_RENAMES[values[key] as string]) values[key] = INGREDIENT_RENAMES[values[key] as string];
  }
  for (const key of ["doughRecipe", "app1CheeseRecipe", "app2CheeseRecipe", "app3CheeseRecipe", "app4CheeseRecipe", "frontlineRecipe"]) {
    if (!Array.isArray(values[key])) continue;
    for (const row of values[key] as Array<Record<string, unknown>>) {
      if (typeof row?.ingredient === "string" && INGREDIENT_RENAMES[row.ingredient]) row.ingredient = INGREDIENT_RENAMES[row.ingredient];
    }
  }
  const packaging = values.cartoned;
  if (typeof packaging === "string") {
    if (packaging.trim().toLowerCase() === "yes") values.cartoned = "cartoned";
    if (packaging.trim().toLowerCase() === "no") values.cartoned = "labeled";
  }
  return values as FormValues;
}

export function loadRunValues(id: string): FormValues {
  const parsed = browserRecordStore.record(
    RUN_KEY(id),
    () => null,
    { decode: (value) => value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown> : null },
  ).read();
  return parsed
    ? normalize({ ...DEFAULT_VALUES, ...parsed } as Record<string, unknown>, parsed)
    : DEFAULT_VALUES;
}

/** Compare effective persisted values without mutating a live form snapshot. */
export function normalizeRunValuesSnapshot(values: FormValues): FormValues {
  const raw = JSON.parse(JSON.stringify(values)) as Record<string, unknown>;
  return normalize({ ...DEFAULT_VALUES, ...raw }, raw);
}

export function saveRunValues(id: string, values: FormValues): boolean {
  const written = browserRecordStore.record(RUN_KEY(id), () => values, { decode: () => null }).write(values);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(WRITE_EVENT, { detail: { id } }));
  return written;
}
export function subscribeRunValuesWrites(listener: (id: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<{ id?: string }>).detail?.id ?? "");
  window.addEventListener(WRITE_EVENT, handler);
  return () => window.removeEventListener(WRITE_EVENT, handler);
}
export function loadRunValuesUpdated(): Record<string, number> {
  return browserRecordStore.record(UPDATED_KEY, () => ({}), recordCodec(
    (value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0,
  )).read();
}

export function loadRunValueFieldVersions(): Record<string, Record<string, number>> {
  return browserRecordStore.record(
    FIELD_VERSIONS_KEY,
    () => ({}),
    { decode: decodeRunValueFieldVersions },
  ).read();
}

export function saveRunValueFieldVersions(
  versions: Record<string, Record<string, number>>,
): void {
  const decoded = decodeRunValueFieldVersions(versions);
  browserRecordStore.record(
    FIELD_VERSIONS_KEY,
    () => ({}),
    { decode: decodeRunValueFieldVersions },
  ).write(decoded ?? {});
}
export function saveRunValuesUpdated(values: Record<string, number>): void {
  browserRecordStore.record(UPDATED_KEY, () => ({}), recordCodec(
    (value): value is number => typeof value === "number",
  )).write(values);
}
export function markRunValuesUpdated(id: string, timestamp = Date.now()): void {
  const values = loadRunValuesUpdated();
  values[id] = timestamp;
  saveRunValuesUpdated(values);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EDIT_STAMP_EVENT, { detail: { id } }));
}
/** Fires only for real local edits, never for sync adoption. */
export function subscribeRunValuesEditStamps(listener: (id: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => listener((event as CustomEvent<{ id?: string }>).detail?.id ?? "");
  window.addEventListener(EDIT_STAMP_EVENT, handler);
  return () => window.removeEventListener(EDIT_STAMP_EVENT, handler);
}

export function loadRunValueLocalEdits(id: string): PendingRunValueEdits {
  return browserRecordStore.record(
    `${LOCAL_EDITS_PREFIX}${id}`,
    () => ({}),
    { decode: decodePendingRunValueEdits },
  ).read();
}

export function saveRunValueLocalEdits(
  id: string,
  edits: PendingRunValueEdits,
): void {
  const record = browserRecordStore.record(
    `${LOCAL_EDITS_PREFIX}${id}`,
    () => ({}),
    { decode: decodePendingRunValueEdits },
  );
  if (Object.keys(edits).length === 0) {
    record.remove();
    return;
  }
  record.write(edits);
}
