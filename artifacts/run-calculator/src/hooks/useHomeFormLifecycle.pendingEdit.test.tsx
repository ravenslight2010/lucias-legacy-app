// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useController, useFieldArray, useForm, useWatch } from "react-hook-form";
import { DEFAULT_VALUES, type DayState, type FormValues } from "../types";
import { shouldResetLiveFormForSync } from "../syncStaleBaseRecovery";
import { reconcilePendingRunValueEdits } from "../domain/runValueLocalEdits";
import { useHomeFormLifecycle } from "./useHomeFormLifecycle";

const persistence = vi.hoisted(() => ({
  loadRunValues: vi.fn(), saveRunValues: vi.fn(), markRunValuesUpdated: vi.fn(),
  loadRunValueLocalEdits: vi.fn(), saveRunValueLocalEdits: vi.fn(),
  loadRunValueFieldVersions: vi.fn(),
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

function mount(readOnly = false, extra: Partial<FormValues> = {}, onLocalEdit?: (runId: string) => void) {
  const initial = { ...DEFAULT_VALUES, casesNeeded: 120, app1Type: "Mix", ...extra };
  let stored = structuredClone(initial);
  let journal = {} as Record<string, any>;
  let fieldVersions = {} as Record<string, Record<string, number>>;
  persistence.loadRunValues.mockImplementation(() => structuredClone(stored));
  persistence.saveRunValues.mockImplementation((_id: string, values: FormValues) => {
    stored = structuredClone(values);
  });
  persistence.loadRunValueLocalEdits.mockImplementation(() => structuredClone(journal));
  persistence.saveRunValueLocalEdits.mockImplementation((_id: string, values: Record<string, any>) => {
    journal = structuredClone(values);
  });
  persistence.loadRunValueFieldVersions.mockImplementation(() => structuredClone(fieldVersions));
  const editRef = { current: 0 };
  const programmaticResetRef = { current: null as {
    snapshot: FormValues;
    fields: ReadonlyArray<keyof FormValues>;
    preserveJournal?: boolean;
  } | null };
  const lastFormRunIdRef = { current: "run-a" };
  const formHandoffRef = { current: false };
  const dayStateRef = { current: { runs: [{ id: "run-a", brand: "" }], currentIndex: 0 } as DayState };
  const frontlineOnChange = { current: null as null | ((value: number) => void) };
  const result = renderHook(() => {
    const form = useForm<FormValues>({ defaultValues: initial });
    useFieldArray({ control: form.control, name: "app1CheeseRecipe" });
    frontlineOnChange.current = useController({
      control: form.control,
      name: "frontlineMin",
    }).field.onChange;
    const values = useWatch({ control: form.control });
    useHomeFormLifecycle({
      currentRunId: "run-a", persistenceScope: "pending-edit-test", dayStateRef, form,
      values, fences: {
        lastFormRunIdRef, formHandoffRef,
         programmaticResetRef,
      },
      lastLocalEditRef: editRef,
      resetFieldArrays: (values) => {
        programmaticResetRef.current = { snapshot: structuredClone(values), fields: ["app1CheeseRecipe"] };
      },
      mergeRunDefaults: (values) => ({ ...DEFAULT_VALUES, ...values }),
      saveDayState: vi.fn(), setDayState: vi.fn(), canManageProfiles: false, readOnly, onLocalEdit,
      saveProfileForRun: () => false, propagateProfileToPendingRuns: async () => {},
      schedulePush: vi.fn(), flashSaved: vi.fn(),
    });
    return form;
  });
  return {
    ...result,
    editRef,
    initial,
    formHandoffRef,
    lastFormRunIdRef,
    programmaticResetRef,
    frontlineOnChange,
    adoptStored: (values: FormValues) => { stored = structuredClone(values); },
    getJournal: () => structuredClone(journal),
    adoptFieldVersions: (versions: Record<string, Record<string, number>>) => {
      fieldVersions = structuredClone(versions);
    },
  };
}

it("reports a local edit before the durable write so cached server totals can be dropped", () => {
  const onLocalEdit = vi.fn();
  const { result } = mount(false, {}, onLocalEdit);
  expect(onLocalEdit).not.toHaveBeenCalled();
  act(() => result.current.setValue("casesNeeded", 240, { shouldDirty: true }));
  expect(onLocalEdit).toHaveBeenCalledWith("run-a");
  expect(persistence.saveRunValues).not.toHaveBeenCalled();
});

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

it("marks a direct field change before a sync acknowledgement can reset the form", () => {
  const { result, editRef, initial, getJournal, adoptFieldVersions, frontlineOnChange } = mount();
  adoptFieldVersions({ "run-a": { frontlineMin: 1 } });
  let watchedName: string | undefined;
  const probe = result.current.watch((_values, event) => {
    if (event.type === "change") watchedName = event.name;
  });
  let resetAllowedBeforeEffects = true;

  act(() => {
    frontlineOnChange.current?.(0.1);
    resetAllowedBeforeEffects = shouldResetLiveFormForSync({
      currentRunId: "run-a",
      hasCurrentRunValues: true,
      adoptedPackaging: false,
      explicitRebaseAdoption: false,
      localUpdatedAt: 100,
      remoteUpdatedAt: 200,
      allowForegroundCanonicalFormReset: false,
      localEditQuietMs: Date.now() - editRef.current,
      pushAcknowledged: true,
      emptyOverPopulated: false,
    });
  });

  expect(editRef.current).toBe(Date.now());
  expect(resetAllowedBeforeEffects).toBe(false);
  expect(watchedName).toBe("frontlineMin");
  expect(result.current.getValues("frontlineMin")).toBe(0.1);
  const journal = getJournal();
  expect(journal.frontlineMin).toMatchObject({
    after: { present: true, value: 0.1 },
    fieldVersion: 1,
  });
  const rebased = reconcilePendingRunValueEdits(
    initial,
    journal,
    { frontlineMin: 1 },
  );
  expect(rebased.values.frontlineMin).toBe(0.1);
  probe.unsubscribe();
});

it("journals a direct edit during a handoff when the form identity still matches", () => {
  const { formHandoffRef, getJournal, frontlineOnChange } = mount();
  formHandoffRef.current = true;

  act(() => {
    frontlineOnChange.current?.(0.1);
  });

  expect(getJournal().frontlineMin).toMatchObject({
    after: { present: true, value: 0.1 },
    fieldVersion: 0,
  });
});

it("does not journal a handoff edit against a different run identity", () => {
  const { formHandoffRef, lastFormRunIdRef, getJournal, frontlineOnChange } = mount();
  formHandoffRef.current = true;
  lastFormRunIdRef.current = "run-before-handoff";

  act(() => {
    frontlineOnChange.current?.(0.1);
  });

  expect(getJournal()).toEqual({});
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
    programmaticResetRef.current = { snapshot: structuredClone(canonical), fields: ["app1CheeseRecipe"] };
  });
  // A delayed profile reset can restore the old values without representing
  // an operator edit. It must not become a durable write or a later sync push.
  act(() => {
    result.current.reset(initial);
    programmaticResetRef.current = { snapshot: structuredClone(initial), fields: ["app1CheeseRecipe"] };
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

it("keeps operator attribution for another recipe when a programmatic update touches one field", () => {
  const { result, initial, programmaticResetRef } = mount();
  const editedRows = [{ ingredient: "Synthetic cheese", lbs: 15 }];
  act(() => result.current.setValue("app1CheeseRecipe", editedRows, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));
  expect(persistence.saveRunValues).toHaveBeenCalledTimes(1);

  const programmaticRows = [{ ingredient: "Programmatic sauce", lbs: 8 }];
  act(() => {
    result.current.setValue("frontlineRecipe", programmaticRows);
    programmaticResetRef.current = {
      snapshot: result.current.getValues(),
      fields: ["frontlineRecipe"],
      preserveJournal: true,
    };
  });
  // `frontlineRecipe` is not dirty, while the cheese field's dirty state is reset below.
  act(() => result.current.setValue("app1CheeseRecipe", initial.app1CheeseRecipe, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(120));

  expect(persistence.saveRunValues).toHaveBeenCalledTimes(2);
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a", expect.objectContaining({ app1CheeseRecipe: initial.app1CheeseRecipe }),
  );
});

it("does not let a delayed durable write revive a superseded field revision", () => {
  const { result, initial, adoptStored, adoptFieldVersions } = mount();
  act(() => result.current.setValue("casesNeeded", 121, { shouldDirty: true }));
  act(() => vi.advanceTimersByTime(20));
  act(() => result.current.setValue("app1Type", "New applicator", { shouldDirty: true }));
  // Sync adopted a newer canonical value but has not yet refreshed the live form.
  adoptStored(initial);
  adoptFieldVersions({ "run-a": { casesNeeded: 1 } });

  act(() => vi.advanceTimersByTime(120));

  expect(persistence.saveRunValues).toHaveBeenCalledTimes(1);
  expect(persistence.saveRunValues).toHaveBeenLastCalledWith(
    "run-a",
    expect.objectContaining({ casesNeeded: 120, app1Type: "New applicator" }),
  );
  expect(persistence.markRunValuesUpdated).toHaveBeenCalledTimes(1);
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
