import { describe, expect, it } from "vitest";
import {
  canonicalizeSpecImportNamedRecipeNames,
  mergeParsedSpecImports,
  parseDeterministicSpecWorkbook,
  type SheetGrid,
} from "./index";

describe("parseDeterministicSpecWorkbook", () => {
  it("parses the exported profile layout without a model", () => {
    const grids: SheetGrid[] = [{
      name: "Profiles",
      rows: [
        [
          "Brand",
          "Flavor",
          "Die Type",
          "Sauce oz/pizza",
          "Dough Recipe",
          "Sauce Recipe",
          "Applicator 1 Type",
          "Applicator 1 oz/pizza",
          "Applicator 1 Recipe",
          "Pepperoni 1 Type",
          "Pepperoni 1 Sticks",
          "Pepperoni 1 oz/pizza",
        ],
        ["Aldo Foods", "Classic", "12 inch", "0.5", "House Dough", "Marinara", "Cheese", "0.75", "House Cheese", "Natural", "4", "0.25"],
      ],
    }];

    const result = parseDeterministicSpecWorkbook(grids);

    expect(result.supported).toBe(true);
    expect(result.unresolved).toHaveLength(0);
    expect(result.parsed.profiles).toEqual([expect.objectContaining({
      brand: "Aldo Foods",
      flavor: "Classic",
      dieType: "12 inch",
      doughName: "House Dough",
      sauceName: "Marinara",
      applicators: [expect.objectContaining({ type: "Cheese", ozPerPizza: 0.75, slot: 1 })],
      pepperonis: [expect.objectContaining({ type: "Natural", sticks: 4, ozPerPizza: 0.25 })],
    })]);
    expect(result.parsed.profiles[0].sourceLocations).toMatchObject({
      brand: [{ sheet: "Profiles", cell: "A2" }],
      flavor: [{ sheet: "Profiles", cell: "B2" }],
      dieType: [{ sheet: "Profiles", cell: "C2" }],
      sauceOzPerPizza: [{ sheet: "Profiles", cell: "D2" }],
      doughName: [{ sheet: "Profiles", cell: "E2" }],
      sauceName: [{ sheet: "Profiles", cell: "F2" }],
    });
    expect(result.parsed.profiles[0].applicators[0].sourceLocations).toEqual({
      type: [{ sheet: "Profiles", cell: "G2" }],
      ozPerPizza: [{ sheet: "Profiles", cell: "H2" }],
      recipeName: [{ sheet: "Profiles", cell: "I2" }],
    });
    expect(result.parsed.profiles[0].pepperonis[0].sourceLocations).toEqual({
      type: [{ sheet: "Profiles", cell: "J2" }],
      sticks: [{ sheet: "Profiles", cell: "K2" }],
      ozPerPizza: [{ sheet: "Profiles", cell: "L2" }],
    });
  });

  it("attaches locations to deterministic profile doughball and tray values", () => {
    const result = parseDeterministicSpecWorkbook([{
      name: "Profiles",
      rows: [
        ["Brand", "Flavor", "Target Doughball Weight (oz)", "Doughballs Per Tray"],
        ["Aldo Foods", "Classic", "8.25", "24"],
      ],
    }]);

    expect(result.parsed.profiles[0]).toMatchObject({
      targetDoughballWeight: 8.25,
      doughballsPerTray: 24,
      sourceLocations: {
        targetDoughballWeight: [{ sheet: "Profiles", cell: "C2" }],
        doughballsPerTray: [{ sheet: "Profiles", cell: "D2" }],
      },
    });
  });

  it("parses recipe blocks and retains unsupported rows for review", () => {
    const grids: SheetGrid[] = [{
      name: "Dough Recipes",
      rows: [
        ["Recipe: House Dough"],
        ["Aldo Foods: Classic, Thin"],
        ["Target Doughball Weight (oz)", "8.25"],
        ["Doughballs Per Tray", "24"],
        ["Ingredient", "Lbs"],
        ["Flour", "10"],
        ["Water", "6.5"],
        [],
        ["Unsupported note", "manager should review"],
      ],
    }];

    const result = parseDeterministicSpecWorkbook(grids);

    expect(result.parsed.recipes).toEqual([expect.objectContaining({
      kind: "dough",
      name: "House Dough",
      doughballOz: 8.25,
      targets: [
        expect.objectContaining({ brand: "Aldo Foods", flavor: "Classic" }),
        expect.objectContaining({ brand: "Aldo Foods", flavor: "Thin" }),
      ],
      rows: [
        expect.objectContaining({ ingredient: "Flour", lbs: 10 }),
        expect.objectContaining({ ingredient: "Water", lbs: 6.5 }),
      ],
    })]);
    const recipe = result.parsed.recipes[0];
    expect(recipe.sourceLocations).toMatchObject({
      name: [{ sheet: "Dough Recipes", cell: "A1" }],
      targets: [{ sheet: "Dough Recipes", cell: "A2" }],
      doughballOz: [{ sheet: "Dough Recipes", cell: "B3" }],
      doughballsPerTray: [{ sheet: "Dough Recipes", cell: "B4" }],
      rowsUnit: [{ sheet: "Dough Recipes", cell: "B5" }],
    });
    expect(recipe.rows.map((row) => row.sourceLocations)).toEqual([
      [
        { sheet: "Dough Recipes", cell: "A6" },
        { sheet: "Dough Recipes", cell: "B6" },
      ],
      [
        { sheet: "Dough Recipes", cell: "A7" },
        { sheet: "Dough Recipes", cell: "B7" },
      ],
    ]);
    expect(canonicalizeSpecImportNamedRecipeNames(result.parsed).recipes[0].sourceLocations)
      .toEqual(recipe.sourceLocations);
    expect(result.unresolved).toEqual([expect.objectContaining({
      source: "Dough Recipes",
      reason: "Row is outside a supported Recipe: block.",
    })]);
  });

  it("uses actual worksheet row numbers when blank rows precede parsed values", () => {
    const result = parseDeterministicSpecWorkbook([{
      name: "Profiles",
      rows: [
        [],
        ["Brand", "Flavor", "Die Type"],
        [],
        ["Aldo Foods", "Classic", "12 inch"],
      ],
    }]);

    expect(result.parsed.profiles[0].sourceLocations).toMatchObject({
      brand: [{ sheet: "Profiles", cell: "A4" }],
      flavor: [{ sheet: "Profiles", cell: "B4" }],
      dieType: [{ sheet: "Profiles", cell: "C4" }],
    });
  });

  it("unions source locations for duplicate values when chunks merge", () => {
    const first = parseDeterministicSpecWorkbook([{
      name: "Chunk A",
      rows: [
        ["Brand", "Flavor", "Applicator 1 Type", "Applicator 1 oz/pizza"],
        ["Aldo Foods", "Classic", "Cheese", "0.75"],
      ],
    }]).parsed;
    const second = parseDeterministicSpecWorkbook([{
      name: "Chunk B",
      rows: [
        ["Brand", "Flavor", "Applicator 1 Type", "Applicator 1 oz/pizza"],
        ["Aldo Foods", "Classic", "Cheese", "0.75"],
      ],
    }]).parsed;

    const merged = mergeParsedSpecImports([first, second], { profileSlots: "union" });

    expect(merged.profiles[0].applicators).toHaveLength(1);
    expect(merged.profiles[0].applicators[0]).toMatchObject({
      type: "Cheese",
      ozPerPizza: 0.75,
      sourceLocations: {
        type: [
          { sheet: "Chunk A", cell: "C2" },
          { sheet: "Chunk B", cell: "C2" },
        ],
        ozPerPizza: [
          { sheet: "Chunk A", cell: "D2" },
          { sheet: "Chunk B", cell: "D2" },
        ],
      },
    });
    expect(merged.profiles[0].sourceLocations?.brand).toEqual([
      { sheet: "Chunk A", cell: "A2" },
      { sheet: "Chunk B", cell: "A2" },
    ]);
  });

  it("keeps the selected recipe rows' cells when duplicate recipes merge", () => {
    const parseRecipe = (sheet: string, ingredient: string, amount: string) =>
      parseDeterministicSpecWorkbook([{
        name: sheet,
        rows: [
          ["Recipe: House Dough"],
          ["Ingredient", "Lbs"],
          [ingredient, amount],
        ],
      }]).parsed;

    const merged = mergeParsedSpecImports([
      parseRecipe("Dough Recipes Earlier", "Flour", "10"),
      parseRecipe("Dough Recipes Later", "Water", "6"),
    ]);

    expect(merged.recipes[0].rows).toEqual([{
      ingredient: "Water",
      lbs: 6,
      sourceLocations: [
        { sheet: "Dough Recipes Later", cell: "A3" },
        { sheet: "Dough Recipes Later", cell: "B3" },
      ],
    }]);
    expect(merged.recipes[0].sourceLocations?.name).toEqual([
      { sheet: "Dough Recipes Earlier", cell: "A1" },
      { sheet: "Dough Recipes Later", cell: "A1" },
    ]);
  });

  it("fails closed for an unsupported workbook", () => {
    const result = parseDeterministicSpecWorkbook([{
      name: "Free form",
      rows: [["some handwritten note", "maybe 12"], ["another row"]],
    }]);

    expect(result.supported).toBe(false);
    expect(result.parsed.profiles).toHaveLength(0);
    expect(result.parsed.recipes).toHaveLength(0);
    expect(result.unresolved[0]).toEqual(expect.objectContaining({
      source: "Free form",
      reason: "Workbook layout is not one of the supported deterministic layouts.",
    }));
  });

  it("parses Lucia pizza spec sheets including 2-column blocks, allergens, stick rows, and embedded blends", () => {
    const result = parseDeterministicSpecWorkbook([{
      name: "OZ",
      rows: [
        ["", "03/19/2026 Revision 29", "", "", "SOY ALLERGEN"],
        ["", "SOY ALLERGEN", "", "Aldo\"s", "PEPPERONI"],
        ["Aldo's", "CHEESE", "", "Parbake crust (Aldo's recipe - 12\" Dies)", "6.50", "7.70"],
        ["Parbake crust (Aldo's recipe - 12\" Dies)", "6.50", "7.70", "Aldo's Sauce (made in house)", "4.00"],
        ["Aldo's Sauce (made in house)", "4.00", "", "Applicator - Aldo's Cheese Mix\n1.75 Pizella, 1.0 Part Skim Mozzarella", "2.75"],
        ["Applicator - Aldo's Cheese Mix\n2.07 Pizella, 1.19 Part Skim Mozzarella", "3.26", "", "Pepperoni Stick (Cured Sugardale - 01874)", "19 = 1.90"],
        ["TARGET WEIGHT", "13.76", "", "Applicator - Aldo's Cheese Mix\n1.75 Pizella, 1.0 Part Skim Mozzarella", "2.75"],
        ["WEIGHT SPEC RANGE", "13.51 - 14.01", "", "TARGET WEIGHT", "17.90"],
      ],
    }]);

    expect(result.supported).toBe(true);
    expect(result.unresolved).toEqual([]);
    expect(result.parsed.profiles).toHaveLength(2);
    const cheese = result.parsed.profiles.find((p) => p.flavor === "CHEESE")!;
    expect(cheese).toMatchObject({
      brand: "Aldo's",
      dieType: '12"',
      doughName: "Aldo's recipe",
      targetDoughballWeight: 7.7,
      sauceName: "Aldo's Sauce",
      sauceOzPerPizza: 4,
      allergen: "soy",
    });
    const pep = result.parsed.profiles.find((p) => p.flavor === "PEPPERONI")!;
    expect(pep.brand).toBe("Aldo's");
    expect(pep.pepperonis).toEqual([expect.objectContaining({ sticks: 19, ozPerPizza: 1.9 })]);
    expect(pep.applicators.map((a) => a.slot)).toEqual([1, 3]);
    expect(result.parsed.recipes.some((r) => r.kind === "cheese" && /Aldo's Cheese Mix/i.test(r.name))).toBe(true);
  });

  it("strips leading Applicator / Applcator prefixes from plain applicator topping rows", () => {
    const result = parseDeterministicSpecWorkbook([{
      name: "OZ",
      rows: [
        ["Aldo's", "SUPREME"],
        ["Parbake crust (Aldo's recipe - 12\" Dies)", "6.50", "7.70"],
        ["Aldo's Sauce (made in house)", "4.00"],
        ["Applicator - Whole Milk Mozzarella", "3.00"],
        ["Applcator - Red Onion Diced", "0.75"],
        ["Applicator  - Mozzarella Part Skim", "1.50"],
        ["Applicator Halal Skim Mozzarella Cheese", "2.00"],
        ["TARGET WEIGHT", "17.75"],
      ],
    }]);

    expect(result.supported).toBe(true);
    expect(result.parsed.profiles).toHaveLength(1);
    expect(result.parsed.profiles[0]!.applicators.map((a) => a.type)).toEqual([
      "Whole Milk Mozzarella",
      "Red Onion Diced",
      "Mozzarella Part Skim",
      "Halal Skim Mozzarella Cheese",
    ]);
  });

  it("parses Lucia dough and sauce procedure sheets (multi-bag, drum batch, parenthetical & inline units)", () => {
    const dough = parseDeterministicSpecWorkbook([{
      name: "Sheet1",
      rows: [
        ["MALTED BARLEY DOUGH MIXING PROCEDURE", "", "", "", "7/21/26 Rev. 29"],
        ["LBS.", "", "2 Bag", "4 Bag", "5 Bag"],
        ["ADM WHEAT FLOUR", "", "100", "200", "250"],
        ["WATER", "", "38.7", "77.4", "96.75"],
        ["TOTAL WEIGHT", "", "138.7", "277.4", "346.75"],
        ["", "OZ.", "LBS.", "YIELD", "PER TRAY"],
        ["12\" Barley", "13.8", "0.86", "320", "16"],
      ],
    }]);
    expect(dough.supported).toBe(true);
    expect(dough.parsed.recipes[0]).toMatchObject({
      kind: "dough",
      name: "Malted Barley Dough",
      doughballOz: 13.8,
      doughballsPerTray: 16,
      doughBatchYield: 320,
    });
    expect(dough.parsed.recipes[0].rows.map((r) => [r.ingredient, r.lbs])).toEqual([
      ["ADM WHEAT FLOUR", 200],
      ["WATER", 77.4],
    ]);

    const buffalo = parseDeterministicSpecWorkbook([{
      name: "Sheet1",
      rows: [
        ["BOBO'S BUFFALO PIZZA SAUCE"],
        ["", "LBS"],
        ["Legacy Buffalo Ranch Sauce", "400 (1 barrel)"],
        ["Frank's Red Hot Sauce", "16 (2 gallons)"],
        ["TOTAL WEIGHT", "416.00"],
      ],
    }]);
    expect(buffalo.supported).toBe(true);
    expect(buffalo.parsed.recipes[0]).toMatchObject({ kind: "sauce", name: "Bobo's Buffalo Pizza Sauce" });
    expect(buffalo.parsed.recipes[0].rows.map((r) => r.lbs)).toEqual([400, 16]);

    const redHot = parseDeterministicSpecWorkbook([{
      name: "Sheet1",
      rows: [
        ["FOUR HANDS RED HOT PIZZA SAUCE"],
        ["Red Hot Sauce (Old Vienna)", "5 - 1 gallons"],
        ["Garlic Sauce (Oasis)", "1 - 40# bucket"],
        ["PureFlo or UltraSperse", "2 lbs"],
        ["TOTAL WEIGHT", "~ 82 lbs"],
      ],
    }]);
    expect(redHot.supported).toBe(true);
    expect(redHot.parsed.recipes[0].rows.map((r) => r.lbs)).toEqual([40, 40, 2]);
  });
});