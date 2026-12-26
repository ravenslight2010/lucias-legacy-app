import { useEffect, useRef } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { DayState, FormValues } from "../types";
import {
  deepEqual,
  isEmptyOverPopulated,
  shouldHealFormFromStored,
  shouldResetFormOnRunSwitch,
} from "../domain/runSyncPolicy";
import {
  loadRunValueLocalEdits,
  loadRunValueFieldVersions,
  loadRunValues,
  markRunValuesUpdated,
  normalizeRunValuesSnapshot,
  saveRunValueLocalEdits,
  saveRunValues,
} from "../adapters/browserRunPersistence";
import {
  markPendingRunValueEditsPersisted,
  mergeDirtyFormRunValueEdits,
  mergePendingRunValueEdits,
  reconcilePendingRunValueEdits,
  type PersistedFieldSnapshot,
} from "../domain/runValueLocalEdits";
import { KeyedDurableWriter } from "../keyedDurableWriter";
import { COMMAND_OWNED_VALUE_FIELDS } from "@workspace/sync-contract";
import { loadProfile, mergeProfileIntoOpenFormPreservingConcurrentEdits } from "../storage";

// These noneditable protocol fields belong to acknowledged commands/claims,
// never to the ordinary form autosave. A partial canonical counter refresh can
// leave an older anchor in RHF; treating that lag as an edit creates repeated
// timestamp-only writes and prevents the ordinary live-form reset from settling.
const COMMAND_OWNED_FORM_METADATA = new Set(COMMAND_OWNED_VALUE_FIELDS.filter(
  (field) => /(?:AnchorNetSec|CorrectionGeneration|Initialized)$/.test(field),
));

function ordinaryFormValues(values: FormValues): unknown {
  return JSON.parse(JSON.stringify(Object.fromEntries(
    Object.entries(values).filter(([field]) => !COMMAND_OWNED_FORM_METADATA.has(field)),
  )));
}

interface ObservedHomeForm {
  owner: string;
  values: FormValues;
  edits: Map<keyof FormValues, { before: unknown; after: unknown }>;
  operatorEditedFields: Set<keyof FormValues>;
}

function persistedField(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

const AUTOSAVE_DURABLE_DELAY_MS = 120;
const homeFormDurableWriter = new KeyedDurableWriter(AUTOSAVE_DURABLE_DELAY_MS);

/** Flush pending attributed form writes before an imperative durability boundary. */
export function flushPendingHomeFormWrites(): void {
  homeFormDurableWriter.flushAll();
}

export interface HomeFormIdentityFences {
  /** The run for which the visible form has been explicitly settled. */
  lastFormRunIdRef: MutableRefObject<string>;
  /** Prevents watch emissions during an atomic sync/reset handoff from saving. */
  formHandoffRef: MutableRefObject<boolean>;
  /** Fields marked by Home after a deliberate programmatic form update. */
  programmaticResetRef: MutableRefObject<{
    snapshot: FormValues;
    fields: ReadonlyArray<keyof FormValues>;
    preserveJournal?: boolean;
  } | null>;
}

/** Pure guard kept testable independently of react-hook-form's watch timing. */
export function shouldAutosaveHomeForm(
  stored: FormValues,
  incoming: FormValues,
  formRunId: string,
  currentRunId: string,
  handoffInProgress: boolean,
  readOnly = false,
  currentFormValues: FormValues = incoming,
): boolean {
  return !readOnly
    && formRunId === currentRunId
    && !handoffInProgress
    // A canonical reset can advance RHF before React commits its previous
    // watch emission. That stale emission is not a new operator edit.
    && deepEqual(
      JSON.parse(JSON.stringify(incoming)),
      JSON.parse(JSON.stringify(currentFormValues)),
    )
    // Registered optional controls can add own properties with value undefined.
    // Browser persistence omits those properties. Comparing the raw watch
    // object with its JSON round-trip would otherwise invent another edit on
    // every render, restamp the run and keep lifecycle commands waiting on sync.
    // Compare the read-normalized representation too: a legacy alias or zero
    // machine duration is already normalized by loadRunValues/buildPayload.
    // Rewriting its equivalent raw form cannot change the canonical values.
    && !deepEqual(
      ordinaryFormValues(normalizeRunValuesSnapshot(stored)),
      ordinaryFormValues(normalizeRunValuesSnapshot(incoming)),
    )
    && !isEmptyOverPopulated(incoming, stored);
}

export const HOME_RECIPE_ROW_FIELDS = [
  "doughRecipe", "frontlineRecipe",
  "app1CheeseRecipe", "app2CheeseRecipe", "app3CheeseRecipe", "app4CheeseRecipe",
] as const;
const RECIPE_ROW_FIELDS = HOME_RECIPE_ROW_FIELDS;

/** Catalog ID enrichment is not an operator edit of a shared recipe. */
export function prepareHomeFormWrite(
  baseline: FormValues,
  submitted: FormValues,
  latest: FormValues,
): { values: FormValues; catalogBackfillOnly: boolean } {
  const before = JSON.parse(JSON.stringify(baseline)) as FormValues;
  const comparable = JSON.parse(JSON.stringify(submitted)) as FormValues;
  let addedId = false;
  for (const field of RECIPE_ROW_FIELDS) {
    if (!Array.isArray(before[field]) || !Array.isArray(comparable[field])) {
      continue;
    }
    if (before[field].length !== comparable[field].length) continue;
    comparable[field].forEach((row, index) => {
      if (before[field][index].ingredientId === undefined && row.ingredientId?.trim()) {
        delete row.ingredientId;
        addedId = true;
      }
    });
  }
  const beforeRecord = before as unknown as Record<string, unknown>;
  const comparableRecord = comparable as unknown as Record<string, unknown>;
  const latestRecord = JSON.parse(JSON.stringify(latest)) as Record<string, unknown>;
  const submittedRecord = submitted as unknown as Record<string, unknown>;
  const changedKeys = [...new Set([
    ...Object.keys(beforeRecord),
    ...Object.keys(comparableRecord),
  ])].filter((key) =>
    !COMMAND_OWNED_FORM_METADATA.has(key)
    && !deepEqual(beforeRecord[key], comparableRecord[key])
  );
  const values = structuredClone(latest);
  const valuesRecord = values as unknown as Record<string, unknown>;

  // A delayed form callback can outlive a canonical update. Apply its genuine
  // edits only when the latest durable value still matches its baseline.
  for (const key of changedKeys) {
    if (!deepEqual(beforeRecord[key], latestRecord[key])) continue;
    if (Object.prototype.hasOwnProperty.call(comparableRecord, key)) {
      valuesRecord[key] = structuredClone(submittedRecord[key]);
    } else {
      delete valuesRecord[key];
    }
  }

  const catalogBackfillOnly =
    addedId && deepEqual(ordinaryFormValues(before), ordinaryFormValues(comparable));

  // Add catalog IDs only to rows that still match the captured baseline.
  for (const field of RECIPE_ROW_FIELDS) {
    if (
      !Array.isArray(before[field])
      || !Array.isArray(submitted[field])
      || !Array.isArray(values[field])
      || before[field].length !== submitted[field].length
      || before[field].length !== values[field].length
    ) continue;
    submitted[field].forEach((row, index) => {
      const current = values[field][index];
      if (
        before[field][index].ingredientId === undefined
        && row.ingredientId?.trim()
        && deepEqual(current, before[field][index])
      ) {
        current.ingredientId = row.ingredientId;
      }
    });
  }
  return { values, catalogBackfillOnly };
}

/** Keep newer shared profile values when a delayed run autosave carries stale fields. */
export function rebaseProfileAutosaveValues(
  submitted: FormValues,
  latestProfile: FormValues | null,
  baseline: FormValues,
): FormValues {
  return latestProfile
    ? mergeProfileIntoOpenFormPreservingConcurrentEdits(
      submitted,
      latestProfile,
      baseline,
    )
    : submitted;
}

export function clearSeededFlagForAutosave(
  current: DayState,
  runId: string,
  capturedRunWasSeeded: boolean,
): { dayState: DayState; changed: boolean } {
  if (!capturedRunWasSeeded) return { dayState: current, changed: false };
  const selected = current.runs[current.currentIndex];
  if (selected?.id !== runId || !selected.seeded) {
    return { dayState: current, changed: false };
  }
  return {
    dayState: {
      ...current,
      runs: current.runs.map((candidate) =>
        candidate.id === runId ? { ...candidate, seeded: false } : candidate,
      ),
    },
    changed: true,
  };
}

/**
 * Owns the two synchronous form identity fences. Home deliberately retains
 * canonical day state and chooses every imperative reset target.
 */
export function useHomeFormIdentityFences(): HomeFormIdentityFences {
  return {
    lastFormRunIdRef: useRef(""),
    formHandoffRef: useRef(false),
    programmaticResetRef: useRef<{
      snapshot: FormValues;
      fields: ReadonlyArray<keyof FormValues>;
      preserveJournal?: boolean;
    } | null>(null),
  };
}

interface HomeFormLifecycleOptions {
  currentRunId: string;
  persistenceScope: string;
  dayStateRef: MutableRefObject<DayState>;
  form: UseFormReturn<FormValues>;
  values: FormValues;
  fences: HomeFormIdentityFences;
  lastLocalEditRef: MutableRefObject<number>;
  resetFieldArrays: (values: FormValues) => void;
  mergeRunDefaults: (values: Partial<FormValues> | undefined) => FormValues;
  saveDayState: (dayState: DayState) => void;
  setDayState: Dispatch<SetStateAction<DayState>>;
  canManageProfiles: boolean;
  readOnly?: boolean;
  /** A genuine operator edit was recognized, before its durable write. */
  onLocalEdit?: (runId: string) => void;
  saveProfileForRun: (brand: string, flavor: string, values: FormValues) => boolean;
  propagateProfileToPendingRuns: (brand: string, flavor: string) => Promise<unknown>;
  schedulePush: (dayState: DayState, delay?: number, trigger?: "edit") => void;
  flashSaved: () => void;
}

/**
 * Keeps the form bound to Home's current run and persists genuine form edits.
 * The guards intentionally live together: moving either away from the other
 * makes an intermediate run switch capable of copying a prior run's values.
 */
export function useHomeFormLifecycle({
  currentRunId,
  persistenceScope,
  dayStateRef,
  form,
  values,
  fences,
  lastLocalEditRef,
  resetFieldArrays,
  mergeRunDefaults,
  saveDayState,
  setDayState,
  canManageProfiles,
  readOnly = false,
  onLocalEdit,
  saveProfileForRun,
  propagateProfileToPendingRuns,
  schedulePush,
  flashSaved,
}: HomeFormLifecycleOptions) {
  const observedFormRef = useRef<ObservedHomeForm | null>(null);
  const formState = form.formState;
  const dirtyFields = formState.dirtyFields;
  useEffect(() => {
    if (readOnly) return;
    // RHF invokes watch observers synchronously from a native change event.
    // Record user intent and its pending field journal before a sync response
    // can adopt a canonical frame. The value-diff effect still owns durable writes.
    const subscription = form.watch((_values, event) => {
      if (event.type !== "change") return;
      lastLocalEditRef.current = Date.now();
      if (
        !currentRunId
        || fences.lastFormRunIdRef.current !== currentRunId
      ) return;
      const fieldName = event.name?.split(".")[0] as keyof FormValues | undefined;
      if (
        !fieldName
        || COMMAND_OWNED_FORM_METADATA.has(fieldName)
      ) return;
      const stored = loadRunValues(currentRunId);
      const pending = mergeDirtyFormRunValueEdits(
        loadRunValueLocalEdits(currentRunId),
        stored,
        form.getValues(),
        [fieldName],
        loadRunValueFieldVersions()[currentRunId] ?? {},
      );
      saveRunValueLocalEdits(currentRunId, pending);
    });
    return () => subscription.unsubscribe();
  }, [
    currentRunId,
    fences.lastFormRunIdRef,
    form.getValues,
    form.watch,
    lastLocalEditRef,
    readOnly,
  ]);

  useEffect(() => {
    // The previous run/scope's delayed callback captured its immutable identity.
    // Persist it before settling the visible form for a different identity.
    flushPendingHomeFormWrites();
    if (!currentRunId) return;
    const stored = loadRunValues(currentRunId);
    if (
      shouldHealFormFromStored(
        form.getValues(),
        stored,
        lastLocalEditRef.current,
        Date.now(),
      )
    ) {
      const merged = mergeRunDefaults(stored);
      fences.lastFormRunIdRef.current = currentRunId;
      form.reset(merged);
      resetFieldArrays(merged);
    } else if (
      shouldResetFormOnRunSwitch(
        form.getValues(),
        mergeRunDefaults(stored),
        fences.lastFormRunIdRef.current === currentRunId,
      )
    ) {
      const merged = mergeRunDefaults(stored);
      fences.lastFormRunIdRef.current = currentRunId;
      form.reset(merged);
      resetFieldArrays(merged);
    } else {
      fences.lastFormRunIdRef.current = currentRunId;
    }
    // switchToRun keeps this fence raised across the React commit so a stale
    // watch snapshot cannot be attributed to the newly selected run. The old
    // form was flushed before the fence; re-queue the canonical state now that
    // the target run's form identity is settled.
    if (
      fences.formHandoffRef.current
      && fences.lastFormRunIdRef.current === currentRunId
    ) {
      fences.formHandoffRef.current = false;
      schedulePush(dayStateRef.current);
    }
    // A run identity transition, not changing helper identities, owns this heal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRunId, persistenceScope]);

  useEffect(() => {
    const flush = () => flushPendingHomeFormWrites();
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, []);

  useEffect(() => {
    if (readOnly) return;
    let dayState = dayStateRef.current;
    const run = dayState.runs[dayState.currentIndex];
    const runId = run?.id;
    if (!runId) return;
    const stored = loadRunValues(runId);
    // Validate the actual RHF snapshot before attributing any field changes.
    // Durable canonical adoption can precede the async profile-to-form refresh:
    // an unchanged old form in that interval is not a new operator edit.
    if (
      fences.lastFormRunIdRef.current !== runId
      || fences.formHandoffRef.current
      || !deepEqual(persistedField(values), persistedField(form.getValues()))
      || isEmptyOverPopulated(values, stored)
    ) return;
    const writeKey = `${persistenceScope}:${runId}`;
    const observed: ObservedHomeForm = observedFormRef.current?.owner === writeKey
      ? observedFormRef.current
      : {
        owner: writeKey,
        values: structuredClone(stored),
        edits: new Map(),
        operatorEditedFields: new Set(),
      };
    const programmaticReset = fences.programmaticResetRef.current;
    const programmaticFields = new Set<keyof FormValues>();
    const preserveProgrammaticJournalFields = new Set<keyof FormValues>();
    if (programmaticReset) {
      fences.programmaticResetRef.current = null;
      for (const field of programmaticReset.fields) {
        const matchesProgrammaticSnapshot = deepEqual(
          persistedField(values[field]),
          persistedField(programmaticReset.snapshot[field]),
        );
        if (matchesProgrammaticSnapshot) {
          programmaticFields.add(field);
          if (programmaticReset.preserveJournal) preserveProgrammaticJournalFields.add(field);
          (observed.values as Record<string, unknown>)[field] = persistedField(stored[field]);
        } else {
          // The marker outlived its programmatic render and the operator has
          // changed this same field since then. Rebase only this field before
          // treating the current value as a fresh edit.
          (observed.values as Record<string, unknown>)[field] = persistedField(stored[field]);
        }
        observed.edits.delete(field);
        observed.operatorEditedFields.delete(field);
      }
    }
    const edits = new Map(observed.edits);
    const changedFields = new Set<keyof FormValues>();
    const nextObservedValues = structuredClone(values);
    let changed = programmaticFields.size > 0;
    for (const field of programmaticFields) {
      (nextObservedValues as Record<string, unknown>)[field] = persistedField(stored[field]);
    }
    for (const field of new Set([...Object.keys(observed.values), ...Object.keys(values)])) {
      const key = field as keyof FormValues;
      if (programmaticFields.has(key)) {
        changedFields.add(key);
        continue;
      }
      if (COMMAND_OWNED_FORM_METADATA.has(field)
        || deepEqual(persistedField(observed.values[key]), persistedField(values[key]))) continue;
      changedFields.add(key);
      if (
        RECIPE_ROW_FIELDS.includes(key as typeof RECIPE_ROW_FIELDS[number])
        && !form.getFieldState(key, formState).isDirty
        && !observed.operatorEditedFields.has(key)
      ) {
        // Profile and canonical sync refreshes can reset a recipe array while
        // an older render is still mounted. Only a dirty RHF field represents
        // an operator recipe edit; never journal a programmatic reset as a new
        // value that can later overwrite the refreshed pending-run snapshot.
        changed = edits.delete(key) || changed;
        (nextObservedValues as Record<string, unknown>)[field] =
          persistedField(stored[key]);
        continue;
      }
      if (RECIPE_ROW_FIELDS.includes(key as typeof RECIPE_ROW_FIELDS[number])) {
        observed.operatorEditedFields.add(key);
      }
      if (deepEqual(persistedField(stored[key]), persistedField(values[key]))) {
        // A canonical adoption (or an operator undo) also retires an already
        // queued edit of this field. It must not replay an intermediate value.
        changed = edits.delete(key) || changed;
      } else {
        const previous = edits.get(key);
        if (!previous || !deepEqual(persistedField(previous.after), persistedField(values[key]))) {
          edits.set(key, {
            before: previous ? previous.before : structuredClone(observed.values[key]),
            after: structuredClone(values[key]),
          });
          changed = true;
        }
      }
    }
    observed.values = nextObservedValues;
    observedFormRef.current = observed;
    if (!changed) return;
    const pendingJournal = loadRunValueLocalEdits(runId);
    for (const key of changedFields) {
      if (preserveProgrammaticJournalFields.has(key)) continue;
      if (deepEqual(persistedField(stored[key]), persistedField(values[key]))) {
        delete pendingJournal[key];
      }
    }
    saveRunValueLocalEdits(runId, pendingJournal);
    observed.edits = edits;
    if (edits.size === 0) {
      homeFormDurableWriter.cancel(writeKey);
      return;
    }
    let capturedBaseline = structuredClone(stored);
    let capturedValues = structuredClone(stored);
    for (const [field, edit] of edits) {
      capturedBaseline = { ...capturedBaseline, [field]: edit.before };
      capturedValues = { ...capturedValues, [field]: edit.after };
    }
    const preparedCapture = prepareHomeFormWrite(
      capturedBaseline,
      capturedValues,
      stored,
    );
    let capturedFieldVersions: Partial<Record<keyof FormValues, number>> = {};
    if (!preparedCapture.catalogBackfillOnly) {
      const currentVersions = loadRunValueFieldVersions()[runId] ?? {};
      const pending = mergePendingRunValueEdits(
        loadRunValueLocalEdits(runId),
        capturedBaseline,
        preparedCapture.values,
        currentVersions,
      );
      saveRunValueLocalEdits(runId, pending);
      // Report before the durable debounce so cached server totals never
      // outlive the value the operator can already see.
      onLocalEdit?.(runId);
      capturedFieldVersions = Object.fromEntries([...edits.keys()].map((field) => [
        field,
        pending[field]?.fieldVersion ?? currentVersions[field] ?? 0,
      ])) as Partial<Record<keyof FormValues, number>>;
    }

    // Protect the live form as soon as a local edit is recognized. Waiting for
    // the durable debounce leaves a window in which an older acknowledgement
    // can reset the selection and then be mistaken for another operator edit.
    // This is only the UI quiet-window fence, not a canonical version stamp.
    lastLocalEditRef.current = Date.now();
    const capturedRun = { ...run };
    homeFormDurableWriter.schedule(writeKey, () => {
      const latestValues = loadRunValues(runId);
      const callbackBaseline = structuredClone(capturedBaseline);
      const callbackValues = structuredClone(capturedValues);
      const latestVersions = loadRunValueFieldVersions()[runId] ?? {};
      const latestPending = loadRunValueLocalEdits(runId);
      let discardedSupersededEdit = false;
      const applySnapshot = (
        target: FormValues,
        field: keyof FormValues,
        snapshot: PersistedFieldSnapshot,
      ) => {
        const record = target as unknown as Record<string, unknown>;
        if (snapshot.present) record[field] = structuredClone(snapshot.value);
        else delete record[field];
      };
      for (const field of edits.keys()) {
        const currentVersion = latestVersions[field] ?? 0;
        if (currentVersion <= (capturedFieldVersions[field] ?? 0)) continue;
        const stillPending = latestPending[field];
        const rebasedPending = stillPending
          ? reconcilePendingRunValueEdits(
              latestValues,
              { [field]: stillPending },
              latestVersions,
            ).pending[field]
          : undefined;
        if (rebasedPending?.fieldVersion === currentVersion) {
          latestPending[field] = rebasedPending;
          applySnapshot(callbackBaseline, field, rebasedPending.before);
          applySnapshot(callbackValues, field, rebasedPending.after);
        } else {
          delete latestPending[field];
          discardedSupersededEdit = true;
          applySnapshot(callbackBaseline, field, {
            present: Object.hasOwn(latestValues, field),
            value: latestValues[field],
          });
          applySnapshot(callbackValues, field, {
            present: Object.hasOwn(latestValues, field),
            value: latestValues[field],
          });
        }
      }
      if (discardedSupersededEdit) saveRunValueLocalEdits(runId, latestPending);
      const write = prepareHomeFormWrite(callbackBaseline, callbackValues, latestValues);
      // Canonical sync recovery can commit the edits this debounce captured
      // while it is waiting. Re-run the persistence-facing guard after
      // rebasing so optional undefined form properties do not look like edits,
      // and an already-adopted value is not stamped or enqueued again.
      if (!shouldAutosaveHomeForm(latestValues, write.values, runId, runId, false)) {
        if (observed.edits === edits) observed.edits = new Map();
        return;
      }
      const now = Date.now();
      const seededPatch = clearSeededFlagForAutosave(
        dayStateRef.current,
        runId,
        capturedRun.seeded === true,
      );
      if (seededPatch.changed) {
        dayStateRef.current = seededPatch.dayState;
        saveDayState(seededPatch.dayState);
        setDayState(seededPatch.dayState);
      }
      if (!write.catalogBackfillOnly) {
        const pendingEdits = mergePendingRunValueEdits(
          loadRunValueLocalEdits(runId),
          latestValues,
          write.values,
          loadRunValueFieldVersions()[runId] ?? {},
        );
        saveRunValueLocalEdits(runId, pendingEdits);
      }
      saveRunValues(runId, write.values);
      if (!write.catalogBackfillOnly) {
        saveRunValueLocalEdits(
          runId,
          markPendingRunValueEditsPersisted(loadRunValueLocalEdits(runId), write.values),
        );
      }
      markRunValuesUpdated(runId, now);
      if (observed.edits === edits) observed.edits = new Map();
      // A started/paused/ended run owns an immutable recipe snapshot. Its
      // debounced form write must not rewrite the shared profile after a
      // manager edits a recipe for future pending work. Read the latest
      // durable metadata here rather than relying on the render that captured
      // this callback; Start can land while the debounce is waiting.
      const latestRun = dayStateRef.current.runs.find((candidate) => candidate.id === runId);
      const canWriteSharedProfile =
        !!latestRun &&
        !latestRun.startedAt &&
        !latestRun.pausedAt &&
        !latestRun.endedAt;
      if (!write.catalogBackfillOnly && canManageProfiles && canWriteSharedProfile && (capturedRun.brand || capturedRun.flavor)) {
        const latestProfile = loadProfile(capturedRun.brand, capturedRun.flavor);
        const profileValues = rebaseProfileAutosaveValues(
          write.values,
          latestProfile,
          capturedBaseline,
        );
        if (saveProfileForRun(capturedRun.brand, capturedRun.flavor, profileValues)) {
          void propagateProfileToPendingRuns(capturedRun.brand, capturedRun.flavor);
        }
      }
      lastLocalEditRef.current = now;
      // Build the server push from the latest canonical day. A sync adoption or
      // lifecycle edit during the debounce window must never be replaced by the
      // older render that originally scheduled this run-value write.
      schedulePush(dayStateRef.current, undefined, "edit");
      flashSaved();
    });
  }, [values, dirtyFields, persistenceScope, readOnly]);
}
