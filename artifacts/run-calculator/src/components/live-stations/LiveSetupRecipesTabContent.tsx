import { memo } from "react";
import { useHomeTabCtx } from "../../contexts/HomeTabCtx";
import { DEFAULT_PEP_TYPES } from "../../types";
import {
  loadDoughRecipePresets,
  loadFrontlineRecipePresets,
} from "../../storage";
import { SetupRecipesRoleGate } from "../../components/SetupRecipesRoleGate";
import { useLiveRun } from "../../contexts/LiveRunContext";
import { useMe } from "../../useRole";
import {
  ChevronDown,
  AlertTriangle,
} from "lucide-react";
import { matchDoughballVariant } from "@workspace/named-recipes";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PerRunMixSlotBadge, NumField, DoughRecipeCard, FrontlineRecipeCard, CheesePickCard, MixRecipeCard, TypeDropdown } from "../../pages/liveTabsSupport";
export const LiveSetupRecipesTabContent = memo(function LiveSetupRecipesTabContent() {
  const hx = useHomeTabCtx();
  const canEditRules = useMe().hasCapability("edit-production-rules");
  const {
    addDoughIngredient, addDoughRecipeName, addFrontlineIngredient, addFrontlineRecipeName,
    addIngredientType, addPepType, appendCheese1, appendCheese2,
    appendCheese3, appendCheese4, appendDough, appendFrontline,
    applyLearnedBatchLbs, canManageInventory, cheese1Fields, cheese2Fields, commitBatchWeightField,
    cheese3Fields, cheese4Fields, cheeseNameBrandTags, cheeseNamesForRun, dayState,
    currentRun, doughFields, doughPoolDrift, doughRecipeNameOptions,
    doughVariantPick, form, frontlineFields, frontlineRecipeNameOptions,
    ingredientTypeOptions, isSupervisor, mixNameBrandTags, pep1ShowB,
    pep2ShowB, pepTypes, promoteFormRecipeToShared, promotingRecipeKind,
    removeCheese1, removeCheese2, removeCheese3, removeCheese4,
    removeDough, removeDoughIngredient, removeDoughRecipeName, removeFrontline,
    removeFrontlineIngredient, removeFrontlineRecipeName, removeIngredientType, removePepType,
    replaceCheese1, replaceCheese2, replaceCheese3, replaceCheese4,
    replaceDough, replaceFrontline, saucePoolDrift, sauceWeightsOpen,
    serverCheeseByName, serverCheeseRowsByName, serverDoughRowsByName, serverDoughTrayByName,
    serverDoughVariantsByName, serverDoughWeightByName, serverMixNames, serverMixRowsByName,
    serverSauceRowsByName, setDoughVariantPick, setPep1ShowB, setPep2ShowB,
    setSauceWeightsOpen, unifiedIngredientUniverse, v,
  } = hx;

  const { calc } = useLiveRun();
  return (
    <>
                <SetupRecipesRoleGate isSupervisor={!!isSupervisor || canEditRules}>
                <div className="space-y-5">
                  <DoughRecipeCard
                    recipePickerLabel="Dough recipe"
                    recipePickerTestId="setup-recipe-picker-dough"
                    batchesNeeded={calc.batchesNeeded}
                    fields={doughFields}
                    recipe={v.doughRecipe ?? []}
                    register={form.register}
                    targetWeight={Number(v.targetDoughballWeight ?? 0)}
                    doughBatchYield={Number(v.doughBatchYield)}
                    ingredientOptions={unifiedIngredientUniverse}
                    onAddIngredient={addDoughIngredient}
                    onRemoveIngredient={removeDoughIngredient}
                    onSetIngredient={(idx: any, val: any) => form.setValue(`doughRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                    onAppend={() => appendDough({ ingredient: "", lbs: 0 })}
                    onRemove={removeDough}
                    onTargetWeightChange={val => form.setValue("targetDoughballWeight", val, { shouldDirty: true })}
                    recipeName={v.doughRecipeName ?? ""}
                    recipeNameOptions={doughRecipeNameOptions}
                    onAddRecipeName={addDoughRecipeName}
                    onRemoveRecipeName={removeDoughRecipeName}
                    onRecipeNameChange={val => {
                      form.setValue("doughRecipeName", val, { shouldDirty: true });
                      // Any recipe change invalidates a pending variant prompt —
                      // it is re-armed below only if the NEW pick is ambiguous.
                      setDoughVariantPick(null);
                      if (val.trim()) {
                        const key = val.trim().toLowerCase();
                        const poolRows = serverDoughRowsByName.get(key) ?? loadDoughRecipePresets()[val.trim()]?.rows;
                        if (poolRows) {
                          // Clone — RHF mutates rows in place, and sharing references
                          // with the pool map would corrupt the drift comparison.
                          const rows = poolRows.map((row: any) => ({ ...row }));
                          form.setValue("doughRecipe", rows, { shouldDirty: true }); replaceDough(rows);
                        }
                        // Weight/per-tray are per-flavor (one dough family, many
                        // flavor specs) — the pool value only fills a blank field,
                        // never overwrites the flavor's own value. The family
                        // recipe's VARIANT list wins over the recipe-level value:
                        // auto-match by die size (or the only variant), else fall
                        // back and offer a manual variant pick below.
                        const variants = serverDoughVariantsByName.get(key) ?? [];
                        const matched = matchDoughballVariant(variants, { dieType: String(form.getValues("dieType") ?? "") });
                        const ballOz = matched?.weightOz ?? serverDoughWeightByName.get(key) ?? loadDoughRecipePresets()[val.trim()]?.doughballWeightOz ?? 0;
                        const weightBlank = !(Number(form.getValues("targetDoughballWeight") ?? 0) > 0);
                        if (ballOz > 0 && weightBlank) form.setValue("targetDoughballWeight", ballOz, { shouldDirty: true });
                        const perTray = matched?.perTray ?? serverDoughTrayByName.get(key) ?? 0;
                        if (perTray > 0 && !(Number(form.getValues("doughballsPerTray") ?? 0) > 0)) form.setValue("doughballsPerTray", perTray, { shouldDirty: true });
                        // Manual backup: several variants, none auto-matched and
                        // the weight was blank — let the operator pick which
                        // variant this run uses.
                        if (!matched && variants.length > 1 && weightBlank) {
                          setDoughVariantPick({ recipeName: val.trim(), variants });
                        }
                      }
                    }}
                  />
                  {doughPoolDrift && (
                    <div className="flex flex-wrap items-center gap-2 -mt-3 px-1 text-xs text-amber-500" data-testid="dough-pool-drift">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span><span className="font-semibold">"{doughPoolDrift.name}"</span> — edited for this run only.</span>
                      {canManageInventory && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 px-2 text-[11px]"
                          disabled={promotingRecipeKind !== null}
                          onClick={() => promoteFormRecipeToShared("dough")}
                          data-testid="button-promote-dough-recipe"
                        >
                          {promotingRecipeKind === "dough" ? "Updating…" : "Update shared recipe"}
                        </Button>
                      )}
                    </div>
                  )}
                  {doughVariantPick && (
                    <div className="flex flex-col gap-1.5 -mt-3 px-1" data-testid="dough-variant-pick">
                      <div className="flex items-center gap-2 text-xs text-amber-500">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span><span className="font-semibold">"{doughVariantPick.recipeName}"</span> — pick this run's doughball variant:</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {doughVariantPick.variants.length > 5 ? (
                          <select
                            className="h-8 w-full sm:max-w-xs px-2 rounded bg-muted/40 border border-amber-500/40 text-xs outline-none focus:border-primary/60"
                            defaultValue=""
                            data-testid="select-dough-variant"
                            onChange={e => {
                              const variant = doughVariantPick.variants.find((x: any) => x.label === e.target.value);
                              if (!variant) return;
                              // Blank-fill only — same invariant as the auto path.
                              if ((variant.weightOz ?? 0) > 0 && !(Number(form.getValues("targetDoughballWeight") ?? 0) > 0)) form.setValue("targetDoughballWeight", variant.weightOz!, { shouldDirty: true });
                              if ((variant.perTray ?? 0) > 0 && !(Number(form.getValues("doughballsPerTray") ?? 0) > 0)) form.setValue("doughballsPerTray", variant.perTray!, { shouldDirty: true });
                              setDoughVariantPick(null);
                            }}
                          >
                            <option value="" disabled>Pick a variant…</option>
                            {doughVariantPick.variants.map((variant: any) => (
                              <option key={variant.label} value={variant.label}>
                                {variant.label}
                                {(variant.weightOz ?? 0) > 0 ? ` — ${variant.weightOz} oz` : ""}
                                {(variant.perTray ?? 0) > 0 ? ` / ${variant.perTray} per tray` : ""}
                              </option>
                            ))}
                          </select>
                        ) : (
                          doughVariantPick.variants.map((variant: any) => (
                            <Button
                              key={variant.label}
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px]"
                              data-testid={`button-dough-variant-${variant.label}`}
                              onClick={() => {
                                // Blank-fill only — same invariant as the auto path.
                                if ((variant.weightOz ?? 0) > 0 && !(Number(form.getValues("targetDoughballWeight") ?? 0) > 0)) form.setValue("targetDoughballWeight", variant.weightOz!, { shouldDirty: true });
                                if ((variant.perTray ?? 0) > 0 && !(Number(form.getValues("doughballsPerTray") ?? 0) > 0)) form.setValue("doughballsPerTray", variant.perTray!, { shouldDirty: true });
                                setDoughVariantPick(null);
                              }}
                            >
                              {variant.label}
                              {(variant.weightOz ?? 0) > 0 ? ` — ${variant.weightOz} oz` : ""}
                              {(variant.perTray ?? 0) > 0 ? ` / ${variant.perTray} per tray` : ""}
                            </Button>
                          ))
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px] text-muted-foreground"
                          onClick={() => setDoughVariantPick(null)}
                          data-testid="button-dough-variant-dismiss"
                        >
                          Not now
                        </Button>
                      </div>
                    </div>
                  )}
                  <Card className="bg-card/60 border-border/50 shadow-md">
                    <button
                      type="button"
                      onClick={() => setSauceWeightsOpen((o: any) => !o)}
                      className="w-full text-left"
                      aria-expanded={sauceWeightsOpen}
                    >
                      <CardHeader className="pb-2 pt-4 px-5">
                        <CardTitle className="text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                          Sauce & Applicator Weights
                          <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${sauceWeightsOpen ? "rotate-180" : ""}`} />
                        </CardTitle>
                      </CardHeader>
                    </button>
                    {sauceWeightsOpen && <CardContent className="px-5 pb-5 space-y-4">
                      <TypeDropdown
                        label="Sauce"
                        ariaLabel="Sauce recipe"
                        testId="setup-recipe-picker-sauce"
                        value={v.frontlineRecipeName}
                        onChange={val => { form.setValue("frontlineRecipeName", val, { shouldDirty: true }); if (!val) { form.setValue("sauceOzPerPizza", 0, { shouldDirty: true }); form.setValue("sauceBarrelLbs", 0, { shouldDirty: true }); } else { const poolRows = serverSauceRowsByName.get(val.trim().toLowerCase()) ?? loadFrontlineRecipePresets()[val.trim()]; const rows = poolRows?.map((row: any) => ({ ...row })); if (rows) { form.setValue("frontlineRecipe", rows, { shouldDirty: true }); replaceFrontline(rows); } if (!(rows ?? []).some((r: any) => Number(r.lbs) > 0)) { applyLearnedBatchLbs(val, "sauceBarrelLbs"); } } }}
                        options={frontlineRecipeNameOptions}
                        onAddOption={addFrontlineRecipeName}
                        onRemoveOption={removeFrontlineRecipeName}
                        allowClear
                      />
                      {v.frontlineRecipeName.trim() && (() => {
                        const hasRecipe = (v.frontlineRecipe ?? []).some((r: any) => Number(r.lbs) > 0);
                        return (
                          <div className={hasRecipe ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                            <NumField
                              control={form.control}
                              name="sauceOzPerPizza"
                              label="Oz Per Pizza"
                            />
                            {!hasRecipe && (
                              <NumField
                                control={form.control}
                                name="sauceBarrelLbs"
                                label="Barrel Weight (lbs)"
                                onCommit={(lbs) => commitBatchWeightField(v.frontlineRecipeName, lbs)}
                              />
                            )}
                          </div>
                        );
                      })()}
                      <FrontlineRecipeCard
                        embedded
                        recipePickerLabel="Sauce recipe ingredients"
                        recipePickerTestId="setup-recipe-picker-sauce-ingredients"
                        fields={frontlineFields}
                        recipe={v.frontlineRecipe ?? []}
                        register={form.register}
                        ingredientOptions={unifiedIngredientUniverse}
                        onAddIngredient={addFrontlineIngredient}
                        onRemoveIngredient={removeFrontlineIngredient}
                        onSetIngredient={(idx: any, val: any) => form.setValue(`frontlineRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                        onAppend={() => appendFrontline({ ingredient: "", lbs: 0 })}
                        onRemove={removeFrontline}
                        recipeName={v.frontlineRecipeName ?? ""}
                        recipeNameOptions={frontlineRecipeNameOptions}
                        onAddRecipeName={addFrontlineRecipeName}
                        onRemoveRecipeName={removeFrontlineRecipeName}
                        onRecipeNameChange={val => {
                          form.setValue("frontlineRecipeName", val, { shouldDirty: true });
                          if (val.trim()) {
                            const poolRows = serverSauceRowsByName.get(val.trim().toLowerCase()) ?? loadFrontlineRecipePresets()[val.trim()];
                            const rows = poolRows?.map((row: any) => ({ ...row }));
                            if (rows) { form.setValue("frontlineRecipe", rows, { shouldDirty: true }); replaceFrontline(rows); }
                          }
                        }}
                      />
                      {saucePoolDrift && (
                        <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-amber-500" data-testid="sauce-pool-drift">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span><span className="font-semibold">"{saucePoolDrift.name}"</span> — edited for this run only.</span>
                          {canManageInventory && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[11px]"
                              disabled={promotingRecipeKind !== null}
                              onClick={() => promoteFormRecipeToShared("sauce")}
                              data-testid="button-promote-sauce-recipe"
                            >
                              {promotingRecipeKind === "sauce" ? "Updating…" : "Update shared recipe"}
                            </Button>
                          )}
                        </div>
                      )}

                      <div className="border-t border-border/60" aria-hidden="true" />
                      <TypeDropdown
                        label="Applicator 1"
                        testId="live-setup-picker-app-1-type"
                        value={v.app1Type}
                        onChange={val => { form.setValue("app1Type", val, { shouldDirty: true }); if (!val) { form.setValue("app1OzPerPizza", 0, { shouldDirty: true }); form.setValue("app1BatchLbs", 0, { shouldDirty: true }); } else if (!val.trim().toLowerCase().includes("mix")) { applyLearnedBatchLbs(val, "app1BatchLbs"); } }}
                        options={ingredientTypeOptions}
                        onAddOption={addIngredientType}
                        onRemoveOption={removeIngredientType}
                        allowClear
                      />
                      {v.app1Type.trim() && (() => {
                        const isMix = v.app1Type.trim().toLowerCase().includes("mix");
                        const hasRecipe = !isMix && (v.app1CheeseRecipe ?? []).some((r: any) => Number(r.lbs) > 0);
                        return (
                          <div className={isMix || hasRecipe ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                            <NumField control={form.control} name="app1OzPerPizza" label="Oz Per Pizza" />
                            {!isMix && !hasRecipe && (
                              <NumField control={form.control} name="app1BatchLbs" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.app1Type, lbs)} />
                            )}
                          </div>
                        );
                      })()}
                      <PerRunMixSlotBadge
                        appType={v.app1Type}
                        rows={v.app1CheeseRecipe ?? []}
                        ozPerPizza={Number(v.app1OzPerPizza) || 0}
                        onResolveByRowSum={(newOz) => form.setValue("app1OzPerPizza", newOz, { shouldDirty: true })}
                        onResolveByTotal={(scaledRows) => { form.setValue("app1CheeseRecipe", scaledRows as any, { shouldDirty: true }); replaceCheese1(scaledRows as any); }}
                      />
                      {v.app1Type.trim().toLowerCase() === "cheese" && (
                        <CheesePickCard
                          embedded
                          label={v.app1Type || "Applicator 1"}
                          recipePickerLabel="Applicator 1 cheese recipe"
                          recipePickerTestId="setup-recipe-picker-app-1-cheese"
                          batches={calc.app1Batches}
                          ozPerPizza={v.app1OzPerPizza}
                          recipe={v.app1CheeseRecipe ?? []}
                          substitutions={dayState.substitutions ?? []}
                          recipeName={v.app1CheeseRecipeName ?? ""}
                          recipeNameOptions={cheeseNamesForRun(currentRun?.brand ?? "", currentRun?.flavor ?? "")}
                          optionLabels={cheeseNameBrandTags}
                          recipeMissing={(v.app1CheeseRecipeName ?? "").trim() !== "" && !serverCheeseByName.has((v.app1CheeseRecipeName ?? "").trim().toLowerCase())}
                          shredderSetting={serverCheeseByName.get((v.app1CheeseRecipeName ?? "").trim().toLowerCase())?.shredderSetting ?? ""}
                          cellulose={serverCheeseByName.get((v.app1CheeseRecipeName ?? "").trim().toLowerCase())?.cellulose ?? ""}
                          poolComponents={serverCheeseByName.get((v.app1CheeseRecipeName ?? "").trim().toLowerCase())?.components}
                          onRecipeNameChange={val => {
                            form.setValue("app1CheeseRecipeName", val, { shouldDirty: true });
                            const rows = val.trim() ? serverCheeseRowsByName.get(val.trim().toLowerCase()) : undefined;
                            const copy = (rows ?? []).map((r: any) => ({ ...r }));
                            form.setValue("app1CheeseRecipe", copy, { shouldDirty: true });
                            replaceCheese1(copy);
                          }}
                        />
                      )}
                      {v.app1Type.trim().toLowerCase().includes("mix") && (
                        <MixRecipeCard
                          embedded
                          label={v.app1Type || "Applicator 1"}
                          recipePickerLabel="Applicator 1 mix recipe"
                          recipePickerTestId="setup-recipe-picker-app-1-mix"
                          totalRunLbs={calc.app1Lbs}
                          fields={cheese1Fields}
                          recipe={v.app1CheeseRecipe ?? []}
                          fieldPrefix="app1CheeseRecipe"
                          register={form.register}
                          ingredientOptions={unifiedIngredientUniverse}
                          onSetIngredient={(idx: any, val: any) => form.setValue(`app1CheeseRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                          onAppend={() => appendCheese1({ ingredient: "", lbs: 0 })}
                          onRemove={removeCheese1}
                          recipeName={v.app1CheeseRecipeName ?? ""}
                          recipeNameOptions={serverMixNames}
                          recipeNameLabels={mixNameBrandTags}
                          onRecipeNameChange={val => {
                            form.setValue("app1CheeseRecipeName", val, { shouldDirty: true });
                            const serverMix = serverMixRowsByName.get(val.trim().toLowerCase());
                            if (serverMix) { const rows = serverMix.map((r: any) => ({ ...r })); form.setValue("app1CheeseRecipe", rows, { shouldDirty: true }); replaceCheese1(rows); }
                          }}
                        />
                      )}

                      <div className="border-t border-border/60" aria-hidden="true" />
                      <TypeDropdown
                        label="Applicator 2"
                        value={v.app2Type}
                        onChange={val => { form.setValue("app2Type", val, { shouldDirty: true }); if (!val) { form.setValue("app2OzPerPizza", 0, { shouldDirty: true }); form.setValue("app2BatchLbs", 0, { shouldDirty: true }); } else if (!val.trim().toLowerCase().includes("mix")) { applyLearnedBatchLbs(val, "app2BatchLbs"); } }}
                        options={ingredientTypeOptions}
                        onAddOption={addIngredientType}
                        onRemoveOption={removeIngredientType}
                        allowClear
                      />
                      {v.app2Type.trim() && (() => {
                        const isMix = v.app2Type.trim().toLowerCase().includes("mix");
                        const hasRecipe = !isMix && (v.app2CheeseRecipe ?? []).some((r: any) => Number(r.lbs) > 0);
                        return (
                          <div className={isMix || hasRecipe ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                            <NumField control={form.control} name="app2OzPerPizza" label="Oz Per Pizza" />
                            {!isMix && !hasRecipe && (
                              <NumField control={form.control} name="app2BatchLbs" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.app2Type, lbs)} />
                            )}
                          </div>
                        );
                      })()}
                      <PerRunMixSlotBadge
                        appType={v.app2Type}
                        rows={v.app2CheeseRecipe ?? []}
                        ozPerPizza={Number(v.app2OzPerPizza) || 0}
                        onResolveByRowSum={(newOz) => form.setValue("app2OzPerPizza", newOz, { shouldDirty: true })}
                        onResolveByTotal={(scaledRows) => { form.setValue("app2CheeseRecipe", scaledRows as any, { shouldDirty: true }); replaceCheese2(scaledRows as any); }}
                      />
                      {v.app2Type.trim().toLowerCase() === "cheese" && (
                        <CheesePickCard
                          embedded
                          label={v.app2Type || "Applicator 2"}
                          recipePickerLabel="Applicator 2 cheese recipe"
                          recipePickerTestId="setup-recipe-picker-app-2-cheese"
                          batches={calc.app2Batches}
                          ozPerPizza={v.app2OzPerPizza}
                          recipe={v.app2CheeseRecipe ?? []}
                          substitutions={dayState.substitutions ?? []}
                          recipeName={v.app2CheeseRecipeName ?? ""}
                          recipeNameOptions={cheeseNamesForRun(currentRun?.brand ?? "", currentRun?.flavor ?? "")}
                          optionLabels={cheeseNameBrandTags}
                          recipeMissing={(v.app2CheeseRecipeName ?? "").trim() !== "" && !serverCheeseByName.has((v.app2CheeseRecipeName ?? "").trim().toLowerCase())}
                          shredderSetting={serverCheeseByName.get((v.app2CheeseRecipeName ?? "").trim().toLowerCase())?.shredderSetting ?? ""}
                          cellulose={serverCheeseByName.get((v.app2CheeseRecipeName ?? "").trim().toLowerCase())?.cellulose ?? ""}
                          poolComponents={serverCheeseByName.get((v.app2CheeseRecipeName ?? "").trim().toLowerCase())?.components}
                          onRecipeNameChange={val => {
                            form.setValue("app2CheeseRecipeName", val, { shouldDirty: true });
                            const rows = val.trim() ? serverCheeseRowsByName.get(val.trim().toLowerCase()) : undefined;
                            const copy = (rows ?? []).map((r: any) => ({ ...r }));
                            form.setValue("app2CheeseRecipe", copy, { shouldDirty: true });
                            replaceCheese2(copy);
                          }}
                        />
                      )}
                      {v.app2Type.trim().toLowerCase().includes("mix") && (
                        <MixRecipeCard
                          embedded
                          label={v.app2Type || "Applicator 2"}
                          recipePickerLabel="Applicator 2 mix recipe"
                          recipePickerTestId="setup-recipe-picker-app-2-mix"
                          totalRunLbs={calc.app2Lbs}
                          fields={cheese2Fields}
                          recipe={v.app2CheeseRecipe ?? []}
                          fieldPrefix="app2CheeseRecipe"
                          register={form.register}
                          ingredientOptions={unifiedIngredientUniverse}
                          onSetIngredient={(idx: any, val: any) => form.setValue(`app2CheeseRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                          onAppend={() => appendCheese2({ ingredient: "", lbs: 0 })}
                          onRemove={removeCheese2}
                          recipeName={v.app2CheeseRecipeName ?? ""}
                          recipeNameOptions={serverMixNames}
                          recipeNameLabels={mixNameBrandTags}
                          onRecipeNameChange={val => {
                            form.setValue("app2CheeseRecipeName", val, { shouldDirty: true });
                            const serverMix = serverMixRowsByName.get(val.trim().toLowerCase());
                            if (serverMix) { const rows = serverMix.map((r: any) => ({ ...r })); form.setValue("app2CheeseRecipe", rows, { shouldDirty: true }); replaceCheese2(rows); }
                          }}
                        />
                      )}

                      <div className="border-t border-border/60" aria-hidden="true" />
                      <TypeDropdown
                        label={v.pep1Combined === true ? "Pep Applicator 1 & 2" : "Pep Applicator 1"}
                        value={v.pep1Type}
                        onChange={val => { form.setValue("pep1Type", val, { shouldDirty: true }); if (!val || DEFAULT_PEP_TYPES.includes(val)) { form.setValue("pep1BatchLbs", 0, { shouldDirty: true }); } else { applyLearnedBatchLbs(val, "pep1BatchLbs"); } if (!val) { form.setValue("pep1Sticks", 0, { shouldDirty: true }); form.setValue("pep1OzPerPizza", 0, { shouldDirty: true }); } }}
                        options={pepTypes}
                        onAddOption={addPepType}
                        onRemoveOption={removePepType}
                        allowClear
                      />
                      <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={v.pep1Combined === true}
                          onChange={e => form.setValue("pep1Combined", e.target.checked, { shouldDirty: true })}
                          className="accent-primary"
                        />
                        <span>Run this pep through both applicators 1 &amp; 2 (doubles stick buffer)</span>
                      </label>
                      {(v.pep1Type ?? "").trim() && (
                        <>
                          <NumField
                            control={form.control}
                            name="pep1Sticks"
                            label="Number of Sticks"
                          />
                          {DEFAULT_PEP_TYPES.includes(v.pep1Type ?? "") ? (
                            <NumField
                              control={form.control}
                              name="pep1OzPerPizza"
                              label="Oz Per Pizza"
                            />
                          ) : (
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <NumField
                                control={form.control}
                                name="pep1OzPerPizza"
                                label="Oz Per Pizza"
                              />
                              <NumField
                                control={form.control}
                                name="pep1BatchLbs"
                                label="Batch Weight (lbs)"
                                onCommit={(lbs) => commitBatchWeightField(v.pep1Type, lbs)}
                              />
                            </div>
                          )}
                        </>
                      )}

                      {/* Optional additional pep type on applicator 1 */}
                      {(pep1ShowB || (v.pep1TypeB ?? "").trim()) ? (
                        <div className="rounded-md border border-border/50 p-3 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-muted-foreground">Additional Pep Type (Applicator 1)</span>
                            <button
                              type="button"
                              className="text-muted-foreground hover:text-foreground text-lg leading-none px-1"
                              onClick={() => { setPep1ShowB(false); form.setValue("pep1TypeB", "", { shouldDirty: true }); form.setValue("pep1SticksB", 0, { shouldDirty: true }); form.setValue("pep1OzPerPizzaB", 0, { shouldDirty: true }); form.setValue("pep1BatchLbsB", 0, { shouldDirty: true }); }}
                              aria-label="Remove additional pep type"
                            >×</button>
                          </div>
                          <TypeDropdown
                            label="Pep Type"
                            value={v.pep1TypeB ?? ""}
                            onChange={val => { form.setValue("pep1TypeB", val, { shouldDirty: true }); if (!val || DEFAULT_PEP_TYPES.includes(val)) { form.setValue("pep1BatchLbsB", 0, { shouldDirty: true }); } else { applyLearnedBatchLbs(val, "pep1BatchLbsB"); } if (!val) { form.setValue("pep1SticksB", 0, { shouldDirty: true }); form.setValue("pep1OzPerPizzaB", 0, { shouldDirty: true }); } }}
                            options={pepTypes}
                            onAddOption={addPepType}
                            onRemoveOption={removePepType}
                            allowClear
                          />
                          {(v.pep1TypeB ?? "").trim() && (
                            <>
                              <NumField control={form.control} name="pep1SticksB" label="Number of Sticks" />
                              {DEFAULT_PEP_TYPES.includes(v.pep1TypeB ?? "") ? (
                                <NumField control={form.control} name="pep1OzPerPizzaB" label="Oz Per Pizza" />
                              ) : (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <NumField control={form.control} name="pep1OzPerPizzaB" label="Oz Per Pizza" />
                                  <NumField control={form.control} name="pep1BatchLbsB" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.pep1TypeB ?? "", lbs)} />
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="text-sm text-primary hover:underline self-start"
                          onClick={() => setPep1ShowB(true)}
                        >+ Add pep type</button>
                      )}

                      {v.pep1Combined !== true && (
                        <>
                          <div className="border-t border-border/60" aria-hidden="true" />
                          <TypeDropdown
                            label="Pep Applicator 2"
                            value={v.pep2Type}
                            onChange={val => { form.setValue("pep2Type", val, { shouldDirty: true }); if (!val || DEFAULT_PEP_TYPES.includes(val)) { form.setValue("pep2BatchLbs", 0, { shouldDirty: true }); } else { applyLearnedBatchLbs(val, "pep2BatchLbs"); } if (!val) { form.setValue("pep2Sticks", 0, { shouldDirty: true }); form.setValue("pep2OzPerPizza", 0, { shouldDirty: true }); } }}
                            options={pepTypes}
                            onAddOption={addPepType}
                            onRemoveOption={removePepType}
                            allowClear
                          />
                          {(v.pep2Type ?? "").trim() && (
                            <>
                              <NumField
                                control={form.control}
                                name="pep2Sticks"
                                label="Number of Sticks"
                              />
                              {DEFAULT_PEP_TYPES.includes(v.pep2Type ?? "") ? (
                                <NumField
                                  control={form.control}
                                  name="pep2OzPerPizza"
                                  label="Oz Per Pizza"
                                />
                              ) : (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <NumField
                                    control={form.control}
                                    name="pep2OzPerPizza"
                                    label="Oz Per Pizza"
                                  />
                                  <NumField
                                    control={form.control}
                                    name="pep2BatchLbs"
                                    label="Batch Weight (lbs)"
                                    onCommit={(lbs) => commitBatchWeightField(v.pep2Type, lbs)}
                                  />
                                </div>
                              )}
                            </>
                          )}

                          {/* Optional additional pep type on applicator 2 */}
                          {(pep2ShowB || (v.pep2TypeB ?? "").trim()) ? (
                            <div className="rounded-md border border-border/50 p-3 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-muted-foreground">Additional Pep Type (Applicator 2)</span>
                                <button
                                  type="button"
                                  className="text-muted-foreground hover:text-foreground text-lg leading-none px-1"
                                  onClick={() => { setPep2ShowB(false); form.setValue("pep2TypeB", "", { shouldDirty: true }); form.setValue("pep2SticksB", 0, { shouldDirty: true }); form.setValue("pep2OzPerPizzaB", 0, { shouldDirty: true }); form.setValue("pep2BatchLbsB", 0, { shouldDirty: true }); }}
                                  aria-label="Remove additional pep type"
                                >×</button>
                              </div>
                              <TypeDropdown
                                label="Pep Type"
                                value={v.pep2TypeB ?? ""}
                                onChange={val => { form.setValue("pep2TypeB", val, { shouldDirty: true }); if (!val || DEFAULT_PEP_TYPES.includes(val)) { form.setValue("pep2BatchLbsB", 0, { shouldDirty: true }); } else { applyLearnedBatchLbs(val, "pep2BatchLbsB"); } if (!val) { form.setValue("pep2SticksB", 0, { shouldDirty: true }); form.setValue("pep2OzPerPizzaB", 0, { shouldDirty: true }); } }}
                                options={pepTypes}
                                onAddOption={addPepType}
                                onRemoveOption={removePepType}
                                allowClear
                              />
                              {(v.pep2TypeB ?? "").trim() && (
                                <>
                                  <NumField control={form.control} name="pep2SticksB" label="Number of Sticks" />
                                  {DEFAULT_PEP_TYPES.includes(v.pep2TypeB ?? "") ? (
                                    <NumField control={form.control} name="pep2OzPerPizzaB" label="Oz Per Pizza" />
                                  ) : (
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                      <NumField control={form.control} name="pep2OzPerPizzaB" label="Oz Per Pizza" />
                                      <NumField control={form.control} name="pep2BatchLbsB" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.pep2TypeB ?? "", lbs)} />
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="text-sm text-primary hover:underline self-start"
                              onClick={() => setPep2ShowB(true)}
                            >+ Add pep type</button>
                          )}
                        </>
                      )}

                      <div className="border-t border-border/60" aria-hidden="true" />
                      <TypeDropdown
                        label="Applicator 3"
                        value={v.app3Type}
                        onChange={val => { form.setValue("app3Type", val, { shouldDirty: true }); if (!val) { form.setValue("app3OzPerPizza", 0, { shouldDirty: true }); form.setValue("app3BatchLbs", 0, { shouldDirty: true }); } else if (!val.trim().toLowerCase().includes("mix")) { applyLearnedBatchLbs(val, "app3BatchLbs"); } }}
                        options={ingredientTypeOptions}
                        onAddOption={addIngredientType}
                        onRemoveOption={removeIngredientType}
                        allowClear
                      />
                      {v.app3Type.trim() && (() => {
                        const isMix = v.app3Type.trim().toLowerCase().includes("mix");
                        const hasRecipe = !isMix && (v.app3CheeseRecipe ?? []).some((r: any) => Number(r.lbs) > 0);
                        return (
                          <div className={isMix || hasRecipe ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                            <NumField control={form.control} name="app3OzPerPizza" label="Oz Per Pizza" />
                            {!isMix && !hasRecipe && (
                              <NumField control={form.control} name="app3BatchLbs" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.app3Type, lbs)} />
                            )}
                          </div>
                        );
                      })()}
                      <PerRunMixSlotBadge
                        appType={v.app3Type}
                        rows={v.app3CheeseRecipe ?? []}
                        ozPerPizza={Number(v.app3OzPerPizza) || 0}
                        onResolveByRowSum={(newOz) => form.setValue("app3OzPerPizza", newOz, { shouldDirty: true })}
                        onResolveByTotal={(scaledRows) => { form.setValue("app3CheeseRecipe", scaledRows as any, { shouldDirty: true }); replaceCheese3(scaledRows as any); }}
                      />
                      {v.app3Type.trim().toLowerCase() === "cheese" && (
                        <CheesePickCard
                          embedded
                          label={v.app3Type || "Applicator 3"}
                          recipePickerLabel="Applicator 3 cheese recipe"
                          recipePickerTestId="setup-recipe-picker-app-3-cheese"
                          batches={calc.app3Batches}
                          ozPerPizza={v.app3OzPerPizza}
                          recipe={v.app3CheeseRecipe ?? []}
                          substitutions={dayState.substitutions ?? []}
                          recipeName={v.app3CheeseRecipeName ?? ""}
                          recipeNameOptions={cheeseNamesForRun(currentRun?.brand ?? "", currentRun?.flavor ?? "")}
                          optionLabels={cheeseNameBrandTags}
                          recipeMissing={(v.app3CheeseRecipeName ?? "").trim() !== "" && !serverCheeseByName.has((v.app3CheeseRecipeName ?? "").trim().toLowerCase())}
                          shredderSetting={serverCheeseByName.get((v.app3CheeseRecipeName ?? "").trim().toLowerCase())?.shredderSetting ?? ""}
                          cellulose={serverCheeseByName.get((v.app3CheeseRecipeName ?? "").trim().toLowerCase())?.cellulose ?? ""}
                          poolComponents={serverCheeseByName.get((v.app3CheeseRecipeName ?? "").trim().toLowerCase())?.components}
                          onRecipeNameChange={val => {
                            form.setValue("app3CheeseRecipeName", val, { shouldDirty: true });
                            const rows = val.trim() ? serverCheeseRowsByName.get(val.trim().toLowerCase()) : undefined;
                            const copy = (rows ?? []).map((r: any) => ({ ...r }));
                            form.setValue("app3CheeseRecipe", copy, { shouldDirty: true });
                            replaceCheese3(copy);
                          }}
                        />
                      )}
                      {v.app3Type.trim().toLowerCase().includes("mix") && (
                        <MixRecipeCard
                          embedded
                          label={v.app3Type || "Applicator 3"}
                          recipePickerLabel="Applicator 3 mix recipe"
                          recipePickerTestId="setup-recipe-picker-app-3-mix"
                          totalRunLbs={calc.app3Lbs}
                          fields={cheese3Fields}
                          recipe={v.app3CheeseRecipe ?? []}
                          fieldPrefix="app3CheeseRecipe"
                          register={form.register}
                          ingredientOptions={unifiedIngredientUniverse}
                          onSetIngredient={(idx: any, val: any) => form.setValue(`app3CheeseRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                          onAppend={() => appendCheese3({ ingredient: "", lbs: 0 })}
                          onRemove={removeCheese3}
                          recipeName={v.app3CheeseRecipeName ?? ""}
                          recipeNameOptions={serverMixNames}
                          recipeNameLabels={mixNameBrandTags}
                          onRecipeNameChange={val => {
                            form.setValue("app3CheeseRecipeName", val, { shouldDirty: true });
                            const serverMix = serverMixRowsByName.get(val.trim().toLowerCase());
                            if (serverMix) { const rows = serverMix.map((r: any) => ({ ...r })); form.setValue("app3CheeseRecipe", rows, { shouldDirty: true }); replaceCheese3(rows); }
                          }}
                        />
                      )}

                      <div className="border-t border-border/60" aria-hidden="true" />
                      <TypeDropdown
                        label="Applicator 4"
                        value={v.app4Type}
                        onChange={val => { form.setValue("app4Type", val, { shouldDirty: true }); if (!val) { form.setValue("app4OzPerPizza", 0, { shouldDirty: true }); form.setValue("app4BatchLbs", 0, { shouldDirty: true }); } else if (!val.trim().toLowerCase().includes("mix")) { applyLearnedBatchLbs(val, "app4BatchLbs"); } }}
                        options={ingredientTypeOptions}
                        onAddOption={addIngredientType}
                        onRemoveOption={removeIngredientType}
                        allowClear
                      />
                      {v.app4Type.trim() && (() => {
                        const isMix = v.app4Type.trim().toLowerCase().includes("mix");
                        const hasRecipe = !isMix && (v.app4CheeseRecipe ?? []).some((r: any) => Number(r.lbs) > 0);
                        return (
                          <div className={isMix || hasRecipe ? "grid grid-cols-1 gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2"}>
                            <NumField control={form.control} name="app4OzPerPizza" label="Oz Per Pizza" />
                            {!isMix && !hasRecipe && (
                              <NumField control={form.control} name="app4BatchLbs" label="Batch Weight (lbs)" onCommit={(lbs) => commitBatchWeightField(v.app4Type, lbs)} />
                            )}
                          </div>
                        );
                      })()}
                      <PerRunMixSlotBadge
                        appType={v.app4Type}
                        rows={v.app4CheeseRecipe ?? []}
                        ozPerPizza={Number(v.app4OzPerPizza) || 0}
                        onResolveByRowSum={(newOz) => form.setValue("app4OzPerPizza", newOz, { shouldDirty: true })}
                        onResolveByTotal={(scaledRows) => { form.setValue("app4CheeseRecipe", scaledRows as any, { shouldDirty: true }); replaceCheese4(scaledRows as any); }}
                      />
                      {v.app4Type.trim().toLowerCase() === "cheese" && (
                        <CheesePickCard
                          embedded
                          label={v.app4Type || "Applicator 4"}
                          recipePickerLabel="Applicator 4 cheese recipe"
                          recipePickerTestId="setup-recipe-picker-app-4-cheese"
                          batches={calc.app4Batches}
                          ozPerPizza={v.app4OzPerPizza}
                          recipe={v.app4CheeseRecipe ?? []}
                          substitutions={dayState.substitutions ?? []}
                          recipeName={v.app4CheeseRecipeName ?? ""}
                          recipeNameOptions={cheeseNamesForRun(currentRun?.brand ?? "", currentRun?.flavor ?? "")}
                          optionLabels={cheeseNameBrandTags}
                          recipeMissing={(v.app4CheeseRecipeName ?? "").trim() !== "" && !serverCheeseByName.has((v.app4CheeseRecipeName ?? "").trim().toLowerCase())}
                          shredderSetting={serverCheeseByName.get((v.app4CheeseRecipeName ?? "").trim().toLowerCase())?.shredderSetting ?? ""}
                          cellulose={serverCheeseByName.get((v.app4CheeseRecipeName ?? "").trim().toLowerCase())?.cellulose ?? ""}
                          poolComponents={serverCheeseByName.get((v.app4CheeseRecipeName ?? "").trim().toLowerCase())?.components}
                          onRecipeNameChange={val => {
                            form.setValue("app4CheeseRecipeName", val, { shouldDirty: true });
                            const rows = val.trim() ? serverCheeseRowsByName.get(val.trim().toLowerCase()) : undefined;
                            const copy = (rows ?? []).map((r: any) => ({ ...r }));
                            form.setValue("app4CheeseRecipe", copy, { shouldDirty: true });
                            replaceCheese4(copy);
                          }}
                        />
                      )}
                      {v.app4Type.trim().toLowerCase().includes("mix") && (
                        <MixRecipeCard
                          embedded
                          label={v.app4Type || "Applicator 4"}
                          recipePickerLabel="Applicator 4 mix recipe"
                          recipePickerTestId="setup-recipe-picker-app-4-mix"
                          totalRunLbs={calc.app4Lbs}
                          fields={cheese4Fields}
                          recipe={v.app4CheeseRecipe ?? []}
                          fieldPrefix="app4CheeseRecipe"
                          register={form.register}
                          ingredientOptions={unifiedIngredientUniverse}
                          onSetIngredient={(idx: any, val: any) => form.setValue(`app4CheeseRecipe.${idx}.ingredient`, val, { shouldDirty: true })}
                          onAppend={() => appendCheese4({ ingredient: "", lbs: 0 })}
                          onRemove={removeCheese4}
                          recipeName={v.app4CheeseRecipeName ?? ""}
                          recipeNameOptions={serverMixNames}
                          recipeNameLabels={mixNameBrandTags}
                          onRecipeNameChange={val => {
                            form.setValue("app4CheeseRecipeName", val, { shouldDirty: true });
                            const serverMix = serverMixRowsByName.get(val.trim().toLowerCase());
                            if (serverMix) { const rows = serverMix.map((r: any) => ({ ...r })); form.setValue("app4CheeseRecipe", rows, { shouldDirty: true }); replaceCheese4(rows); }
                          }}
                        />
                      )}
                    </CardContent>}
                  </Card>
                </div>
                </SetupRecipesRoleGate>
    </>
  );
});
