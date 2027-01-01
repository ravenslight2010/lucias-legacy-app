import { describe, expect, it } from "vitest";
import { parseLuciaSpecSheet } from "./luciaWorkbookParser";

const parse = (crust: string) =>
  parseLuciaSpecSheet({
    name: "OZ",
    rows: [["Brand", "Flavor"], [crust, ""], ["Target Weight", "20"]],
  })[0]!;

describe("Lucia spec sheet die types", () => {
  it.each([
    ['Parbake crust (CRB Recipe - 12" Dies)', '12"', "CRB Recipe"],
    ['Parbake Crust (11" CRB recipe - 11" Dies)', '11"', '11" CRB recipe'],
    ['Parbake Crust (9" Masa recipe - 9" Dies)', '9"', '9" Masa recipe'],
    ['Parbake Crust (7" CRB recipe - 7" Dies)', '7"', '7" CRB recipe'],
    ["Parbake crust (Thick Malted Barley recipe - Argus Dies)", "Argus Dies", "Thick Malted Barley recipe"],
    ["Parbake Crust (Lucia's French Fry recipe - Argus Dies)", "Argus Dies", "Lucia's French Fry recipe"],
  ])("reads %s", (crust, die, dough) => {
    expect(parse(crust)).toMatchObject({ dieType: die, doughName: dough });
  });

  it("leaves the die blank when the sheet names none", () => {
    expect(parse("Parbake Crust (Brand Recipe)").dieType).toBeUndefined();
  });

  it.each([
    'Parbake Crust (Bonici 12")',
    'Parbake Crust (BONiCi 9")',
    'Pinsa 12" Crust - Pedone (WBF-1200-R)',
    'Pedone Crust 7"x12" Oval',
  ])("gives a pre-made crust no die: %s", (crust) => {
    expect(parse(crust).dieType).toBeUndefined();
  });
});
