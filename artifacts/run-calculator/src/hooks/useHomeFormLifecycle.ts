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
import { loadRunValues, markRunValuesUpdated, saveRunValues } from "../adapters/browserRunPersistence";
import { KeyedDurableWriter } from "../keyedDurableWriter";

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
    && !deepEqual(
      JSON.parse(JSON.stringify(stored)),
      JSON.parse(JSON.stringify(incoming)),
    )
    && !isEmptyOverPopulated(incoming, stored);
}

const RECIPE_ROW_FIELDS = [
  "doughRecipe", "frontlineRecipe",
  "app1CheeseRecipe", "app2CheeseRecipe", "app3CheeseRecipe", "app4CheeseRecipe",
] as const;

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
  const catalogBackfillOnly = addedId && deepEqual(before, comparable);
  // A delayed form save owns its actual field edits, not the entire old
  // render. Preserve canonical recipe rows/counters that changed while this
  // write waited, including when an operator edit accompanies ID enrichment.
  let values = structuredClone(latest);
  for (const field of new Set([...Object.keys(before), ...Object.keys(comparable)])) {
    const key = field as keyof FormValues;
    if (!deepEqual(before[key], comparable[key])) {
      values = { ...values, [key]: structuredClone(submitted[key]) };
    }
  }

  // A canonical recipe edit can land during the debounce. Add IDs only to
  // rows that still match the captured baseline; never restore its quantities,
  // names, order or run counters over a newer snapshot.
  for (const field of RECIPE_ROW_FIELDS) {
    if (!Array.isArray(before[field]) || !Array.isArray(submitted[field]) || !Array.isArray(values[field])) continue;
    if (before[field].length !== values[field].length) continue;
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
  saveProfileForRun,
  propagateProfileToPendingRuns,
  schedulePush,
  flashSaved,
}: HomeFormLifecycleOptions) {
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
    if (!shouldAutosaveHomeForm(
      stored,
      values,
      fences.lastFormRunIdRef.current,
      runId,
      fences.formHandoffRef.current,
      readOnly,
      form.getValues(),
    )) return;

    // Protect the live form as soon as a local edit is recognized. Waiting for
    // the durable debounce leaves a window in which an older acknowledgement
    // can reset the selection and then be mistaken for another operator edit.
    // This is only the UI quiet-window fence, not a canonical version stamp.
    lastLocalEditRef.current = Date.now();
    const capturedRun = { ...run };
    const capturedValues = structuredClone(values);
    const writeKey = `${persistenceScope}:${runId}`;
    homeFormDurableWriter.schedule(writeKey, () => {
      const latestValues = loadRunValues(runId);
      const write = prepareHomeFormWrite(stored, capturedValues, latestValues);
      // Canonical sync recovery can commit the edits this debounce captured
      // while it is waiting. Re-run the persistence-facing guard after
      // rebasing so optional undefined form properties do not look like edits,
      // and an already-adopted value is not stamped or enqueued again.
      if (!shouldAutosaveHomeForm(latestValues, write.values, runId, runId, false)) return;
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
      saveRunValues(runId, write.values);
      markRunValuesUpdated(runId, now);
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
        if (saveProfileForRun(capturedRun.brand, capturedRun.flavor, write.values)) {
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
  }, [values, persistenceScope, readOnly]);
}