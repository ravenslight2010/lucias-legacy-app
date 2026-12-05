// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const homeSource = readFileSync(resolve(process.cwd(), "src/pages/home.tsx"), "utf8");
const settingsSource = readFileSync(resolve(process.cwd(), "src/components/ManageSettingsDialog.tsx"), "utf8");
// Import handlers live in Home's deferred actions module (loaded on first use).
const homeActionsSource = readFileSync(
  resolve(process.cwd(), "src/pages/homeDeferredActions.tsx"),
  "utf8",
);
const mixesTabSource = readFileSync(
  resolve(process.cwd(), "src/components/MixesTabContent.tsx"),
  "utf8",
);

describe("mix destination labels", () => {
  it("keeps the operational menu and recipe-management sub-tab distinct", () => {
    expect(homeSource).toMatch(
      /<DropdownMenuItem onSelect=\{\(\) => queueHeaderNavigation\("mixes"\)\}>\s*<Blend className="w-4 h-4 mr-2" \/> Mix Plan\s*<\/DropdownMenuItem>/,
    );
    expect(homeSource).toContain("useMenuCloseNavigation<string>(setActiveTab)");
    expect(homeSource).toContain("if (navigateAfterMenuClose()) return;");
    expect(settingsSource).toMatch(/mixes: "Mix Recipes"/);
  });

  it("directs incomplete mix definitions to Mix Recipes", () => {
    expect(mixesTabSource).toContain("open Mix Recipes to enter them");
    expect(homeActionsSource).toContain("added to Mix Recipes — set batch size and per-pizza amounts there.");
  });
});