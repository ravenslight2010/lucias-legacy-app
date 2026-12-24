// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { DEFAULT_VALUES, type DayState, type FormValues } from "../types";
import { shouldResetLiveFormForSync } from "../syncStaleBaseRecovery";
import { useHomeFormLifecycle } from "./useHomeFormLifecycle";

const persistence = vi.hoisted(() => ({
  loadRunValues: vi.fn(), saveRunValues: vi.fn(), markRunValuesUpdated: vi.fn(),
}));
vi.mock("../adapters/browserRunPersistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../adapters/browserRunPersistence")>()),
  ...persistence,
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  vi.clearAllMocks();
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

function mount(readOnly = false, extra: Partial<FormValues> = {}) {
  const initial = { ...DEFAULT_VALUES, casesNeeded: 120, app1Type: "Mix", ...extra };
  let stored = structuredClone(initial);
  persistence.loadRunValues.mockImplementation(() => structuredClone(stored));
  persistence.saveRunValues.mockImplementation((_id: string, values: FormValues) => {
    stored = structuredClone(values);
  });
  const editRef = { current: 0 };
  const programmaticResetRef = { current: null as FormValues | null };
  const dayStateRef = { current: { runs: [{ id: "run-a", brand: "" }], currentIndex: 0 } as DayState };
  const result = renderHook(() => {
    const form = useForm<FormValues>({ defaultValues: initial });
    useFieldArray({ control: form.control, name: "app1CheeseRecipe" });
    const values = useWatch({ control: form.control });
    useHomeFormLifecycle({
      currentRunId: "run-a", persistenceScope: "pending-edit-test", dayStateRef, form,
      values, fences: {
        lastFormRunIdRef: { current: "run-a" }, formHandoffRef: { current: false },
         programmaticResetRef,
      },
      lastLocalEditRef: editRef,
      resetFieldArrays: (values) => { programmaticResetRef.current = structuredClone(values); },
      mergeRunDefaults: (values) => ({ ...DEFAULT_VALUES, ...values }),
      saveDayState: vi.fn(), setDayState: vi.fn(), canManageProfiles: false, readOnly,
      saveProfileForRun: () => false, propagateProfileToPendingRuns: async () => {},
      schedulePush: vi.fn(), flashSaved: vi.fn(),
    });
    return form;
  });
  return {
    ...result,
    editRef,
    initial,
    programmaticResetRef,
    adoptStored: (values: FormValues) => { stored = structuredClone(values); },
  };
}

it("protects a selected recipe from an old acknowledgement before the durable debounce", () => {
  const { result, editRef, initial } = mount();
  act(() => result.current.setValue("app1Type", "New applicator", { shouldDirty: true }));
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(20);
    const resetAllowed = shouldResetLiveFormForSync({
      currentRunId: "run-a", hasCurrentRunValues: true, adoptedPackaging: false,
      explicitRebaseAdoption: false, localUpdatedAt: 100, remoteUpdatedAt: 100,
      allowForegroundCanonicalFormReset: false,
      localEditQuietMs: Date.now() - editRef.current, pushAcknowledged: true,
      emptyOverPopulated: false,
    });
    if (resetAllowed) result.current.reset(initial);
  });
  expect(result.current.getValues("app1Type")).toBe("New applicator");
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ app1Type: "New applicator" }),
  );
  expect(persistence.markRunValuesUpdated).toHaveBeenCalledTimes(1);
});

it("does not claim an editing window or write for a read-only display", () => {
  const { result, editRef } = mount(true);
  act(() => result.current.setValue("app1Type", "Canonical refresh"));
  act(() => vi.advanceTimersByTime(200));
  expect(editRef.current).toBe(0);
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
});

it("does not enqueue a stale timer anchor when a partial canonical form update arrives", () => {
  const { result, editRef, initial, adoptStored } = mount();
  const canonical = { ...initial, app1BatchesMade: 3, app1BatchAnchorNetSec: 6.224 };
  adoptStored(canonical);
  // A proven batch counter can reach the form while its noneditable timer
  // anchor still reflects the previous render. That is not an operator edit.
  act(() => result.current.setValue("app1BatchesMade", 3, { shouldDirty: false }));
  act(() => vi.advanceTimersByTime(200));
  expect(editRef.current).toBe(0);
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();

  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ casesNeeded: 121, app1BatchesMade: 3, app1BatchAnchorNetSec: 6.224 }),
  );
  expect(persistence.markRunValuesUpdated).toHaveBeenCalledTimes(1);
});

it("does not publish an unchanged old form over a newly confirmed recipe", () => {
  const { result, rerender, editRef, initial, adoptStored } = mount();
  const canonical = {
    ...initial, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 20 }],
  };
  adoptStored(canonical);
  // Storage/SSE adoption precedes the awaited profile-to-form refresh.
  rerender();
  act(() => vi.advanceTimersByTime(200));
  expect(editRef.current).toBe(0);
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();

  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ casesNeeded: 121, app1CheeseRecipe: canonical.app1CheeseRecipe }),
  );
});

it("does not persist a stale programmatic recipe reset over a confirmed recipe", () => {
  const { result, initial, adoptStored, programmaticResetRef } = mount();
  const canonical = {
    ...initial, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 20 }],
  };
  adoptStored(canonical);
  act(() => {
    result.current.reset(canonical);
    programmaticResetRef.current = structuredClone(canonical);
  });
  // A delayed profile reset can restore the old values without representing
  // an operator edit. It must not become a durable write or a later sync push.
  act(() => {
    result.current.reset(initial);
    programmaticResetRef.current = structuredClone(initial);
  });
  act(() => vi.advanceTimersByTime(200));
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();

  // A deliberate recipe edit remains eligible for autosave after that reset.
  const operatorRows = [{ ingredient: "Synthetic cheese", lbs: 15 }];
  act(() => result.current.setValue("app1CheeseRecipe", operatorRows, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ app1CheeseRecipe: operatorRows }),
  );
});

it("persists a deliberate recipe revert after an earlier edit was saved", () => {
  const { result, initial } = mount();
  const editedRows = [{ ingredient: "Synthetic cheese", lbs: 15 }];
  act(() => result.current.setValue("app1CheeseRecipe", editedRows, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(1);

  // RHF clears isDirty when the operator returns to the original default,
  // but this is a real second edit because the field previously changed.
  act(() => result.current.setValue("app1CheeseRecipe", initial.app1CheeseRecipe, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(2);
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ app1CheeseRecipe: initial.app1CheeseRecipe }),
  );
});

it("coalesces two real edits without claiming a stale recipe that never changed in the form", () => {
  const { result, initial, adoptStored } = mount();
  const canonical = {
    ...initial, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 20 }],
  };
  adoptStored(canonical);
  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(20));
  act(() => result.current.setValue("app1Type", "New applicator", { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(1);
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({
      casesNeeded: 121, app1Type: "New applicator", app1CheeseRecipe: canonical.app1CheeseRecipe,
    }),
  );
});

it("drops an already-adopted pending edit without restoring an intermediate canonical recipe", () => {
  const { result, initial, adoptStored } = mount();
  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  const intermediate = {
    ...initial, casesNeeded: 121, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 20 }],
  };
  adoptStored(intermediate);
  act(() => result.current.setValue("app1CheeseRecipe", intermediate.app1CheeseRecipe));
  const newest = {
    ...intermediate, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 30 }],
  };
  adoptStored(newest);
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
});

it("retains a genuine recipe edit alongside a concurrent unrelated canonical update", () => {
  const { result, initial, adoptStored } = mount();
  const editedRows = [{ ingredient: "Synthetic cheese", lbs: 15 }];
  act(() => result.current.setValue("app1CheeseRecipe", editedRows, { shouldDirty: true }));
  adoptStored({ ...initial, casesNeeded: 150 });
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ casesNeeded: 150, app1CheeseRecipe: editedRows }),
  );
});

it("does not turn ingredient identity enrichment into a stale recipe replacement", () => {
  const oldRows = [{ ingredient: "Synthetic cheese", lbs: 10 }];
  const { result, initial, adoptStored } = mount(false, { app1CheeseRecipe: oldRows });
  adoptStored({ ...initial, app1CheeseRecipe: [{ ingredient: "Synthetic cheese", lbs: 20 }] });
  act(() => result.current.setValue("app1CheeseRecipe", [
    { ...oldRows[0], ingredientId: "synthetic-catalog-id" },
  ]));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
});

it("cancels an uncommitted field edit when the operator restores its durable value", () => {
  const { result } = mount();
  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  act(() => result.current.setValue("casesNeeded", 120, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
});

it("retains captured edits for the next save if persistence throws", () => {
  const { result } = mount();
  persistence.saveRunValues.mockImplementationOnce(() => { throw new Error("Synthetic storage failure"); });
  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  // The durable writer catches the error and retains a bounded retry.
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(1);
  expect(persistence.loadRunValues("run-a").casesNeeded).toBe(120);
  expect(persistence.markRunValuesUpdated).not.toHaveBeenCalled();
  act(() => result.current.setValue("app1Type", "New applicator", { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(2);
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ casesNeeded: 121, app1Type: "New applicator" }),
  );
  expect(persistence.markRunValuesUpdated).toHaveBeenCalledTimes(1);
});
