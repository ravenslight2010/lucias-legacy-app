// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useForm } from "react-hook-form";
import { DEFAULT_VALUES, type DayState, type FormValues } from "../types";
import { shouldResetLiveFormForSync } from "../syncStaleBaseRecovery";
import { useHomeFormLifecycle } from "./useHomeFormLifecycle";

const persistence = vi.hoisted(() => ({
  loadRunValues: vi.fn(), saveRunValues: vi.fn(), markRunValuesUpdated: vi.fn(),
}));
vi.mock("../adapters/browserRunPersistence", () => persistence);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_800_000_000_000);
  vi.clearAllMocks();
});
afterEach(() => { cleanup(); vi.clearAllTimers(); vi.useRealTimers(); });

function mount(readOnly = false) {
  const initial = { ...DEFAULT_VALUES, casesNeeded: 120, app1Type: "Mix" };
  let stored = structuredClone(initial);
  persistence.loadRunValues.mockImplementation(() => structuredClone(stored));
  persistence.saveRunValues.mockImplementation((_id: string, values: FormValues) => {
    stored = structuredClone(values);
  });
  const editRef = { current: 0 };
  const dayStateRef = { current: { runs: [{ id: "run-a", brand: "" }], currentIndex: 0 } as DayState };
  const result = renderHook(() => {
    const form = useForm<FormValues>({ defaultValues: initial });
    useHomeFormLifecycle({
      currentRunId: "run-a", persistenceScope: "pending-edit-test", dayStateRef, form,
      values: form.watch(), fences: {
        lastFormRunIdRef: { current: "run-a" }, formHandoffRef: { current: false },
      },
      lastLocalEditRef: editRef, resetFieldArrays: vi.fn(),
      mergeRunDefaults: (values) => ({ ...DEFAULT_VALUES, ...values }),
      saveDayState: vi.fn(), setDayState: vi.fn(), canManageProfiles: false, readOnly,
      saveProfileForRun: () => false, propagateProfileToPendingRuns: async () => {},
      schedulePush: vi.fn(), flashSaved: vi.fn(),
    });
    return form;
  });
  return { ...result, editRef, initial };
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
