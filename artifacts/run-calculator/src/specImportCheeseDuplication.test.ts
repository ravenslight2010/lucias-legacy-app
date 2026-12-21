// @vitest-environment node
//
// Pipeline-level regression: one named cheese mix must NOT split into two.
//
// A synthetic pizza-spec workbook lists a single named blend — "Aldo's Cheese
// Mix" — at TWO different per-pizza weights. Each applicator cell embeds the
// full blend composition inline. If the deterministic
// spec-import safety net (extractEmbeddedApplicatorBlends → canonicalize →
// dedupe → collect → seed) keyed on the per-pizza weight instead of the name, it
// would emit TWO separate cheese pool recipes for one real mix — the exact
// name-splitting bug this test guards against.
//
// This runs the real prepare/commit orchestration against generated workbook
// bytes and a fixed ParsedSpecImport. It needs no private workbook or live AI.
//
// Assertions:
//   1. prepareSpecImport → exactly ONE cheese pool recipe ("Aldo's Cheese Mix")
//      and every profile's cheese applicator points at that one name.
//   2. commitSpecImport → exactly ONE cheese recipe seeded into the pool
//      (cheeseRecipesAdded === 1), never two.

import { describe, it, expect, vi, beforeEach } from "vitest";
import * as fs from "node:fs";
import {
  gridsToPromptText,
  type ParsedSpecImport,
  type ParsedProfile,
} from "@workspace/spec-import";
import type { CheeseRecipe } from "@workspace/cheese-recipes";
import type { Mix } from "@workspace/mixes";
import { syntheticWorkbookBuffer } from "./test/syntheticImportWorkbooks";

const CHEESE_MIX_NAME = "Aldo's Cheese Mix";
// Two synthetic per-pizza weights model one named cheese mix.
const BLEND_HEAVY = "2.07 Pizella, 1.19 Part Skim Mozzarella, 0.26 Grated Parmesan, 0.13 Oregano Flake";
const BLEND_LIGHT = "1.75 Pizella, 1.0 Part Skim Mozzarella, 0.1 Grated Parmesan, 0.05 Oregano Flake";

function syntheticAldoBuffer(): ArrayBuffer {
  return syntheticWorkbookBuffer("Synthetic Pizza Specs", [
    ["Synthetic Pizza Specs", CHEESE_MIX_NAME],
    ["Synthetic fixture values", BLEND_HEAVY],
    ["Synthetic alternate weight", BLEND_LIGHT],
  ]);
}

// ---------------------------------------------------------------------------
// Mocks — same collaborator shape as specImportJunkFileGuard.test.ts.
// ---------------------------------------------------------------------------

const EMPTY_KNOWN = {
  brands: [] as string[],
  flavorsByBrand: {} as Record<string, string[]>,
  appTypes: [] as string[],
  pepTypes: [] as string[],
  cheeseIngredients: [] as string[],
  doughIngredients: [] as string[],
  sauceIngredients: [] as string[],
  sauceNames: [] as string[],
  dieTypes: [] as string[],
  doughRecipes: [] as string[],
  sauceRecipes: [] as string[],
  cheeseRecipes: [] as string[],
};

// One profile per flavor, each with a single cheese applicator whose `type`
// embeds "Aldo's Cheese Mix <blend>" — the worst case the AI can emit (blend
// left inline). The synthetic fixture gives Cheese the heavy blend and keeps
// the other flavors on the light blend.
const FLAVOR_BLENDS: Array<[flavor: string, blend: string, oz: number]> = [
  ["Cheese", BLEND_HEAVY, 3.65],
  ["Meat Lover", BLEND_LIGHT, 2.9],
  ["S & P", BLEND_LIGHT, 2.9],
  ["Pepperoni", BLEND_LIGHT, 2.9],
  ["Sausage", BLEND_LIGHT, 2.9],
];

function fixtureParse(): ParsedSpecImport {
  const profiles: ParsedProfile[] = FLAVOR_BLENDS.map(([flavor, blend, oz]) => ({
    brand: "Aldo's",
    flavor,
    applicators: [{ type: `${CHEESE_MIX_NAME} ${blend}`, ozPerPizza: oz }],
    pepperonis: [],
  }));
  return { profiles, recipes: [] };
}

const { parseSpy } = vi.hoisted(() => ({
  parseSpy: vi.fn(),
}));

vi.mock("./storage", () => ({
  loadSpecImportKnown: () => ({ ...EMPTY_KNOWN }),
  profileExistsForImport: () => false,
  recipeExistsForImport: () => false,
  importProfileIsTombstoned: () => false,
  recipeNameIsTombstoned: () => false,
  applySpecImport: () => ({ touchedProfiles: [], crustProfiles: [] }),
}));
vi.mock("./specImportAliases", () => ({
  fetchSpecImportAliases: async () => [],
  saveSpecImportAliases: async () => {},
}));
vi.mock("./savedSpecSheets", () => ({
  saveSpecSheet: async () => {},
  buildSpecSheetLabel: () => "",
  deriveSourceKey: () => "",
  loadCurrentReconcileRecipes: () => [],
}));
vi.mock("./parseSpecSheet", () => ({
  requestParseSpecSheet: parseSpy,
  makeParseCallPacer: () => async () => {},
  ParseSpecRateLimitError: class extends Error {},
  PARSE_RATE_WINDOW_MS: 62_000,
}));
vi.mock("./matchImport", () => ({
  // No AI matcher in tests — the import must fall back to the canonical parse.
  requestMatchImport: async () => {
    throw new Error("no AI matcher in tests");
  },
}));
vi.mock("./aiCorrections", () => ({
  saveAiCorrections: async () => {},
}));

const { savedCheese } = vi.hoisted(() => ({
  savedCheese: { last: null as CheeseRecipe[] | null },
}));
vi.mock("./cheeseRecipes", () => ({
  fetchCheeseRecipes: async () => [] as CheeseRecipe[],
  saveCheeseRecipes: async (items: CheeseRecipe[]) => {
    savedCheese.last = items;
    return items;
  },
}));

const { savedMixes } = vi.hoisted(() => ({
  savedMixes: { last: null as Mix[] | null },
}));
vi.mock("./mixes", () => ({
  fetchMixes: async () => [] as Mix[],
  saveMixes: async (items: Mix[]) => {
    savedMixes.last = items;
    return items;
  },
}));

import { prepareSpecImportWithAi, commitSpecImport, readWorkbookGrids } from "./specImport";

beforeEach(() => {
  parseSpy.mockReset();
  parseSpy.mockImplementation(async () => fixtureParse());
  savedCheese.last = null;
  savedMixes.last = null;
});

// ---------------------------------------------------------------------------
// Grounding: the deterministic synthetic workbook carries both weights.
// ---------------------------------------------------------------------------

describe("synthetic cheese workbook fixture", () => {
  it("lists one named cheese mix at two per-pizza weights", async () => {
    const grids = await readWorkbookGrids(syntheticAldoBuffer());
    const text = gridsToPromptText(grids);
    expect(text).toContain(CHEESE_MIX_NAME);
    // Both per-pizza weights of that ONE mix are present in the source.
    expect(text).toContain("2.07 Pizella");
    expect(text).toContain("1.75 Pizella");
  });
});
// ---------------------------------------------------------------------------
// Grounding: the fixture reflects the REAL workbook (same mix, two weights).
// ---------------------------------------------------------------------------

describe.skipIf(!fs.existsSync(ALDO_XLSX))("Aldo workbook — fixture stays honest to the real file (requires private workbook) [skip condition: !fs.existsSync(ALDO_XLSX)] [skip reason: Private workbook fixtures are not included in this public archive.]", () => {

// ---------------------------------------------------------------------------
// The regression: prepare + commit must produce exactly ONE cheese recipe.
// ---------------------------------------------------------------------------

function cheeseRecipesOf(parsed: ParsedSpecImport) {
  return parsed.recipes.filter((r) => r.kind === "cheese");
}

describe("spec-import pipeline — one named cheese mix does not split into two", () => {
  it("prepareSpecImport collapses both weights to a single cheese pool recipe", async () => {
    const prepared = await prepareSpecImportWithAi(syntheticAldoBuffer(), "synthetic-pizza-specs.xlsx");

    // Exactly one cheese pool recipe despite two distinct per-pizza weights.
    const cheese = cheeseRecipesOf(prepared.parsed);
    expect(cheese).toHaveLength(1);
    expect(cheese[0]?.name).toBe(CHEESE_MIX_NAME);

    // Every profile's cheese applicator points at that one recipe name — the
    // embedded blend has been stripped out of the type and hoisted to the pool.
    const cheeseApplicatorTypes = prepared.parsed.profiles.flatMap((p) =>
      p.applicators
        .filter((a) => a.type.includes("Cheese Mix") || a.type === CHEESE_MIX_NAME)
        .map((a) => a.type),
    );
    expect(cheeseApplicatorTypes.length).toBeGreaterThan(0);
    for (const t of cheeseApplicatorTypes) {
      expect(t).toBe(CHEESE_MIX_NAME);
    }
  });

  it("commitSpecImport seeds exactly ONE cheese recipe into the pool", async () => {
    const prepared = await prepareSpecImportWithAi(syntheticAldoBuffer(), "synthetic-pizza-specs.xlsx");
    const { cheeseRecipesAdded } = await commitSpecImport(prepared);

    expect(cheeseRecipesAdded).toBe(1);
    expect(savedCheese.last).not.toBeNull();
    const savedCheeseNames = (savedCheese.last ?? []).map((c) => c.name);
    expect(savedCheeseNames).toEqual([CHEESE_MIX_NAME]);

    // The named cheese mix must never leak into the Mixes pool.
    expect(savedMixes.last ?? []).toHaveLength(0);
  });
});
describe.skipIf(!fs.existsSync(ALDO_XLSX))("spec-import pipeline — one named cheese mix does not split into two (requires private workbook) [skip condition: !fs.existsSync(ALDO_XLSX)] [skip reason: Private workbook fixtures are not included in this public archive.]", () => {
