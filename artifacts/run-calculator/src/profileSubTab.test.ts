import { describe, it, expect, beforeEach, vi } from "vitest";

const { markProfileEdited, markProfileDeleted } = vi.hoisted(() => ({
  markProfileEdited: vi.fn(),
  markProfileDeleted: vi.fn(),
}));

vi.mock("./profileServerSync", () => ({
  canonicalProfileKey: (brand: string, flavor: string) =>
    `${brand.trim().toLowerCase()}__${flavor.trim().toLowerCase()}`,
  markProfileEdited,
  markProfileDeleted,
}));

import {
  loadProfileSubTab,
  moveProfileEntry,
  moveProfilesForBrandRename,
  saveProfileSubTab,
  saveProfile,
  setProfileWritesAllowed,
} from "./storage";
import { DEFAULT_VALUES } from "./types";
import { resetProfileCacheForTests, setProfileCacheIdentity, writeCachedProfileBlobs, readCachedProfileBlobs } from "./profileCache";

describe("profile line-type preference", () => {
  beforeEach(() => {
    localStorage.clear();
    resetProfileCacheForTests();
    markProfileEdited.mockClear();
    markProfileDeleted.mockClear();
    setProfileWritesAllowed(true);
  });

  it("saves the product default in its shared profile without losing recipe fields", () => {
    localStorage.setItem(
      "run-calc-profile-acme__pepperoni",
      JSON.stringify({ doughRecipeName: "Standard" }),
    );

    saveProfileSubTab("Acme", "Pepperoni", "crusts");

    expect(
      JSON.parse(localStorage.getItem("run-calc-profile-acme__pepperoni")!),
    ).toMatchObject({
      doughRecipeName: "Standard",
      _subTab: "crusts",
    });
    expect(localStorage.getItem("acme__pepperoni:subtab")).toBe("crusts");
    expect(markProfileEdited).toHaveBeenCalledExactlyOnceWith("acme__pepperoni", {
      brand: "Acme",
      flavor: "Pepperoni",
    });
    saveProfileSubTab("Acme", "Pepperoni", "crusts");
    expect(markProfileEdited).toHaveBeenCalledTimes(1);
  });

  it("adopts the server profile default instead of stale device navigation", () => {
    localStorage.setItem(
      "run-calc-profile-acme__pepperoni",
      JSON.stringify({ _subTab: "crusts" }),
    );

    localStorage.setItem("acme__pepperoni:subtab", "dough");
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBe("crusts");
    expect(markProfileEdited).not.toHaveBeenCalled();
  });

  it("does not recreate a missing profile from a mode toggle", () => {
    saveProfileSubTab("Acme", "Pepperoni", "crusts");
    expect(markProfileEdited).not.toHaveBeenCalled();
    expect(localStorage.getItem("acme__pepperoni:subtab")).toBeNull();
  });

  it("includes the selected default when explicitly creating or editing a profile", () => {
    const values = {
      ...DEFAULT_VALUES,
      doughRecipeName: "Standard",
      doughRecipe: [{ ingredient: "Flour", lbs: 100 }],
      app1Type: "Mozzarella",
      app1OzPerPizza: 2,
      app1BatchLbs: 40,
    };
    expect(saveProfile("Acme", "Pepperoni", values, { subTab: "crusts" })).toBe(true);
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBe("crusts");
    expect(saveProfile("Acme", "Pepperoni", values, { subTab: "dough" })).toBe(true);
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBe("dough");
  });

  it("does not write shared defaults without manage-profiles capability", () => {
    localStorage.setItem("run-calc-profile-acme__pepperoni", JSON.stringify({ _subTab: "dough" }));
    setProfileWritesAllowed(false);
    saveProfileSubTab("Acme", "Pepperoni", "crusts");
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBe("dough");
    expect(markProfileEdited).not.toHaveBeenCalled();
  });

  it("uses the authenticated profile cache and never leaks defaults across identities", () => {
    localStorage.setItem("acme__pepperoni:subtab", "crusts");
    setProfileCacheIdentity({ userId: "manager-a", scope: "live" });
    writeCachedProfileBlobs("acme__pepperoni", { dough: JSON.stringify({ doughRecipeName: "Standard", _subTab: "dough" }) });
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBe("dough");
    saveProfileSubTab("Acme", "Pepperoni", "crusts");
    expect(JSON.parse(readCachedProfileBlobs("acme__pepperoni").dough!)).toEqual({
      doughRecipeName: "Standard", _subTab: "crusts",
    });
    expect(markProfileEdited).toHaveBeenCalledExactlyOnceWith("acme__pepperoni", {
      brand: "Acme",
      flavor: "Pepperoni",
    });
    setProfileCacheIdentity({ userId: "manager-b", scope: "sandbox" });
    expect(loadProfileSubTab("Acme", "Pepperoni")).toBeNull();
  });

  it("moves both cached profile blobs and the line-type preference with a flavor rename", () => {
    setProfileCacheIdentity({ userId: "manager-a", scope: "live" });
    const dough = JSON.stringify({
      doughRecipeName: "Standard",
      frontlineRecipeName: "Tomato",
      _subTab: "crusts",
    });
    const crust = JSON.stringify({ crustsPerCycle: 7 });
    const sibling = JSON.stringify({ doughRecipeName: "Sibling setup" });
    writeCachedProfileBlobs("acme__pepperoni", { dough, crust });
    writeCachedProfileBlobs("acme__sibling", { dough: sibling, crust: "{}" });

    expect(moveProfileEntry("Acme", "Pepperoni", "Pepperoni Plus")).toBe(true);

    expect(readCachedProfileBlobs("acme__pepperoni")).toEqual({
      dough: null,
      crust: null,
    });
    expect(readCachedProfileBlobs("acme__pepperoni plus")).toEqual({
      dough,
      crust,
    });
    expect(loadProfileSubTab("Acme", "Pepperoni Plus")).toBe("crusts");
    expect(readCachedProfileBlobs("acme__sibling")).toEqual({
      dough: sibling,
      crust: "{}",
    });
    expect(markProfileEdited).toHaveBeenCalledWith("acme__pepperoni plus", {
      brand: "Acme",
      flavor: "Pepperoni Plus",
    });
    expect(markProfileDeleted).toHaveBeenCalledWith("acme__pepperoni");
    expect(markProfileEdited.mock.invocationCallOrder[0]).toBeLessThan(
      markProfileDeleted.mock.invocationCallOrder[0],
    );
  });

  it("moves every saved flavor setup on a brand rename without touching other brands", () => {
    setProfileCacheIdentity({ userId: "manager-a", scope: "live" });
    const classic = JSON.stringify({ frontlineRecipeName: "Tomato", _subTab: "dough" });
    const garden = JSON.stringify({ frontlineRecipeName: "Pesto" });
    const unrelated = JSON.stringify({ frontlineRecipeName: "Other sauce" });
    writeCachedProfileBlobs("acme__classic", { dough: classic, crust: "{}" });
    writeCachedProfileBlobs("acme__garden", { dough: garden, crust: "{}" });
    writeCachedProfileBlobs("other__classic", { dough: unrelated, crust: "{}" });

    expect(
      moveProfilesForBrandRename("Acme", "New Acme", ["Classic", "Garden"]),
    ).toBe(2);

    expect(readCachedProfileBlobs("acme__classic")).toEqual({
      dough: null,
      crust: null,
    });
    expect(readCachedProfileBlobs("acme__garden")).toEqual({
      dough: null,
      crust: null,
    });
    expect(readCachedProfileBlobs("new acme__classic")).toEqual({
      dough: classic,
      crust: "{}",
    });
    expect(readCachedProfileBlobs("new acme__garden")).toEqual({
      dough: garden,
      crust: "{}",
    });
    expect(readCachedProfileBlobs("other__classic")).toEqual({
      dough: unrelated,
      crust: "{}",
    });
    expect(markProfileEdited).toHaveBeenCalledWith("new acme__classic", {
      brand: "New Acme",
      flavor: "Classic",
    });
    expect(markProfileDeleted).toHaveBeenCalledWith("acme__classic");
    expect(markProfileEdited).toHaveBeenCalledWith("new acme__garden", {
      brand: "New Acme",
      flavor: "Garden",
    });
    expect(markProfileDeleted).toHaveBeenCalledWith("acme__garden");
  });
});