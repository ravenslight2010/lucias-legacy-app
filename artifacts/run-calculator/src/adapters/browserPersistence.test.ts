// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_VALUES, RUN_KEY } from "../types";
import {
  loadRunValueLocalEdits,
  loadRunValueFieldVersions,
  loadRunValues,
  loadRunValuesUpdated,
  markRunValuesUpdated,
  saveRunValueLocalEdits,
  saveRunValueFieldVersions,
  saveRunValues,
  subscribeRunValuesWrites,
} from "./browserRunPersistence";
import { applyResetWipe, getStoredResetEpoch } from "./browserResetPersistence";
import { browserRecordStore } from "./browserRecordStore";

afterEach(() => localStorage.clear());

describe("browser run persistence", () => {
  it("bounds corrupt and schema-invalid records behind the adapter fallback", () => {
    localStorage.setItem("corrupt", "{");
    const record = browserRecordStore.record("corrupt", () => ["fallback"], {
      decode: (value) => Array.isArray(value) && value.every((item) => typeof item === "string")
        ? value as string[] : null,
    });
    expect(record.read()).toEqual(["fallback"]);
    localStorage.setItem("corrupt", JSON.stringify([1]));
    expect(record.read()).toEqual(["fallback"]);
  });
  it("normalizes legacy values on cache reads without changing the stored contract", () => {
    localStorage.setItem(RUN_KEY("legacy"), JSON.stringify({
      pep1Type: "Pep - Cured",
      dieType: '11" dies',
      cartoned: "yes",
      mixerLowSec: 0,
      mixerHighSec: 0,
      hopperSec: 0,
    }));
    const values = loadRunValues("legacy");
    expect(values.pep1Type).not.toBe("Pep - Cured");
    expect(values.dieType).toBe('11"');
    expect(values.cartoned).toBe("cartoned");
    expect(values.mixerLowSec).toBe(DEFAULT_VALUES.mixerLowSec);
  });

  it("publishes every run-value write and persists monotonic value timestamps", () => {
    const writes: string[] = [];
    const unsubscribe = subscribeRunValuesWrites((id) => writes.push(id));
    saveRunValues("run-a", { ...DEFAULT_VALUES, casesNeeded: 12 });
    markRunValuesUpdated("run-a", 123);
    unsubscribe();
    expect(writes).toEqual(["run-a"]);
    expect(loadRunValues("run-a").casesNeeded).toBe(12);
    expect(loadRunValuesUpdated()).toEqual({ "run-a": 123 });
  });

  it("persists pending field edits until canonical sync resolves them", () => {
    const edit = {
      before: { present: true, value: 30 },
      after: { present: true, value: 31 },
      fieldVersion: 4,
    };
    saveRunValueLocalEdits("run-a", { cycleSpeed: edit });
    expect(loadRunValueLocalEdits("run-a")).toEqual({ cycleSpeed: edit });

    saveRunValueLocalEdits("run-a", {});
    expect(loadRunValueLocalEdits("run-a")).toEqual({});
    expect(localStorage.getItem("run-calc-runvalues-local-edits:run-a")).toBeNull();
  });

  it("keeps optional timing fields and canonical field versions in the journal", () => {
    const edits = {
      pressOvenMin: {
        before: { present: false },
        after: { present: true, value: 4 },
        fieldVersion: 2,
      },
      frontlineMin: {
        before: { present: true, value: 8 },
        after: { present: false },
        fieldVersion: 5,
      },
    };
    saveRunValueLocalEdits("run-a", edits);
    saveRunValueFieldVersions({
      "run-a": { pressOvenMin: 2, frontlineMin: 5 },
    });

    expect(loadRunValueLocalEdits("run-a")).toEqual(edits);
    expect(loadRunValueFieldVersions()).toEqual({
      "run-a": { pressOvenMin: 2, frontlineMin: 5 },
    });
  });

  it("persists prior local writes needed to rebase a queued edit", () => {
    const edit = {
      before: { present: true, value: 30 },
      after: { present: true, value: 32 },
      fieldVersion: 4,
      persistedAfter: { present: true, value: 31 },
      localHistory: [{ present: true, value: 31 }],
    };
    saveRunValueLocalEdits("run-a", { cycleSpeed: edit });

    expect(loadRunValueLocalEdits("run-a")).toEqual({ cycleSpeed: edit });
  });
});

describe("browser reset persistence", () => {
  it("wipes run-calculator cache keys once and retains the honored epoch", () => {
    localStorage.setItem("run-calc-day", "old");
    localStorage.setItem("run-calc-runvalues-local-edits:run-a", "pending");
    localStorage.setItem("run-calc-profile-a", "old");
    localStorage.setItem("run-calc-history", "completed");
    localStorage.setItem("run-calc-completed-history-outbox.live", "pending");
    localStorage.setItem("run-calc-completed-history-cache.live", "canonical");
    localStorage.setItem("unrelated", "keep");
    expect(applyResetWipe(7)).toBe(true);
    expect(getStoredResetEpoch()).toBe(7);
    expect(localStorage.getItem("run-calc-day")).toBeNull();
    expect(localStorage.getItem("run-calc-runvalues-local-edits:run-a")).toBeNull();
    expect(localStorage.getItem("run-calc-history")).toBe("completed");
    expect(localStorage.getItem("run-calc-completed-history-outbox.live")).toBe("pending");
    expect(localStorage.getItem("run-calc-completed-history-cache.live")).toBe("canonical");
    expect(localStorage.getItem("unrelated")).toBe("keep");
    expect(applyResetWipe(7)).toBe(false);
    expect(applyResetWipe(6)).toBe(false);
  });
});