// Restored from the V1 reference tests. The assistant UI was retired, but this
// shared recipe payload builder remains in the archived application.
import { describe, it, expect } from "vitest";
import {
  buildRecipeAssistContext,
  RECIPE_FIELD_IDS,
  type RecipeAssistContext,
  type RecipeAssistSourceSettings,
} from "@workspace/recipe-apply";

const EMPTY_CONTEXT: RecipeAssistContext = {};

describe("buildRecipeAssistContext (retained V1 shared builder)", () => {
  it("emits recipes under the six stable field ids in dough->sauce->cheese order", () => {
    const settings: RecipeAssistSourceSettings = {
      doughRecipeName: "Classic Dough",
      doughRecipe: [{ ingredient: "Flour", lbs: 50 }],
      frontlineRecipeName: "House Sauce",
      frontlineRecipe: [{ ingredient: "Tomato", lbs: 10 }],
      app1CheeseRecipeName: "Mozz",
      app1CheeseRecipe: [{ ingredient: "Mozzarella", lbs: 5 }],
      app2CheeseRecipeName: "Blend",
      app2CheeseRecipe: [{ ingredient: "Provolone", lbs: 3 }],
      app3CheeseRecipeName: "Top",
      app3CheeseRecipe: [{ ingredient: "Parmesan", lbs: 1 }],
      app4CheeseRecipeName: "Finish",
      app4CheeseRecipe: [{ ingredient: "Romano", lbs: 1 }],
    };
    const out = buildRecipeAssistContext(settings, [], EMPTY_CONTEXT);
    expect(out.recipes.map(r => r.id)).toEqual([...RECIPE_FIELD_IDS]);
    expect(out.recipes.map(r => r.kind)).toEqual([
      "dough", "sauce", "cheese", "cheese", "cheese", "cheese",
    ]);
  });

  it("drops empty / all-blank recipes and trims + coerces rows", () => {
    const settings: RecipeAssistSourceSettings = {
      doughRecipeName: "  Dough  ",
      doughRecipe: [
        { ingredient: " Flour ", lbs: 50 },
        { ingredient: "Water", lbs: "30" as unknown as number },
        { ingredient: "   ", lbs: 9 },
        { ingredient: "Yeast", lbs: Number.NaN },
      ],
      frontlineRecipe: [{ ingredient: "   ", lbs: 5 }],
      app1CheeseRecipe: [],
    };
    expect(buildRecipeAssistContext(settings, [], EMPTY_CONTEXT).recipes).toEqual([{
      id: "doughRecipe", kind: "dough", name: "Dough",
      rows: [
        { ingredient: "Flour", lbs: 50 },
        { ingredient: "Water", lbs: 30 },
        { ingredient: "Yeast", lbs: 0 },
      ],
    }]);
  });

  it("trims and case-insensitively de-duplicates ingredient names (last wins)", () => {
    const out = buildRecipeAssistContext({}, [
      "  Mozzarella ", "mozzarella", "Tomato", "  ", "TOMATO",
    ], EMPTY_CONTEXT);
    expect(out.ingredientNames).toEqual(["mozzarella", "TOMATO"]);
  });

  it("omits ingredientNames entirely when none remain", () => {
    expect(buildRecipeAssistContext({}, ["   ", ""], EMPTY_CONTEXT).ingredientNames).toBeUndefined();
  });

  it("keeps only non-blank strings and strictly-positive numbers in context", () => {
    expect(buildRecipeAssistContext({}, [], {
      brand: "  Acme  ", flavor: "   ", casesNeeded: 12,
      pizzasPerCase: 0, doughballWeightOz: -3,
    }).context).toEqual({ brand: "Acme", casesNeeded: 12 });
  });

  it("omits context entirely when nothing meaningful is present", () => {
    expect(buildRecipeAssistContext({}, [], {
      flavor: "   ", casesNeeded: 0, pizzasPerCase: Number.NaN,
    }).context).toBeUndefined();
  });
});
