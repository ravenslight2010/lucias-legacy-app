import { describe, expect, it } from "vitest";
import { DEFAULT_VALUES } from "../types";
import {
  prepareHomeFormWrite,
  rebaseProfileAutosaveValues,
  shouldAutosaveHomeForm,
} from "./useHomeFormLifecycle";

describe("Home form lifecycle fences", () => {
  it("rejects watch emissions until the form is settled for the selected run", () => {
    const changed = { ...DEFAULT_VALUES, casesNeeded: 20 };
    expect(shouldAutosaveHomeForm(DEFAULT_VALUES, changed, "run-a", "run-b", false)).toBe(false);
    expect(shouldAutosaveHomeForm(DEFAULT_VALUES, changed, "run-a", "run-a", true)).toBe(false);
  });

  it("accepts only a nonblank, changed value for its settled run", () => {
    const changed = { ...DEFAULT_VALUES, casesNeeded: 20 };
    expect(shouldAutosaveHomeForm(DEFAULT_VALUES, changed, "run-a", "run-a", false)).toBe(true);
    expect(shouldAutosaveHomeForm(changed, changed, "run-a", "run-a", false)).toBe(false);
    expect(shouldAutosaveHomeForm(changed, DEFAULT_VALUES, "run-a", "run-a", false)).toBe(false);
  });

  it("never autosaves a changed form on a read-only station display", () => {
    const changed = { ...DEFAULT_VALUES, casesNeeded: 20 };
    expect(shouldAutosaveHomeForm(DEFAULT_VALUES, changed, "run-a", "run-a", false, true)).toBe(false);
  });

  it("rejects a stale watch emission after canonical recovery advances the live form", () => {
    const previousWatch = { ...DEFAULT_VALUES, casesNeeded: 63 };
    const recovered = { ...DEFAULT_VALUES, casesNeeded: 64 };
    expect(shouldAutosaveHomeForm(
      recovered, previousWatch, "run-a", "run-a", false, false, recovered,
    )).toBe(false);
    const edited = { ...recovered, casesNeeded: 65 };
    expect(shouldAutosaveHomeForm(
      recovered, edited, "run-a", "run-a", false, false, edited,
    )).toBe(true);
  });

  it("does not invent an edit when registered optional controls are undefined", () => {
    const watched = { ...DEFAULT_VALUES, app1BatchesMade: undefined, skidsCompleted: undefined };
    const persisted = JSON.parse(JSON.stringify(watched));
    expect(shouldAutosaveHomeForm(persisted, watched, "run-a", "run-a", false)).toBe(false);
  });

  it("does not repeatedly stamp a watch value equivalent to the persisted normalization", () => {
    const stored = { ...DEFAULT_VALUES, casesNeeded: 20 };
    const watched = { ...stored, mixerLowSec: 0 };
    const before = structuredClone(watched);
    expect(shouldAutosaveHomeForm(stored, watched, "run-a", "run-a", false)).toBe(false);
    expect(watched).toEqual(before);
    expect(shouldAutosaveHomeForm(stored, {
      ...watched, mixerLowSec: stored.mixerLowSec + 1,
    }, "run-a", "run-a", false)).toBe(true);
  });

  it("compares optional recipe properties using the actual persistence representation", () => {
    const watched = {
      ...DEFAULT_VALUES,
      doughRecipe: [{ ingredient: "Fixture Flour", lbs: 25, ozPerPizza: undefined }],
    };
    const persisted = JSON.parse(JSON.stringify(watched));
    expect(shouldAutosaveHomeForm(persisted, watched, "run-a", "run-a", false)).toBe(false);
  });

  it("still persists a real clearing of a previously populated optional control", () => {
    const stored = { ...DEFAULT_VALUES, casesNeeded: 20, app1BatchesMade: 5 };
    const cleared = { ...DEFAULT_VALUES, casesNeeded: 20, app1BatchesMade: undefined };
    expect(shouldAutosaveHomeForm(stored, cleared, "run-a", "run-a", false)).toBe(true);
  });

  it.each([
    "app1BatchAnchorNetSec", "app1BatchCorrectionGeneration",
    "pep1StockAnchorNetSec", "pep1StockCorrectionGeneration",
  ] as const)("does not restamp a confirmed runtime metadata change as a form edit: %s", (field) => {
    const watched = { ...DEFAULT_VALUES, casesNeeded: 120, [field]: 1 };
    const confirmed = { ...watched, [field]: 6 };
    expect(shouldAutosaveHomeForm(confirmed, watched, "run-a", "run-a", false)).toBe(false);
    expect(shouldAutosaveHomeForm(
      confirmed, { ...watched, casesNeeded: 121 }, "run-a", "run-a", false,
    )).toBe(true);
  });

  it("preserves confirmed timing metadata alongside an ordinary setup edit", () => {
    const before = { ...DEFAULT_VALUES, casesNeeded: 120, app1BatchAnchorNetSec: 1 };
    const watched = { ...before, casesNeeded: 121 };
    const latest = { ...before, app1BatchAnchorNetSec: 6 };
    expect(prepareHomeFormWrite(latest, watched, latest).values).toEqual({
      ...latest, casesNeeded: 121,
    });
  });
});

describe("catalog backfill versus shared recipe edits", () => {
  it("rebases an operator edit without restoring an older shared recipe", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }],
    };
    const submitted = { ...baseline, casesNeeded: 150 };
    const latest = {
      ...baseline,
      casesOnCurrentSkid: 7,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };
    const write = prepareHomeFormWrite(baseline, submitted, latest);
    expect(write.values.casesNeeded).toBe(150);
    expect(write.values.casesOnCurrentSkid).toBe(7);
    expect(write.values.app1CheeseRecipe).toEqual(latest.app1CheeseRecipe);
    expect(write.catalogBackfillOnly).toBe(false);
  });

  it("rebases a counter edit plus ID backfill without restoring old quantities", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }],
    };
    const submitted = {
      ...baseline,
      casesOnCurrentSkid: 4,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "catalog-id" }],
    };
    const latest = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };
    const write = prepareHomeFormWrite(baseline, submitted, latest);
    expect(write.values.casesOnCurrentSkid).toBe(4);
    expect(write.values.app1CheeseRecipe).toEqual(latest.app1CheeseRecipe);
    expect(write.catalogBackfillOnly).toBe(false);
  });

  it("still preserves explicit optional-field clearing and real recipe edits", () => {
    const baseline = { ...DEFAULT_VALUES, app1BatchesMade: 5 };
    const submitted = {
      ...baseline,
      app1BatchesMade: undefined,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };
    const latest = { ...baseline, casesOnCurrentSkid: 7 };
    const write = prepareHomeFormWrite(baseline, submitted, latest);
    expect(write.values.app1BatchesMade).toBeUndefined();
    expect(write.values.app1CheeseRecipe).toEqual(submitted.app1CheeseRecipe);
    expect(write.values.casesOnCurrentSkid).toBe(7);
  });

  const fields = [
    "doughRecipe", "frontlineRecipe",
    "app1CheeseRecipe", "app2CheeseRecipe", "app3CheeseRecipe", "app4CheeseRecipe",
  ] as const;

  it.each(fields)("does not treat %s ID backfill as a shared recipe edit", (field) => {
    const baseline = {
      ...DEFAULT_VALUES,
      [field]: [{ ingredient: "Synthetic ingredient", lbs: 10 }],
    };
    const submitted = {
      ...baseline,
      [field]: [{ ingredient: "Synthetic ingredient", lbs: 10, ingredientId: "catalog-id" }],
    };
    const write = prepareHomeFormWrite(baseline, submitted, baseline);
    expect(write.catalogBackfillOnly).toBe(true);
    expect(write.values[field]).toEqual(submitted[field]);
    expect(baseline[field][0]).not.toHaveProperty("ingredientId");

    const newer = {
      ...baseline,
      skidsCompleted: 2,
      [field]: [{ ingredient: "Synthetic ingredient", lbs: 20 }],
    };
    const delayed = prepareHomeFormWrite(baseline, submitted, newer);
    expect(delayed.catalogBackfillOnly).toBe(true);
    expect(delayed.values).toEqual(newer);
  });

  it("preserves newer counters while enriching an otherwise unchanged recipe", () => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "catalog-id" }],
    };
    const newer = { ...baseline, casesOnCurrentSkid: 7 };
    const write = prepareHomeFormWrite(baseline, submitted, newer);
    expect(write.catalogBackfillOnly).toBe(true);
    expect(write.values.casesOnCurrentSkid).toBe(7);
    expect(write.values.app1CheeseRecipe[0].ingredientId).toBe("catalog-id");
  });

  it("keeps a newer canonical recipe when a delayed form callback has stale rows", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }],
    };
    const submitted = {
      ...baseline,
      casesNeeded: baseline.casesNeeded + 1,
      app1CheeseRecipe: [{
        ingredient: "Cheese",
        lbs: 10,
        ingredientId: "catalog-id",
      }],
    };
    const latest = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };

    const write = prepareHomeFormWrite(baseline, submitted, latest);

    expect(write.catalogBackfillOnly).toBe(false);
    expect(write.values.casesNeeded).toBe(submitted.casesNeeded);
    expect(write.values.app1CheeseRecipe).toEqual(latest.app1CheeseRecipe);
  });

  it("does not let a delayed same-field edit replace a newer canonical value", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }],
    };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 15 }],
    };
    const latest = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };

    expect(prepareHomeFormWrite(baseline, submitted, latest)).toEqual({
      values: latest,
      catalogBackfillOnly: false,
    });
  });

  it("keeps a newer shared recipe when a delayed run autosave carries stale rows", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipeName: "Shared Mix",
      app1CheeseRecipe: [{ ingredient: "Mix Ingredient", lbs: 1 }],
      casesNeeded: 40,
    };
    const submitted = {
      ...baseline,
      casesNeeded: 41,
    };
    const latestProfile = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Mix Ingredient", lbs: 2 }],
      casesNeeded: 99,
    };

    const rebased = rebaseProfileAutosaveValues(
      submitted,
      latestProfile,
      baseline,
    );

    expect(rebased.app1CheeseRecipe).toEqual(latestProfile.app1CheeseRecipe);
    expect(rebased.casesNeeded).toBe(41);
  });

  it("keeps a genuine same-field edit made after the profile baseline", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipeName: "Shared Mix",
      app1CheeseRecipe: [{ ingredient: "Mix Ingredient", lbs: 1 }],
    };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Mix Ingredient", lbs: 1.5 }],
    };
    const latestProfile = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Mix Ingredient", lbs: 2 }],
    };

    expect(
      rebaseProfileAutosaveValues(submitted, latestProfile, baseline)
        .app1CheeseRecipe,
    ).toEqual(submitted.app1CheeseRecipe);
  });

  it("keeps a local edit when the canonical snapshot changed another field", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      casesNeeded: 100,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }],
    };
    const submitted = { ...baseline, casesNeeded: 101 };
    const latest = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 20 }],
    };

    const write = prepareHomeFormWrite(baseline, submitted, latest);

    expect(write.values.casesNeeded).toBe(101);
    expect(write.values.app1CheeseRecipe).toEqual(latest.app1CheeseRecipe);
  });

  it.each([
    { ingredient: "Cheese", lbs: 20, ingredientId: "catalog-id" },
    { ingredient: "Different ingredient", lbs: 10, ingredientId: "catalog-id" },
  ])("keeps a real recipe change on the ordinary write path: %j", (row) => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = { ...baseline, app1CheeseRecipe: [row] };
    expect(prepareHomeFormWrite(baseline, submitted, baseline)).toEqual({
      values: submitted,
      catalogBackfillOnly: false,
    });
  });

  it("does not hide replacement of an existing ingredient identity", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "old-id" }],
    };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "new-id" }],
    };
    expect(prepareHomeFormWrite(baseline, submitted, baseline).catalogBackfillOnly).toBe(false);
  });

  it("does not replace an identity another client has already assigned", () => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "stale-id" }],
    };
    const newer = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "canonical-id" }],
    };
    expect(prepareHomeFormWrite(baseline, submitted, newer)).toEqual({
      values: newer,
      catalogBackfillOnly: true,
    });
  });

  it("does not classify an operator counter correction plus ID backfill as metadata only", () => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = {
      ...baseline,
      casesOnCurrentSkid: 4,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "catalog-id" }],
    };
    expect(prepareHomeFormWrite(baseline, submitted, baseline).catalogBackfillOnly).toBe(false);
  });

  it("preserves a newly replaced row set rather than reinserting a stale row", () => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = {
      ...baseline,
      app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10, ingredientId: "catalog-id" }],
    };
    const newer = { ...baseline, app1CheeseRecipe: [] };
    expect(prepareHomeFormWrite(baseline, submitted, newer).values).toEqual(newer);
  });

  it("leaves an omitted recipe array on the ordinary persistence path", () => {
    const baseline = { ...DEFAULT_VALUES, app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 10 }] };
    const submitted = { ...baseline, app1CheeseRecipe: undefined } as unknown as typeof baseline;
    expect(prepareHomeFormWrite(baseline, submitted, baseline)).toEqual({
      values: submitted,
      catalogBackfillOnly: false,
    });
  });
});
