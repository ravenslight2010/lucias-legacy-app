// The Home context intentionally remains a broad, application-owned runtime bag.
// The JSX moved here is kept behavior-identical to its original implementation.
// @ts-nocheck
import type { ReactElement } from "react";
import { useEffect, useMemo } from "react";
import { LINE_STOP_TIME_KEY } from "../types";
import { loadCompletedHistoryForActiveScope } from "../completedHistorySync";
import {
  collectChangeoverSamples, suggestChangeoverMinutes, MIN_CHANGEOVER_SAMPLES,
} from "../scheduleBoard/changeoverSamples";
import { MAX_CHANGEOVER_MIN } from "../scheduleBoard/changeover";
import { useFactorySettingsState } from "../hooks/useFactorySettingsState";
import { useContainedDialogFocus } from "../hooks/useContainedDialogFocus";
import { useHomeCtx } from "../contexts/HomeCtx";
import type { SharedMasterDataCategory, SharedMasterDataCommand } from "../sharedMasterDataUndo";
import type { RecipeRow } from "../types";
import type { ExportSelection } from "../specExport";
import { SharedMasterDataHistory } from "./SharedMasterDataHistory";
import {
  loadDoughRecipePresets, saveDoughRecipePresets,
  loadFrontlineRecipePresets, saveFrontlineRecipePresets,
  loadCheeseRecipePresets, saveCheeseRecipePresets,
} from "../storage";

type MergeCategory = "ingredients" | "mixes" | "dough" | "sauce" | "cheese" | "brandflavor";

export default function ManageSettingsDialog(): ReactElement {
  const {
    mixes,
    ListPanel,
    toast,
    runGuardedMasterDataCommand,
    manageBrandFilter,
    v,
    brands,
    addBrand,
    removeBrand,
    renameBrand,
    brandFlavors,
    addFlavor,
    removeFlavor,
    renameFlavor,
    ingredientTypes,
    addIngredientType,
    removeIngredientType,
    renameIngredientType,
    pepTypes,
    DEFAULT_PEP_TYPES,
    addPepType,
    removePepType,
    renamePepType,
    dieTypes,
    DEFAULT_DIE_TYPES,
    addDieType,
    removeDieType,
    renameDieType,
    doughRecipeNames,
    addDoughRecipeName,
    removeDoughRecipeName,
    renameDoughRecipeName,
    doughIngredients,
    addDoughIngredient,
    removeDoughIngredient,
    renameDoughIngredient,
    frontlineRecipeNames,
    addFrontlineRecipeName,
    removeFrontlineRecipeName,
    renameFrontlineRecipeName,
    frontlineIngredients,
    addFrontlineIngredient,
    removeFrontlineIngredient,
    renameFrontlineIngredient,
    canManageProfiles,
    canEditRules,
    canManageInventory,
    canManageStaff,
    canApproveResets,
    serverRole,
    canManageQc,
    canAccessGoldRetention,
    manageCategory,
    canManageAllergens,
    Settings,
    isSupervisor,
    setManageCategory,
    setManageInput,
    setPinChangeMsg,
    setMgSelectedPreset,
    schedulePush,
    dayStateRef,
    mixIngredients,
    mgSelectedPreset,
    setMgPresetRows,
    mgPresetRows,
    newPin,
    newPinConfirm,
    setNewPin,
    setNewPinConfirm,
    updateSupervisorPin,
    cycleCountQc,
    HOME_DIALOG_OVERLAY_CLASS,
    setShowManageDialog,
    manageDialogRef,
    manageDialogReturnFocusRef,
    role,
    HOME_DIALOG_CARD_CLASS,
    X,
    undoBusy,
    directoryReady,
    form,
    DeferredNamedRecipesManager,
    unifiedIngredientUniverse,
    applyAcknowledgedNamedRecipeSave,
    setManageBrandFilter,
    setMgStandaloneInput,
    mgStandaloneInput,
    setMergeCategory,
    setMergeBfMode,
    setMergeBfBrand,
    setMergeSources,
    setMergeTarget,
    setMergeConfirming,
    setMergeError,
    mergeFromImport,
    mergeBusy,
    mergeBatchBusy,
    switchMergeCategory,
    mergeCategory,
    mergeBfMode,
    resetMergeForm,
    setMergeSuggestions,
    setMergeSuggestRan,
    setMergeSuggestError,
    setMergeSuggestNote,
    mergeBfBrand,
    isRecipeNameCategory,
    history,
    mergeSuggestScope,
    ignoredMergePanelOpen,
    setIgnoredMergePanelOpen,
    ignoredMergeState,
    ignoredMergeScopeKey,
    scopedIgnoredMerges,
    ignoredMergeError,
    ignoredMergeBusy,
    ignoredMergeFilterQuery,
    setIgnoredMergeFilter,
    visibleIgnoredMerges,
    restoringIgnoredMergeKey,
    restoreIgnoredMerge,
    recentlyIgnoredMerge,
    undoRecentlyIgnoredMerge,
    mergeSuggestBusy,
    handleSuggestMerges,
    mergeSuggestError,
    mergeSuggestRan,
    mergeSuggestions,
    mergeSuggestNote,
    mergeSuggestKey,
    mergeSuggestSelected,
    setMergeSuggestSelected,
    applySelectedSuggestions,
    toggleMergeSuggestSelected,
    loadMergeSuggestion,
    applyMergeSuggestion,
    ignoreMergeSuggestion,
    mergeUniverse,
    mergeFormRef,
    staleCleanupSuggestions,
    mergePoolLabel,
    ConfirmDeleteButton,
    handleRemoveStaleReference,
    mergeUniverseRanked,
    mergeSources,
    mergeTarget,
    toggleMergeSource,
    mergeStaleCi,
    mergeTargetOptions,
    mergeError,
    mergeMap,
    mergePreviewCount,
    mergeConfirming,
    handleConfirmMerge,
    pinChangeMsg,
    serverPin,
    IngredientWeightsPanel,
    learnedBatchWeights,
    queueBatchWeightChanges,
    IngredientAllergenMappingManager,
    openSetupEditor,
    ImportTemplateDownloads,
    enabledImporterTypes,
    DeferredSurface,
    loadMixedImportReviewQueue,
    loadSpecReconcilePanel,
    specReconcileSignal,
    importReopenRequest,
    mixedImportQueue,
    pendingDuplicateReviewCount,
    PENDING_DUPLICATE_REVIEW_SCAN,
    openPendingDuplicateReview,
    loadImportHistoryPanel,
    sheetListSignal,
    startImporterFromOperations,
    retryImporterFromHistory,
    setImportReopenRequest,
    setActiveTab,
    canImportSpec,
    canUseAiTools,
    CameraFilePicker,
    specImportLoading,
    setSpecPhotoFiles,
    specPhotoReplaceIndex,
    setSpecPhotoReplaceIndex,
    specPhotoFiles,
    specPhotoPreviews,
    Upload,
    handleSpecPhotoImport,
    noteBreadcrumb,
    specImportInputRef,
    canImportProfileGuide,
    shippingImportInputRef,
    sauceGuideImportInputRef,
    doughGuideImportInputRef,
    importInputRef,
    canExportSpec,
    exportSelection,
    setExportSelection,
    exporting,
    setExporting,
    loadWorkbookWorkflow,
    todayStr,
    recordPerformance,
    FileSpreadsheet,
    canManageFactorySettings,
    SHIFT_START_TIME_KEY,
    shiftStartTime,
    setShiftStartTime,
    PRODUCTION_START_TIME_KEY,
    productionStartTime,
    setProductionStartTime,
    putFactoryKey,
    DeferredProductionRulesManager,
    cheeseIngredients,
    canImportPremixOrCheese,
    premixImportInputRef,
    DeferredMixesManager,
    applyAcknowledgedMixSave,
    loadMixReconcilePanel,
    isManager,
    cheeseImportInputRef,
    DeferredCheeseRecipesManager,
    propagateCheeseRecipeUpdates,
    CheeseReconcilePanel,
    DeferredDieLineDefaultsManager,
    DeferredCycleCountManager,
    DEFAULT_CYCLE_COUNT_SECTIONS,
    DeferredStaffManagementSurface,
    loadDataHealthWorkspace,
    loadSyncConflictStatsCard,
    loadAuditLogCard,
    loadImportGoldLabCard,
    loadImportGoldRetentionCard,
    loadImportGoldApprovalsCard,
    me,
    ManageRunsPanel,
    confirmationDialog,
    sharedHistoryRevision,
    refreshGuardedMasterData,
    setUndoBusy,
    uiConfirm,
    legacyHistoryProblem,
    changeHistory,
    Button,
    resolveLegacyHistoryAfterReview,
  } = useHomeCtx();
  const { lineStopTime, setLineStopTime, changeover, updateChangeover, resetChangeover } = useFactorySettingsState();
  // Measured gaps from finished runs, worked out only while the Times tab is open.
  const changeoverSuggestions = useMemo(() => {
    if (manageCategory !== "times") return {};
    try {
      const all = suggestChangeoverMinutes(
        collectChangeoverSamples(loadCompletedHistoryForActiveScope()),
        changeover,
      );
      return Object.fromEntries(all.map((x) => [x.field, x]));
    } catch { return {}; }
  }, [manageCategory, changeover]);

        // ListPanel / GroupedPanel are module-scope components (see top of
        // file) — do NOT define components inside this IIFE, they'd remount
        // on every per-second Home re-render and lose their local state.

        // Standalone tabs: still use a single input
        const guardedCategories: Record<string, SharedMasterDataCategory> = {
          Brands: "brand", Flavors: "flavor", "Applicator Types": "applicator", "Pep Types": "pep", "Die Types": "die",
          "Dough Recipe Names": "dough", "Sauce Recipe Names": "sauce", "Dough Ingredients": "doughIngredient", "Sauce Ingredients": "sauceIngredient",
        };
        const guardedListAction = (label: string, action: SharedMasterDataCommand["action"], source: string, target?: string) => {
          const category = guardedCategories[label];
          if (!category) { toast({ title: "Unsupported shared action", description: "No records were changed. Review this list's canonical editor.", variant: "destructive" }); return; }
          void runGuardedMasterDataCommand({ action, category, sources: [source], ...(target ? { target } : {}),
            ...(category === "flavor" ? { brand: manageBrandFilter } : {}) });
        };
        const histAdd = (label: string, _fn: (v: string) => void) => (v: string) => guardedListAction(label, "add", v);
        const histRemove = (label: string, _fn: (v: string) => void) => (v: string) => guardedListAction(label, "remove", v);
        const histRename = (label: string, _fn: (o: string, n: string) => void) => (o: string, n: string) => guardedListAction(label, "rename", o, n);
        const histMerge = (label: string) => (from: string, into: string) => guardedListAction(label, "merge", from, into);
        type StandaloneTab = { key: string; label: string; items: string[]; protected?: string[]; onAdd: (v: string) => void; onRemove: (v: string) => void; onRename?: (o: string, n: string) => void; onMerge?: (from: string, into: string) => void; };
        const standaloneTabs: StandaloneTab[] = [
          { key: "brands", label: "Brands", items: brands, onAdd: histAdd("Brands", addBrand), onRemove: histRemove("Brands", removeBrand), onRename: histRename("Brands", renameBrand) },
          { key: "flavors", label: "Flavors", items: manageBrandFilter ? (brandFlavors[manageBrandFilter] ?? []) : [], onAdd: histAdd("Flavors", (v) => addFlavor(v, manageBrandFilter)), onRemove: histRemove("Flavors", (v) => removeFlavor(v, manageBrandFilter)), onRename: histRename("Flavors", (o, n) => renameFlavor(o, n, manageBrandFilter)) },
          { key: "ingredientTypes", label: "Applicator Types", items: ingredientTypes, onAdd: histAdd("Applicator Types", addIngredientType), onRemove: histRemove("Applicator Types", removeIngredientType), onRename: histRename("Applicator Types", renameIngredientType), onMerge: histMerge("Applicator Types") },
          { key: "pepTypes", label: "Pep Types", items: pepTypes, protected: [...DEFAULT_PEP_TYPES], onAdd: histAdd("Pep Types", addPepType), onRemove: histRemove("Pep Types", removePepType), onRename: histRename("Pep Types", renamePepType), onMerge: histMerge("Pep Types") },
          { key: "dieTypes", label: "Die Types", items: dieTypes, protected: [...DEFAULT_DIE_TYPES], onAdd: histAdd("Die Types", addDieType), onRemove: histRemove("Die Types", removeDieType), onRename: histRename("Die Types", renameDieType), onMerge: histMerge("Die Types") },
          { key: "ingredient-weights", label: "Ingredient Weights", items: [], onAdd: () => {}, onRemove: () => {} },
          { key: "merge", label: "Merge", items: [], onAdd: () => {}, onRemove: () => {} },
          { key: "pin", label: "Change PIN", items: [], onAdd: () => {}, onRemove: () => {} },
        ];
        const groupedTabs = [
          { key: "dough",   label: "Dough",  namesLabel: "Recipe Names", names: doughRecipeNames,     onAddName: histAdd("Dough Recipe Names", addDoughRecipeName),     onRemoveName: histRemove("Dough Recipe Names", removeDoughRecipeName),     onRenameName: histRename("Dough Recipe Names", renameDoughRecipeName),     ingLabel: "Ingredients", ingredients: doughIngredients,     onAddIng: histAdd("Dough Ingredients", addDoughIngredient),     onRemoveIng: histRemove("Dough Ingredients", removeDoughIngredient),     onRenameIng: histRename("Dough Ingredients", renameDoughIngredient) },
          { key: "sauce",   label: "Sauce",  namesLabel: "Recipe Names", names: frontlineRecipeNames, onAddName: histAdd("Sauce Recipe Names", addFrontlineRecipeName), onRemoveName: histRemove("Sauce Recipe Names", removeFrontlineRecipeName), onRenameName: histRename("Sauce Recipe Names", renameFrontlineRecipeName), ingLabel: "Ingredients", ingredients: frontlineIngredients, onAddIng: histAdd("Sauce Ingredients", addFrontlineIngredient), onRemoveIng: histRemove("Sauce Ingredients", removeFrontlineIngredient), onRenameIng: histRename("Sauce Ingredients", renameFrontlineIngredient) },
          // Cheese recipes are now factory-wide server master-data — managed on the
          // dedicated "Cheese Recipes" settings tab (below), not this local editor.
        ];

        const settingsTabs: { key: string; label: string }[] = [
          { key: "import", label: "Import" },
          ...(canManageProfiles ? [{ key: "setupProfiles", label: "Setup Profiles" }] : []),
          ...(canEditRules ? [{ key: "rules", label: "Rules" }] : []),
          ...(canManageInventory ? [{ key: "mixes", label: "Mix Recipes" }] : []),
          ...(canManageInventory ? [{ key: "cheeseRecipes", label: "Cheese Recipes" }] : []),
          ...(canManageInventory ? [{ key: "dieDefaults", label: "Die Defaults" }] : []),
          ...(canManageInventory ? [{ key: "cycleCount", label: "Cycle Counts" }] : []),
          ...(canManageStaff || canApproveResets ? [{ key: "staff", label: "Staff" }] : []),
          ...(canManageStaff ? [{ key: "audit", label: "Data Health & Audit" }] : []),
          ...(canAccessGoldRetention ? [{ key: "gold-retention", label: "Gold Lab Retention" }] : []),
          ...((serverRole === "manager" || serverRole === "qc-manager") && (canManageStaff || canManageQc)
            ? [{ key: "gold-approvals", label: "Gold Lab Approvals" }]
            : []),
        ];
        const allTabs = [...groupedTabs, ...standaloneTabs];
        const isGrouped = groupedTabs.some(t => t.key === manageCategory);
        const groupedTab = groupedTabs.find(t => t.key === manageCategory);
        const standaloneTab = standaloneTabs.find(t => t.key === manageCategory);

        // ── 2-level navigation: section pills → sub-tabs ──────────────────────
        const tabLabel: Record<string, string> = {
          dough: "Dough", sauce: "Sauce", cheeseRecipes: "Cheese", mixes: "Mix Recipes",
          brands: "Brands", flavors: "Flavors", ingredientTypes: "Applicator Types",
          pepTypes: "Pep Types", dieTypes: "Die Types", "ingredient-weights": "Ingredient Weights",
          rules: "Rules", dieDefaults: "Die Defaults", cycleCount: "Cycle Counts",
          staff: "Staff", audit: "Data Health & Audit",
          "gold-retention": "Gold Lab Retention", "gold-approvals": "Gold Lab Approvals",
          pin: "Change PIN",
          allergens: "Allergen Mappings",
          import: "Import", setupProfiles: "Setup Profiles", merge: "Merge",
          times: "Shift Times", runs: "Manage Runs",
        };
        const sectionDefs = ([
          {
            key: "recipes",
            label: "Recipes",
            subTabs: [
              "dough", "sauce",
              ...(canManageInventory ? ["cheeseRecipes", "mixes"] : []),
            ],
          },
          {
            key: "lists",
            label: "Lists",
            subTabs: [
              "brands", "flavors", "pepTypes", "ingredientTypes", "dieTypes", "ingredient-weights",
              ...(canManageAllergens ? ["allergens"] : []),
            ],
          },
          {
            key: "settings",
            label: "Settings",
            subTabs: [
              "times",
              ...(canEditRules ? ["rules"] : []),
              ...(canManageInventory ? ["dieDefaults", "cycleCount"] : []),
              ...(canManageStaff || canApproveResets ? ["staff"] : []),
              ...(canManageStaff ? ["audit"] : []),
              ...(canAccessGoldRetention ? ["gold-retention"] : []),
              ...((serverRole === "manager" || serverRole === "qc-manager") && (canManageStaff || canManageQc)
                ? ["gold-approvals"]
                : []),
              "pin",
              ...(isSupervisor ? ["runs"] : []),
            ],
          },
          {
            key: "tools",
            label: "Tools",
            subTabs: ["import", ...(canManageProfiles ? ["setupProfiles"] : []), "merge"],
          },
        ] as { key: string; label: string; subTabs: string[] }[]).filter(s => s.subTabs.length > 0);
        const sectionForTab: Record<string, string> = {};
        for (const s of sectionDefs) for (const t of s.subTabs) sectionForTab[t] = s.key;
        const manageSectionKey = sectionForTab[manageCategory] ?? "lists";
        function selectSection(sectionKey: string) {
          const sec = sectionDefs.find(s => s.key === sectionKey);
          if (!sec) return;
          const first = sec.subTabs[0];
          if (first) { setManageCategory(first); setManageInput(""); setPinChangeMsg(""); setMgSelectedPreset(null); }
        }

        // Preset config per grouped tab: ingredient list + load/save helpers
        const presetConfig = (() => {
          const base: Record<string, { ingOptions: string[]; load: (n: string) => RecipeRow[]; save: (n: string, rows: RecipeRow[]) => void }> = {
            dough:  { ingOptions: doughIngredients,     load: (n) => loadDoughRecipePresets()[n]?.rows ?? [],    save: (n, rows) => { const p = loadDoughRecipePresets(); p[n] = { rows }; saveDoughRecipePresets(p); schedulePush(dayStateRef.current); } },
            sauce:  { ingOptions: frontlineIngredients, load: (n) => loadFrontlineRecipePresets()[n] ?? [],      save: (n, rows) => { const p = loadFrontlineRecipePresets(); p[n] = rows; saveFrontlineRecipePresets(p); schedulePush(dayStateRef.current); } },
            // "cheese" preset editing retired — cheese recipes are server master-data now.
            mix:    { ingOptions: mixIngredients,       load: (n) => loadCheeseRecipePresets()[n] ?? [],         save: (n, rows) => { const p = loadCheeseRecipePresets(); p[n] = rows; saveCheeseRecipePresets(p); schedulePush(dayStateRef.current); } },
          };
          return base[manageCategory] ?? null;
        })();

        function selectPreset(name: string) {
          if (name === mgSelectedPreset) { setMgSelectedPreset(null); setMgPresetRows([]); return; }
          setMgSelectedPreset(name);
          setMgPresetRows(presetConfig?.load(name) ?? []);
        }
        function updatePresetRow(i: number, field: "ingredient" | "lbs", val: string | number) {
          const newRows = mgPresetRows.map((r, idx) => idx === i ? { ...r, [field]: field === "lbs" ? Number(val) : val } : r);
          setMgPresetRows(newRows);
          if (mgSelectedPreset) presetConfig?.save(mgSelectedPreset, newRows);
        }
        function addPresetRow() {
          const first = presetConfig?.ingOptions[0] ?? "";
          const newRows = [...mgPresetRows, { ingredient: first, lbs: 0 }];
          setMgPresetRows(newRows);
          if (mgSelectedPreset) presetConfig?.save(mgSelectedPreset, newRows);
        }
        function removePresetRow(i: number) {
          const newRows = mgPresetRows.filter((_, idx) => idx !== i);
          setMgPresetRows(newRows);
          if (mgSelectedPreset) presetConfig?.save(mgSelectedPreset, newRows);
        }

        const handlePinSave = () => {
          if (!newPin) { setPinChangeMsg("Enter a new PIN."); return; }
          if (newPin !== newPinConfirm) { setPinChangeMsg("PINs don't match."); return; }
          const entered = newPin;
          setNewPin(""); setNewPinConfirm("");
          updateSupervisorPin(entered)
            .then((saved) => {
              cycleCountQc.setQueriesData({ queryKey: ["supervisorPin"] }, saved);
              setNewPin(""); setNewPinConfirm("");
              setPinChangeMsg("PIN updated successfully.");
            })
            .catch((err) => {
              setPinChangeMsg(
                err instanceof Error && /\b403\b/.test(err.message)
                  ? "Only a manager can change the supervisor PIN."
                  : "Couldn't update the PIN. Try again.",
              );
            });
        };

        // Clear the facility PIN ("" = no gate, unlocked everywhere). Mirrors the
        // mobile "Remove PIN lock" action; manager-gated server-side.
        const handlePinClear = () => {
          updateSupervisorPin("")
            .then((saved) => {
              cycleCountQc.setQueriesData({ queryKey: ["supervisorPin"] }, saved);
              setNewPin(""); setNewPinConfirm("");
              setPinChangeMsg("PIN removed — settings are now unlocked.");
            })
            .catch((err) => {
              setPinChangeMsg(
                err instanceof Error && /\b403\b/.test(err.message)
                  ? "Only a manager can change the supervisor PIN."
                  : "Couldn't update the PIN. Try again.",
              );
            });
        };

        useContainedDialogFocus(manageDialogRef);

        // Own cleanup in the deferred component, not Home's show-dialog
        // effect: the first lazy mount can occur after that parent's effect.
        useEffect(() => {
          const active = document.activeElement;
          const previous = manageDialogReturnFocusRef.current
            ?? (active instanceof HTMLElement && active !== document.body
              && !active.closest('[role="dialog"]') ? active : null);
          manageDialogReturnFocusRef.current = null;
          return () => {
            window.requestAnimationFrame(() => {
              if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
              const target = previous?.isConnected ? previous
                : document.querySelector<HTMLButtonElement>('button[aria-label="More"]');
              target?.focus();
            });
          };
        }, [manageDialogReturnFocusRef]);

        return (
          <div
            className={HOME_DIALOG_OVERLAY_CLASS}
            onClick={() => setShowManageDialog(false)}
          >
            <div
              ref={manageDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="manage-lists-dialog-title"
              tabIndex={-1}
              className={`${HOME_DIALOG_CARD_CLASS} bg-card border border-border rounded-xl shadow-2xl w-full max-w-2xl flex flex-col`}
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
                <div className="flex items-center gap-2">
                  <Settings className="w-4 h-4 text-primary" />
                  <h2 id="manage-lists-dialog-title" className="font-bold text-base">Manage Lists & Settings</h2>
                </div>
                <button type="button" aria-label="Close settings" onClick={() => setShowManageDialog(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Two-row navigation: section pills + sub-tabs */}
              <div className="border-b border-border shrink-0">
                {/* Top row: section category pills */}
                <div className="flex gap-1.5 px-5 pt-3 pb-2">
                  {sectionDefs.map(section => (
                    <button key={section.key} type="button"
                      onClick={() => { if (manageSectionKey !== section.key) selectSection(section.key); }}
                      className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${manageSectionKey === section.key ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                    >{section.label}</button>
                  ))}
                </div>
                {/* Bottom row: sub-tabs for active section */}
                {(() => {
                  const active = sectionDefs.find(s => s.key === manageSectionKey);
                  if (!active || active.subTabs.length <= 1) return null;
                  return (
                    <div className="flex gap-1 flex-wrap px-5 pb-2.5">
                      {active.subTabs.map(key => (
                        <button key={key} type="button"
                          onClick={() => { setManageCategory(key); setManageInput(""); setPinChangeMsg(""); setMgSelectedPreset(null); }}
                          className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${manageCategory === key ? "bg-primary/15 text-primary ring-1 ring-primary/30" : "text-muted-foreground hover:text-foreground hover:bg-muted/40"}`}
                        >{tabLabel[key] ?? key}</button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Content */}
              <fieldset aria-busy={undoBusy} disabled={undoBusy || (!directoryReady && !["pin", "staff", "audit", "gold-retention", "gold-approvals", "cycleCount", "rules", "runs"].includes(manageCategory))}
                className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                {!directoryReady && <p role="status" className="mb-3 text-sm text-amber-500">Operational lists unavailable. Connect online and use Retry operational lists above.</p>}
                {/* Grouped panel (Dough / Sauce / Cheese / Mix) */}
                {isGrouped && groupedTab && (
                  <div className="space-y-4">
                    {/* Dough & Sauce recipes are server-backed factory-wide
                        master-data (like Cheese Recipes / Mixes). The recipe
                        manager is the only editor here — matching the Mixes /
                        Cheese tabs. The run form's Dough / Sauce cards pick one
                        by name and hydrate their rows from the chosen recipe. */}
                    {(manageCategory === "dough" || manageCategory === "sauce") && canManageInventory && (
                      <div data-testid={`${manageCategory}-recipe-editor`}>
                        <DeferredNamedRecipesManager
                          kind={manageCategory === "dough" ? "dough" : "sauce"}
                          ingredientSuggestions={unifiedIngredientUniverse}
                          onSaved={applyAcknowledgedNamedRecipeSave}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Standalone: flavors brand picker */}
                {manageCategory === "flavors" && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs text-muted-foreground">Select brand to manage its flavors</label>
                      <select
                        value={manageBrandFilter}
                        onChange={e => { setManageBrandFilter(e.target.value); setMgStandaloneInput(""); }}
                        className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring"
                      >
                        <option value="">— choose a brand —</option>
                        {brands.map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                    {manageBrandFilter && standaloneTab && (
                      <ListPanel
                        items={standaloneTab.items}
                        onAdd={(v) => { standaloneTab.onAdd(v); setMgStandaloneInput(""); }}
                        onRemove={standaloneTab.onRemove}
                        onRename={standaloneTab.onRename}
                        placeholder={`Add flavor for ${manageBrandFilter}…`}
                        inputVal={mgStandaloneInput}
                        setInputVal={setMgStandaloneInput}
                        onMerge={(from, into) => {
                          setMergeCategory("brandflavor");
                          setMergeBfMode("flavors");
                          setMergeBfBrand(manageBrandFilter);
                          setMergeSources([from]);
                          setMergeTarget(into);
                          setMergeConfirming(false);
                          setMergeError("");
                          setManageCategory("merge");
                        }}
                      />
                    )}
                  </div>
                )}

                {/* Standalone: Merge ingredients */}
                {manageCategory === "merge" && (
                  <div className="space-y-4">
                    {mergeFromImport && (
                      <div className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-2.5">
                        <p className="text-xs text-foreground">
                          Recipes were imported. Since recipe ingredients can also be used on
                          their own, we checked them for possible duplicates below — review any
                          suggestions before they become separate items.
                        </p>
                      </div>
                    )}
                    {/* Category selector: scope the manual merge to one group. */}
                    <div className="flex flex-wrap gap-1.5">
                      {([
                        ["ingredients", "Ingredients"],
                        ["mixes", "Mix Recipes"],
                        ["dough", "Dough"],
                        ["sauce", "Sauce"],
                        ["cheese", "Cheese mixes"],
                        ["brandflavor", "Brand/Flavor"],
                      ] as [MergeCategory, string][]).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          disabled={mergeBusy || mergeBatchBusy}
                          onClick={() => switchMergeCategory(key)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors disabled:opacity-50 ${mergeCategory === key ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground hover:bg-muted"}`}
                        >{label}</button>
                      ))}
                    </div>

                    {/* Brand/Flavor sub-mode: merge whole brands, or flavors within one brand. */}
                    {mergeCategory === "brandflavor" && (
                      <div className="space-y-2">
                        <div className="flex gap-1.5">
                          {([["brands", "Brands"], ["flavors", "Flavors"]] as ["brands" | "flavors", string][]).map(([m, label]) => (
                            <button
                              key={m}
                              type="button"
                              disabled={mergeBusy}
                              onClick={() => {
                                if (m === mergeBfMode) return;
                                setMergeBfMode(m);
                                resetMergeForm();
                                setMergeSuggestions([]);
                                setMergeSuggestRan(false);
                                setMergeSuggestError("");
                                setMergeSuggestNote("");
                                if (m === "flavors" && !mergeBfBrand && brands.length > 0) setMergeBfBrand(brands[0]);
                              }}
                              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors disabled:opacity-50 ${mergeBfMode === m ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground hover:bg-muted"}`}
                            >{label}</button>
                          ))}
                        </div>
                        {mergeBfMode === "flavors" && (
                          <div className="space-y-1.5">
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Brand</p>
                            <select
                              value={mergeBfBrand}
                              disabled={mergeBusy}
                              onChange={e => {
                                setMergeBfBrand(e.target.value);
                                resetMergeForm();
                                setMergeSuggestions([]);
                                setMergeSuggestRan(false);
                                setMergeSuggestError("");
                                setMergeSuggestNote("");
                              }}
                              className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring"
                            >
                              <option value="">Select a brand…</option>
                              {brands.map(b => <option key={b} value={b}>{b}</option>)}
                            </select>
                          </div>
                        )}
                      </div>
                    )}

                    <p className="text-xs text-muted-foreground">
                      {mergeCategory === "brandflavor"
                        ? (mergeBfMode === "brands"
                          ? "Combine duplicate brands into one. Pick the brand(s) to merge away, then the one to keep — their flavors are folded together and today's runs are re-pointed. This can't be undone."
                          : "Combine duplicate flavors within a brand. Pick the flavor(s) to merge away, then the one to keep — today's runs are re-pointed. This can't be undone.")
                        : isRecipeNameCategory
                        ? "Combine duplicate recipe names in this category into one. Pick the recipe name(s) to merge away (sources), then the one to keep (target). Their recipe presets are folded and today's runs are re-pointed to the kept recipe. This can't be undone."
                        : "Combine duplicate or similar ingredients into one. Pick the ingredient(s) to merge away (sources), then the one to keep (target). Every recipe, list, preset, profile, run, template and history entry is updated. Separate inventory products are preserved and follow their production ingredient link. This can't be undone."}
                    </p>

                    {canManageProfiles &&
                      !(mergeSuggestScope.category === "flavor" && !mergeSuggestScope.brand) && (
                      <section
                        data-testid="ignored-merge-matches"
                        aria-label="Previously ignored matches"
                        className="rounded-lg border border-border bg-muted/20 px-3 py-2.5 space-y-2"
                      >
                        <button
                          type="button"
                          aria-expanded={ignoredMergePanelOpen}
                          aria-controls="ignored-merge-pair-list"
                          onClick={() => setIgnoredMergePanelOpen((open) => !open)}
                          className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-foreground"
                        >
                          <span>Previously ignored matches</span>
                          {ignoredMergeState?.scopeKey === ignoredMergeScopeKey && (
                            <span className="text-[11px] font-normal text-muted-foreground">
                              {scopedIgnoredMerges.length}
                            </span>
                          )}
                        </button>
                        {ignoredMergePanelOpen && (
                          <div id="ignored-merge-pair-list" className="space-y-2">
                            {ignoredMergeError && (
                              <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-500">
                                {ignoredMergeError}
                              </p>
                            )}
                            {ignoredMergeBusy ? (
                              <p className="text-[11px] text-muted-foreground">Loading ignored matches…</p>
                            ) : scopedIgnoredMerges.length > 0 ? (
                              <>
                                <label
                                  htmlFor="ignored-merge-filter"
                                  className="block text-[11px] font-medium text-muted-foreground"
                                >
                                  Filter ignored matches by recipe name
                                </label>
                                <div className="flex gap-2">
                                  <input
                                    id="ignored-merge-filter"
                                    type="search"
                                    value={ignoredMergeFilterQuery}
                                    onChange={(event) => setIgnoredMergeFilter({
                                      scopeKey: ignoredMergeScopeKey,
                                      query: event.currentTarget.value,
                                    })}
                                    placeholder="Search either recipe name"
                                    autoComplete="off"
                                    className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                                  />
                                  {ignoredMergeFilterQuery && (
                                    <button
                                      type="button"
                                      onClick={() => setIgnoredMergeFilter({
                                        scopeKey: ignoredMergeScopeKey,
                                        query: "",
                                      })}
                                      className="shrink-0 rounded border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-muted"
                                    >
                                      Clear filter
                                    </button>
                                  )}
                                </div>
                                {visibleIgnoredMerges.length > 0 ? (
                                  <ul className="space-y-1.5">
                                    {visibleIgnoredMerges.map((pair) => {
                                      const pairKey = [pair.nameA, pair.nameB].sort().join("::");
                                      return (
                                        <li
                                          key={pairKey}
                                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-2.5 py-2"
                                        >
                                          <span className="min-w-0 break-words text-xs">
                                            {pair.nameA} ↔ {pair.nameB}
                                          </span>
                                          <button
                                            type="button"
                                            aria-label={`Restore ignored match ${pair.nameA} and ${pair.nameB}`}
                                            disabled={Boolean(restoringIgnoredMergeKey)}
                                            onClick={() => void restoreIgnoredMerge(pair)}
                                            className="shrink-0 rounded border border-border px-2.5 py-1 text-[11px] font-medium hover:bg-muted disabled:opacity-50"
                                          >
                                            {restoringIgnoredMergeKey === pairKey ? "Restoring…" : "Restore"}
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                ) : (
                                  <p className="text-[11px] text-muted-foreground">
                                    No ignored matches contain “{ignoredMergeFilterQuery.trim()}”.
                                    Clear the filter to see all ignored matches.
                                  </p>
                                )}
                              </>
                            ) : !ignoredMergeError ? (
                              <p className="text-[11px] text-muted-foreground">
                                No ignored matches in this selection.
                              </p>
                            ) : null}
                          </div>
                        )}
                      </section>
                    )}

                    {/* Deterministic + optional AI suggestions: each tab scans ONLY its own
                        name pool (mergeSuggestScope.universe) — Ingredients scans
                        the full cross-category ingredient list, every recipe-name
                        tab scans just its own recipe names, and Brand/Flavor scans
                        brands or one brand's flavors depending on the sub-mode.
                        Suggestions, applies, and denials are all scoped the same
                        way so nothing leaks across tabs. */}
                    {mergeSuggestScope.universe.length > 0 &&
                      !(mergeCategory === "brandflavor" && mergeBfMode === "flavors" && !mergeBfBrand) && (
                      <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 space-y-2">
                        {canManageProfiles &&
                          recentlyIgnoredMerge?.scopeKey === ignoredMergeScopeKey && (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background/70 px-2.5 py-2"
                            role={
                              recentlyIgnoredMerge.status === "error" ||
                              recentlyIgnoredMerge.status === "save-error"
                                ? "alert"
                                : "status"
                            }
                          >
                            <span className="min-w-0 break-words text-xs">
                              {recentlyIgnoredMerge.status === "save-error"
                                ? "Couldn't save this ignore. It may appear again on a later scan."
                                : recentlyIgnoredMerge.status === "error"
                                ? "Couldn't undo this ignore. Please retry."
                                : recentlyIgnoredMerge.status === "restored"
                                ? "Ignore undone. Scan again to see this match in suggestions."
                                : `Ignored: ${recentlyIgnoredMerge.pairs
                                    .map((pair) => `${pair.nameA} ↔ ${pair.nameB}`)
                                    .join(", ")}`}
                            </span>
                            {(recentlyIgnoredMerge.status === "ignored" ||
                              recentlyIgnoredMerge.status === "restoring" ||
                              recentlyIgnoredMerge.status === "error") && (
                              <button
                                type="button"
                                aria-label={`Undo ignore ${recentlyIgnoredMerge.pairs
                                  .map((pair) => `${pair.nameA} and ${pair.nameB}`)
                                  .join(", ")}`}
                                disabled={recentlyIgnoredMerge.status === "restoring"}
                                onClick={() => void undoRecentlyIgnoredMerge()}
                                className="shrink-0 rounded border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted disabled:opacity-50"
                              >
                                {recentlyIgnoredMerge.status === "restoring"
                                  ? "Undoing…"
                                  : "Undo ignore"}
                              </button>
                            )}
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-foreground">Suggested merges</p>
                            <p className="text-[11px] text-muted-foreground">
                              Review look-alike and remembered matches before applying any merge.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={mergeSuggestBusy || mergeBusy || mergeBatchBusy}
                            onClick={() => handleSuggestMerges(true)}
                            className="px-3 py-1.5 rounded-md bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors disabled:opacity-50 whitespace-nowrap"
                          >{mergeSuggestBusy ? "Scanning…" : "Scan deterministic matches"}</button>
                        </div>

                        {mergeSuggestError && (
                          <p className="text-[11px] text-amber-600 dark:text-amber-500">{mergeSuggestError}</p>
                        )}
                        {mergeSuggestRan && !mergeSuggestBusy && mergeSuggestions.length === 0 && !mergeSuggestError && (
                          <p className="text-[11px] text-muted-foreground">
                            {mergeSuggestNote || "No duplicate groups found."}
                          </p>
                        )}

                        {mergeSuggestions.length > 0 && (() => {
                          const anyBusy = mergeBusy || mergeSuggestBusy || mergeBatchBusy;
                          const liveKeys = mergeSuggestions
                            .filter(s => s.sources.some(n => n !== s.target))
                            .map(s => mergeSuggestKey(s));
                          const selectedCount = liveKeys.filter(k => mergeSuggestSelected.has(k)).length;
                          const allSelected = selectedCount > 0 && selectedCount === liveKeys.length;
                          return (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={allSelected}
                                  disabled={anyBusy}
                                  onChange={() => setMergeSuggestSelected(allSelected ? new Set() : new Set(liveKeys))}
                                />
                                Select all
                              </label>
                              <button
                                type="button"
                                disabled={selectedCount === 0 || anyBusy}
                                onClick={() => void applySelectedSuggestions()}
                                className="px-2.5 py-1 rounded bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                              >{mergeBatchBusy ? "Merging…" : `Apply selected (${selectedCount})`}</button>
                            </div>
                            {mergeSuggestions.map((s, i) => {
                              const sources = s.sources.filter(n => n !== s.target);
                              if (sources.length === 0) return null;
                              const checked = mergeSuggestSelected.has(mergeSuggestKey(s));
                              return (
                                <div key={`${s.target}-${i}`} className="rounded-md border border-border bg-background/60 px-2.5 py-2 space-y-1">
                                  <label className="flex items-start gap-2 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      className="mt-0.5"
                                      checked={checked}
                                      disabled={anyBusy}
                                      onChange={() => toggleMergeSuggestSelected(s)}
                                    />
                                    <p className="text-xs">
                                      <span className="text-muted-foreground">{sources.join(", ")}</span>
                                      {" → "}
                                      <span className="font-semibold text-primary">{s.target}</span>
                                    </p>
                                  </label>
                                  {s.reason && (
                                    <p className="text-[11px] text-muted-foreground">{s.reason}</p>
                                  )}
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <button
                                      type="button"
                                      disabled={mergeBusy || mergeSuggestBusy || mergeBatchBusy}
                                      onClick={() => loadMergeSuggestion(s)}
                                      className="px-2.5 py-1 rounded border border-border text-[11px] font-medium hover:bg-muted transition-colors disabled:opacity-50"
                                    >Load</button>
                                    <button
                                      type="button"
                                      disabled={mergeBusy || mergeSuggestBusy || mergeBatchBusy}
                                      onClick={() => void applyMergeSuggestion(s)}
                                      className="px-2.5 py-1 rounded bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                                    >Apply</button>
                                    <button
                                      type="button"
                                      disabled={mergeBusy || mergeSuggestBusy || mergeBatchBusy}
                                      onClick={() => void ignoreMergeSuggestion(s)}
                                      title="Never suggest merging these again"
                                      className="px-2.5 py-1 rounded border border-border text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50 ml-auto"
                                    >Ignore</button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                          );
                        })()}
                      </div>
                    )}

                    {mergeUniverse.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-4">
                        {mergeCategory === "brandflavor"
                          ? (mergeBfMode === "brands"
                            ? "No brands to merge yet."
                            : (mergeBfBrand ? `No flavors for ${mergeBfBrand} to merge yet.` : "Pick a brand to see its flavors."))
                          : mergeCategory === "mixes" ? "No mix recipes to merge yet."
                          : mergeCategory === "dough" ? "No dough recipe names to merge yet."
                          : mergeCategory === "sauce" ? "No sauce recipe names to merge yet."
                          : mergeCategory === "cheese" ? "No cheese recipe names to merge yet."
                          : "No ingredients to merge yet."}
                      </p>
                    ) : (
                      <div ref={mergeFormRef} className="space-y-4 scroll-mt-2">
                        {/* Clean up old references (stale names with no recipe behind them) */}
                        {isRecipeNameCategory && staleCleanupSuggestions.length > 0 && (
                          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5 space-y-2">
                            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                              Clean up old references ({staleCleanupSuggestions.length})
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              These names are still referenced by runs, saved setups, templates or history
                              but no longer exist in {mergePoolLabel}. Load one to pre-fill the merge, then
                              confirm — merging re-points every place that still uses the old name. Or
                              Remove a name outright if no real recipe should replace it.
                            </p>
                            <div className="space-y-1">
                              {staleCleanupSuggestions.map((s) => (
                                <div key={s.name} className="flex items-center gap-2 text-xs">
                                  <span className="min-w-0 truncate font-medium">{s.name}</span>
                                  {s.suggestion ? (
                                    <span className="min-w-0 truncate text-muted-foreground">→ {s.suggestion}</span>
                                  ) : (
                                    <span className="text-muted-foreground italic whitespace-nowrap">no close match — pick a target below</span>
                                  )}
                                  <button
                                    type="button"
                                    disabled={mergeBusy}
                                    onClick={() => {
                                      setMergeSources([s.name]);
                                      setMergeTarget(s.suggestion ?? "");
                                      setMergeConfirming(false);
                                      setMergeError("");
                                    }}
                                    className="ml-auto px-2.5 py-1 rounded border border-border text-[11px] font-medium hover:bg-muted transition-colors disabled:opacity-50 shrink-0"
                                  >Load</button>
                                  <ConfirmDeleteButton
                                    title={`Remove "${s.name}"?`}
                                    description={`This clears "${s.name}" from every place that still references it — run selections, saved setups, templates, history and the old name lists — on every device. No recipe data is deleted (this name has no recipe behind it in ${mergePoolLabel}).`}
                                    confirmLabel="Remove"
                                    onConfirm={() => { void handleRemoveStaleReference(s.name); }}
                                  >
                                    <button
                                      type="button"
                                      disabled={mergeBusy}
                                      className="px-2.5 py-1 rounded border border-destructive/40 text-destructive text-[11px] font-medium hover:bg-destructive/10 transition-colors disabled:opacity-50 shrink-0"
                                    >Remove</button>
                                  </ConfirmDeleteButton>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Sources */}
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Merge these (sources)</p>
                          <div className="border border-border rounded-lg max-h-48 overflow-y-auto overscroll-contain divide-y divide-border/40">
                            {mergeUniverseRanked.map(name => {
                              const checked = mergeSources.includes(name);
                              const isTarget = name === mergeTarget.trim();
                              return (
                                <label
                                  key={name}
                                  className={`flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-muted/50 ${isTarget ? "opacity-40" : ""}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={isTarget || mergeBusy}
                                    onChange={() => toggleMergeSource(name)}
                                    className="accent-primary"
                                  />
                                  <span className={`min-w-0 truncate ${checked ? "font-semibold text-primary" : ""}`}>{name}</span>
                                  {isRecipeNameCategory && mergeStaleCi.has(name.trim().toLowerCase()) && (
                                    <span
                                      className="ml-auto shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 whitespace-nowrap"
                                      title={`Old reference — this name is still used somewhere but no longer exists in ${mergePoolLabel}. Merge it into a real recipe to clean it up.`}
                                    >old reference — not in {mergePoolLabel}</span>
                                  )}
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        {/* Target */}
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Keep this one (target)</p>
                          <input
                            list="merge-target-options"
                            value={mergeTarget}
                            disabled={mergeBusy}
                            onChange={e => { setMergeTarget(e.target.value); setMergeConfirming(false); setMergeError(""); }}
                            placeholder={isRecipeNameCategory ? "Type or pick the recipe name to keep…" : "Type or pick the ingredient to keep…"}
                            className="w-full border border-input rounded-md px-3 py-2 text-sm bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring"
                          />
                          <datalist id="merge-target-options">
                            {mergeTargetOptions.map(name => <option key={name} value={name} />)}
                          </datalist>
                        </div>

                        {mergeError && (
                          <p className="text-xs text-destructive font-medium">{mergeError}</p>
                        )}

                        {/* Preview / confirm */}
                        {Object.keys(mergeMap).length > 0 && (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 space-y-1">
                            <p className="text-xs">
                              Merging{" "}
                              <span className="font-semibold text-primary">{Object.keys(mergeMap).join(", ")}</span>
                              {" "}→{" "}
                              <span className="font-semibold text-primary">{mergeTarget.trim()}</span>
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {mergeCategory === "brandflavor"
                                ? (mergeBfMode === "brands"
                                  ? "Their flavors are folded together and today's runs are re-pointed to the kept brand."
                                  : "Today's runs are re-pointed to the kept flavor.")
                                : isRecipeNameCategory
                                ? `${mergePreviewCount} reference${mergePreviewCount === 1 ? "" : "s"} will be updated. Recipe presets are folded into the kept recipe name.`
                                : `${mergePreviewCount} reference${mergePreviewCount === 1 ? "" : "s"} will be updated. Separate inventory products are preserved and relink through the production ingredient.`}
                            </p>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={mergeBusy}
                            onClick={resetMergeForm}
                            className="px-3 py-2 rounded-md border border-border text-sm font-medium hover:bg-muted transition-colors disabled:opacity-50"
                          >Clear</button>
                          {!mergeConfirming ? (
                            <button
                              type="button"
                              disabled={Object.keys(mergeMap).length === 0 || mergeBusy}
                              onClick={() => { setMergeError(""); setMergeConfirming(true); }}
                              className="flex-1 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
                            >Merge…</button>
                          ) : (
                            <button
                              type="button"
                              disabled={mergeBusy}
                              onClick={() => handleConfirmMerge()}
                              className="flex-1 px-4 py-2 rounded-md bg-destructive text-destructive-foreground text-sm font-semibold hover:bg-destructive/90 transition-colors disabled:opacity-50"
                            >{mergeBusy ? "Merging…" : "Confirm merge"}</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Standalone: PIN change */}
                {manageCategory === "pin" && (
                  <div className="space-y-3 max-w-xs mx-auto">
                    <p className="text-xs text-muted-foreground">Set a new supervisor PIN. It must match in both fields.</p>
                    <div className="space-y-2">
                      <label className="text-xs text-muted-foreground">New PIN</label>
                      <input type="password" value={newPin} onChange={e => { setNewPin(e.target.value); setPinChangeMsg(""); }} placeholder="New PIN" maxLength={8}
                        className="w-full font-mono text-center text-xl tracking-[0.3em] border border-input rounded-md h-11 bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-xs text-muted-foreground">Confirm PIN</label>
                      <input type="password" value={newPinConfirm} onChange={e => { setNewPinConfirm(e.target.value); setPinChangeMsg(""); }} placeholder="Confirm PIN" maxLength={8}
                        onKeyDown={e => e.key === "Enter" && handlePinSave()}
                        className="w-full font-mono text-center text-xl tracking-[0.3em] border border-input rounded-md h-11 bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring" />
                    </div>
                    {pinChangeMsg && (
                      <p className={`text-xs text-center font-medium ${pinChangeMsg.includes("success") ? "text-green-400" : "text-destructive"}`}>{pinChangeMsg}</p>
                    )}
                    <button type="button" onClick={handlePinSave}
                      className="w-full px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                      Save PIN
                    </button>
                    {serverPin?.configured ? (
                      <button type="button" onClick={handlePinClear}
                        className="w-full px-4 py-2 rounded-md border border-border text-sm font-medium text-muted-foreground hover:text-foreground">
                        Remove PIN lock
                      </button>
                    ) : (
                      <p className="text-xs text-center text-muted-foreground">{serverPin?.configured === false ? "No PIN set — only supervisor and manager accounts can edit." : "PIN status unavailable. Connect online and retry."}</p>
                    )}
                  </div>
                )}

                {/* Standalone: simple list tabs (Brands, Applicator Ingredients, Pep Types, Die Types) */}
                {!isGrouped && manageCategory !== "flavors" && manageCategory !== "pin" && manageCategory !== "merge" && manageCategory !== "ingredient-weights" && standaloneTab && (
                  <ListPanel
                    items={standaloneTab.items}
                    onAdd={(v) => { standaloneTab.onAdd(v); setMgStandaloneInput(""); }}
                    onRemove={standaloneTab.onRemove}
                    onRename={standaloneTab.onRename}
                    placeholder={`Add to ${standaloneTab.label}…`}
                    protected={standaloneTab.protected}
                    inputVal={mgStandaloneInput}
                    setInputVal={setMgStandaloneInput}
                    onMerge={manageCategory === "brands" ? (from, into) => {
                      setMergeCategory("brandflavor");
                      setMergeBfMode("brands");
                      setMergeSources([from]);
                      setMergeTarget(into);
                      setMergeConfirming(false);
                      setMergeError("");
                      setManageCategory("merge");
                    } : standaloneTab.onMerge}
                  />
                )}

                {/* Ingredient Weights: pre-set batch lbs for plain applicator types */}
                {manageCategory === "ingredient-weights" && (() => {
                  // Plain applicator types (exclude "cheese" and "mix" — those
                  // derive batch weight from their recipe rows, not a manual field).
                  const plainTypes = ingredientTypes.filter(t => {
                    const k = t.trim().toLowerCase();
                    return k !== "cheese" && k !== "mix";
                  });
                  // Non-default pep types (default pep types use sticks, not lbs).
                  const nonDefaultPeps = pepTypes.filter(t => !DEFAULT_PEP_TYPES.includes(t));
                  // Union, dedup by lowercase key, preserve first-seen order.
                  const seen = new Set<string>();
                  const weightItems: string[] = [];
                  for (const n of [...plainTypes, ...nonDefaultPeps]) {
                    const k = n.trim().toLowerCase();
                    if (k && !seen.has(k)) { seen.add(k); weightItems.push(n); }
                  }
                  return (
                    <IngredientWeightsPanel
                      items={weightItems}
                      learnedWeights={learnedBatchWeights}
                      onSave={(entries) => {
                        queueBatchWeightChanges(entries, true);
                      }}
                    />
                  );
                })()}

                {manageCategory === "allergens" && canManageAllergens && (
                  <IngredientAllergenMappingManager />
                )}

                {/* Setup Profiles: launch the standalone brand/flavor profile editor */}
                {manageCategory === "setupProfiles" && canManageProfiles && (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Edit the saved setup for any brand &amp; flavor — line settings, recipes, and packaging — without touching the current run. New runs auto-load these saved profiles.
                    </p>
                    <button type="button" onClick={() => { setShowManageDialog(false); openSetupEditor(); }}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                      <Settings className="w-4 h-4" /> Open Setup Profiles Editor
                    </button>
                  </div>
                )}

                {/* Import (spec sheet + excel) */}
                {manageCategory === "import" && (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">Import spec sheets &amp; recipes, or a production schedule, from an Excel workbook.</p>
                    <ImportTemplateDownloads enabled={enabledImporterTypes} />
                    <DeferredSurface
                      label="related workbook reviews"
                      load={loadMixedImportReviewQueue}
                      componentProps={{ queue: mixedImportQueue, enabledImporters: enabledImporterTypes }}
                    />
                    {canImportSpec && (
                      <DeferredSurface
                        label="import reconciliation"
                        load={loadSpecReconcilePanel}
                        componentProps={{
                          autoCheckSignal: specReconcileSignal,
                          canManageProfiles,
                          reopenRequest: importReopenRequest,
                        }}
                      />
                    )}
                    {canManageInventory && pendingDuplicateReviewCount !== 0 && (
                      <div
                        className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between"
                        data-testid="pending-duplicate-review"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">Possible duplicate ingredients</p>
                          <p className="text-xs text-muted-foreground">
                            {pendingDuplicateReviewCount === PENDING_DUPLICATE_REVIEW_SCAN
                              ? "A recent import still needs a duplicate review."
                              : `${pendingDuplicateReviewCount} group${pendingDuplicateReviewCount === 1 ? "" : "s"} from a recent import still need review.`}{" "}
                            Nothing changes until you confirm a merge.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openPendingDuplicateReview}
                          className="w-full shrink-0 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 sm:w-auto"
                        >
                          Review duplicates
                        </button>
                      </div>
                    )}
                    {(canManageProfiles || canManageInventory) && (
                      <DeferredSurface
                        label="import history"
                        load={loadImportHistoryPanel}
                        componentProps={{
                          refreshSignal: sheetListSignal,
                          enabledImporters: enabledImporterTypes,
                          onStart: startImporterFromOperations,
                          onRetry: retryImporterFromHistory,
                          onReopen: (request) => {
                            setImportReopenRequest((previous) => ({
                              ...request,
                              requestId: (previous?.requestId ?? 0) + 1,
                            }));
                            if (request.importType !== "spec") {
                              setManageCategory(request.importType === "premix" ? "mixes" : "cheeseRecipes");
                            }
                            toast({
                              title: "Saved import review reopened",
                              description: "Review the retained source-versus-landed details before applying any scoped repair.",
                            });
                          },
                        }}
                      />
                    )}
                    {canImportSpec && (
                      <div className="rounded-md border border-border bg-muted/40 p-3 space-y-1.5">
                        <p className="text-xs font-semibold text-foreground">Best import order</p>
                        <p className="text-[11px] text-muted-foreground">Import the pizza spec sheet <span className="font-medium text-foreground">first</span> — it sets the master names for every pizza, ingredient, and weight. Then import the rest, ending with cheese &amp; premix, so their shorthand names get matched back to the spec instead of creating duplicates:</p>
                        <ol className="text-[11px] text-muted-foreground list-decimal pl-4 space-y-0.5">
                          <li><span className="font-medium text-foreground">Pizza Spec Sheets</span> — Import Spec Sheet (below), first</li>
                          <li><span className="font-medium text-foreground">Dough recipe sheets</span> — Import Spec Sheet (below)</li>
                          <li><span className="font-medium text-foreground">Sauce recipe sheets</span> — Import Spec Sheet (below)</li>
                          <li><span className="font-medium text-foreground">Pre-Mix Sheets</span> — Manage Lists ▸ Mix Recipes</li>
                          <li><span className="font-medium text-foreground">Cheese Mix Recipe Specs</span> — Manage Lists ▸ Cheese Recipes, last</li>
                        </ol>
                        <p className="text-[11px] text-muted-foreground">If a name still doesn&apos;t match (e.g. an extra word or a typo), confirm the match once in the review step — the app remembers it next time.</p>
                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Import one customer&apos;s spec sheet at a time. Importing several customers&apos; sheets in one go can mix up their look-alike recipe names (e.g. two different &quot;Spinach Cheese Mix&quot; blends) — and a wrong match confirmed once gets remembered for future imports.</p>
                      </div>
                    )}
                    {canImportSpec && (
                      <div className="rounded-md border border-border bg-muted/40 p-3 space-y-2" data-testid="spec-photo-import">
                        <p className="text-xs font-semibold text-foreground">Photograph spec sheets or recipe pages</p>
                        <p className="text-[11px] text-muted-foreground">
                          Add one or more clear pages. They will be transcribed and shown in the same two-step review before anything is changed.
                        </p>
                        {canUseAiTools && (
                          <p className="text-[11px] text-muted-foreground" data-testid="spec-photo-ai-disclosure">
                            Selected photos are sent to the configured AI provider for transcription.
                            Credentials, logs, unrelated production records, and user details are not included.
                          </p>
                        )}
                        <CameraFilePicker
                          accept="image/*"
                          multiple
                          disabled={specImportLoading}
                          onFiles={(incoming) => {
                            setSpecPhotoFiles((current) => {
                              if (specPhotoReplaceIndex === null) return [...current, ...incoming].slice(0, 10);
                              const next = [...current];
                              if (incoming[0]) next[specPhotoReplaceIndex] = incoming[0];
                              return next;
                            });
                            setSpecPhotoReplaceIndex(null);
                          }}
                        />
                        {specPhotoFiles.length > 0 && (
                          <>
                            <div className="grid grid-cols-4 gap-2" aria-label="Selected spec-sheet photos">
                              {specPhotoFiles.map((file, index) => (
                                <div key={`${file.name}-${index}`} className="space-y-1">
                                  <img
                                    src={specPhotoPreviews[index]}
                                    alt={`Selected spec page ${index + 1}`}
                                    className="h-16 w-full rounded border border-border object-cover"
                                  />
                                  <div className="flex gap-1">
                                    <button type="button" className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground hover:text-foreground" title={`Retake page ${index + 1}`} onClick={() => setSpecPhotoReplaceIndex(index)}>Retake</button>
                                    <button type="button" className="text-[10px] text-destructive hover:underline" aria-label={`Remove photo ${index + 1}`} onClick={() => setSpecPhotoFiles((current) => current.filter((_, i) => i !== index))}>Remove</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                            {specPhotoReplaceIndex !== null && (
                              <p className="text-[11px] text-amber-700" role="status">Choose Take photo or Upload photo to replace page {specPhotoReplaceIndex + 1}.</p>
                            )}
                            <button
                              type="button"
                              disabled={specImportLoading || !canUseAiTools}
                              onClick={() => void handleSpecPhotoImport()}
                              className="w-full rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                              Read {specPhotoFiles.length} photo{specPhotoFiles.length === 1 ? "" : "s"}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    {canImportSpec && (
                      <div className="space-y-2">
                        <p className="text-[11px] text-muted-foreground" data-testid="spec-workbook-ai-disclosure">
                          Workbooks are checked locally first. If valid spec or recipe content remains
                          unresolved, authorized users automatically send extracted text from the selected
                          workbook—including supporting rows and source context—plus bounded saved-name
                          candidates and confirmed name corrections to the configured AI provider. Users
                          without AI access get unresolved-content guidance. Nothing is applied until you
                          review and confirm. Credentials, logs, and user details are not included.
                        </p>
                        <button type="button" onClick={() => { noteBreadcrumb("Import Spec Sheet clicked (picker opening)"); specImportInputRef.current?.click(); }}
                          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                          <Upload className="w-4 h-4" /> Import Spec Sheet
                        </button>
                      </div>
                    )}
                    {canImportProfileGuide && (
                      <button type="button" onClick={() => { noteBreadcrumb("Import Shipping Guide clicked (picker opening)"); shippingImportInputRef.current?.click(); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                        data-testid="button-import-shipping-guide">
                        <Upload className="w-4 h-4" /> Import Shipping &amp; Palletizing Guide
                      </button>
                    )}
                    {canImportProfileGuide && (
                      <button type="button" onClick={() => { noteBreadcrumb("Import Sauce Guide clicked"); sauceGuideImportInputRef.current?.click(); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                        data-testid="button-import-sauce-guide">
                        <Upload className="w-4 h-4" /> Import Sauce Guide
                      </button>
                    )}
                    {canImportProfileGuide && (
                      <button type="button" onClick={() => { noteBreadcrumb("Import Dough Recipe Guide clicked"); doughGuideImportInputRef.current?.click(); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                        data-testid="button-import-dough-guide">
                        <Upload className="w-4 h-4" /> Import Dough Recipe Guide
                      </button>
                    )}
                    <button type="button" onClick={() => { noteBreadcrumb("Import Excel clicked (picker opening)"); importInputRef.current?.click(); }}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-border bg-muted/40 text-sm font-semibold hover:bg-muted">
                      <Upload className="w-4 h-4" /> Import Excel
                    </button>

                    {canExportSpec && (
                      <div className="pt-3 mt-1 border-t border-border space-y-2">
                        <p className="text-xs text-muted-foreground">Download separate, re-importable Excel workbooks. Selecting all five downloads five files.</p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {([
                            ["specs", "Specs"],
                            ["dough", "Dough"],
                            ["sauce", "Sauce"],
                            ["cheese", "Cheese"],
                            ["mixes", "Mixes"],
                          ] as [keyof ExportSelection, string][]).map(([key, label]) => (
                            <label key={key} className="flex items-center gap-2 text-sm cursor-pointer">
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-primary"
                                checked={exportSelection[key]}
                                onChange={(e) => setExportSelection((s) => ({ ...s, [key]: e.target.checked }))}
                              />
                              {label}
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={exporting || !Object.values(exportSelection).some(Boolean)}
                          onClick={async () => {
                            setExporting(true);
                            const exportStartedAt = typeof performance === "undefined" ? null : performance.now();
                            try {
                              const res = await (await loadWorkbookWorkflow()).specExport.exportSpecRecipes(exportSelection, todayStr());
                              if (exportStartedAt !== null && typeof performance !== "undefined")
                                recordPerformance("import-spec-export", performance.now() - exportStartedAt, "storage");
                              const downloaded = Object.entries(res.downloaded);
                              if (downloaded.length === 0 && res.failed.length === 0) {
                                toast({ title: "Nothing to export", description: "The selected data is empty. Add spec profiles, recipes, or mixes first." });
                              } else {
                                const labels: Record<keyof ExportSelection, string> = {
                                  specs: "Specs",
                                  dough: "Dough",
                                  sauce: "Sauce",
                                  cheese: "Cheese",
                                  mixes: "Mixes",
                                };
                                const parts = downloaded.map(([kind, sheets]) =>
                                  `${labels[kind as keyof ExportSelection]} (${sheets} sheet${sheets === 1 ? "" : "s"})`,
                                );
                                if (res.failed.length) {
                                  toast({
                                    variant: "destructive",
                                    title: downloaded.length ? "Some exports failed" : "Export failed",
                                    description: `${parts.length ? `Downloaded ${parts.join(", ")}. ` : ""}Couldn't download ${res.failed.map((kind) => labels[kind]).join(", ")}.`,
                                  });
                                } else {
                                  toast({ title: "Exports ready", description: `Downloaded ${parts.join(", ")}.` });
                                }
                              }
                            } catch {
                              toast({ variant: "destructive", title: "Export failed", description: "Couldn't build the workbook. Please try again." });
                            } finally {
                              setExporting(false);
                            }
                          }}
                          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-border bg-muted/40 text-sm font-semibold hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed">
                          <FileSpreadsheet className="w-4 h-4" /> {exporting ? "Exporting…" : "Download Workbooks"}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Shift Times */}
                {manageCategory === "times" && (
                  <div className="space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Factory-wide shift timing used by the dough &amp; sauce prep phase tracker. The line stop target is the time the last run should end; the schedule board compares each planned day with it.
                      {!canManageFactorySettings && <span className="ml-1 text-amber-500/80">Managers with factory-settings access can edit these.</span>}
                    </p>
                    <div className="space-y-3">
                      {([
                        { key: SHIFT_START_TIME_KEY, label: "Shift Start", value: shiftStartTime, set: setShiftStartTime },
                        { key: PRODUCTION_START_TIME_KEY, label: "Production Start", value: productionStartTime, set: setProductionStartTime },
                        { key: LINE_STOP_TIME_KEY, label: "Line Stop Target (dough and crust)", value: lineStopTime, set: setLineStopTime },
                      ] as { key: string; label: string; value: string; set: (v: string) => void }[]).map(({ key, label, value, set }) => (
                        <div key={key}>
                          <label className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1.5">
                            {label}
                          </label>
                          {canManageFactorySettings ? (
                            <input
                              type="time"
                              value={value}
                              onChange={e => {
                                const v = e.target.value;
                                if (!v) return;
                                set(v);
                                putFactoryKey(key, v);
                              }}
                              className="border border-input rounded-md px-3 py-2 text-sm bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring"
                            />
                          ) : (
                            <span className="text-sm font-mono text-foreground">{value}</span>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="space-y-3 border-t border-border/40 pt-4" data-testid="changeover-settings">
                      <div>
                        <h3 className="text-sm font-semibold">Changeover between runs</h3>
                        <p className="text-xs text-muted-foreground mt-1">
                          Minutes of line time from one run ending to the next beginning. The schedule board adds these to each day's line stop.
                        </p>
                      </div>
                      {([
                        { field: "fast", label: "Fast: nothing to clear out", help: "Every topping on the previous run is also used by the next run." },
                        { field: "average", label: "Average: toppings cleared out", help: "Also used when toppings are unknown." },
                        { field: "sauce", label: "Extra for a sauce change", help: "Added to fast or average. The longer of sauce and die applies, not both." },
                        { field: "die", label: "Extra for a die change", help: "Added to fast or average." },
                        { field: "allergen", label: "Allergen deep clean", help: "Allergen to a different allergen, or allergen to non-allergen. Replaces the other times." },
                      ] as { field: string; label: string; help: string }[]).map(({ field, label, help }) => (
                        <div key={field}>
                          <label htmlFor={`changeover-${field}`} className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">{label}</label>
                          {canManageFactorySettings ? (
                            <div className="flex items-center gap-2">
                              <input
                                id={`changeover-${field}`}
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={MAX_CHANGEOVER_MIN}
                                step={1}
                                value={changeover[field]}
                                onChange={e => {
                                  if (e.target.value === "") return;
                                  const n = Math.round(Number(e.target.value));
                                  if (!Number.isFinite(n) || n < 0 || n > MAX_CHANGEOVER_MIN) return;
                                  const next = { ...changeover, [field]: n };
                                  updateChangeover(next);
                                }}
                                className="w-24 border border-input rounded-md px-3 py-2 text-sm bg-background/50 focus:outline-none focus:ring-1 focus:ring-ring"
                              />
                              <span className="text-xs text-muted-foreground">min</span>
                            </div>
                          ) : (
                            <span className="text-sm font-mono text-foreground">{changeover[field]} min</span>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-1">{help}</p>
                          {canManageFactorySettings && changeoverSuggestions[field] && (
                            <p className="text-[11px] text-muted-foreground mt-1" data-testid={`changeover-measured-${field}`}>
                              {changeoverSuggestions[field].minutes === null ? (
                                <>Measured: not enough finished runs yet ({changeoverSuggestions[field].samples} of {MIN_CHANGEOVER_SAMPLES}).</>
                              ) : (
                                <>
                                  Measured: {changeoverSuggestions[field].minutes} min from {changeoverSuggestions[field].samples} finished changeovers.
                                  {changeoverSuggestions[field].minutes !== changeover[field] && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = { ...changeover, [field]: changeoverSuggestions[field].minutes };
                                        updateChangeover(next);
                                      }}
                                      className="ml-2 font-medium text-primary hover:underline"
                                    >
                                      Use {changeoverSuggestions[field].minutes} min
                                    </button>
                                  )}
                                </>
                              )}
                            </p>
                          )}
                        </div>
                      ))}
                      {canManageFactorySettings && (
                        <button
                          type="button"
                          onClick={resetChangeover}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Reset changeover times to defaults
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Rules */}
                {manageCategory === "rules" && canEditRules && <DeferredProductionRulesManager />}

                {/* Freezer-pull items */}

                {/* Mix Recipes (pre-blended mix definitions) */}
                {manageCategory === "mixes" && canManageInventory && (
                  <div className="space-y-3">
                    {canImportPremixOrCheese && (
                      <button type="button" onClick={() => { noteBreadcrumb("Import Premix Sheet clicked (picker opening)"); premixImportInputRef.current?.click(); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                        <Upload className="w-4 h-4" /> Import Premix Sheet
                      </button>
                    )}
                    <DeferredMixesManager
                      brands={brands}
                      brandFlavors={brandFlavors}
                      ingredientSuggestions={unifiedIngredientUniverse}
                      onSaved={applyAcknowledgedMixSave}
                    />
                    <DeferredSurface
                      label="mix reconciliation"
                      load={loadMixReconcilePanel}
                      componentProps={{
                        isManager,
                        canManageInventory,
                        refreshSignal: sheetListSignal,
                        reopenRequest: importReopenRequest,
                      }}
                    />
                  </div>
                )}

                {/* Cheese recipes (factory-wide cheese blends, server master-data) */}
                {manageCategory === "cheeseRecipes" && canManageInventory && (
                  <div className="space-y-3">
                    {canImportPremixOrCheese && (
                      <button type="button" onClick={() => { noteBreadcrumb("Import Cheese Sheet clicked (picker opening)"); cheeseImportInputRef.current?.click(); }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                        <Upload className="w-4 h-4" /> Import Cheese Mix Recipe Specs
                      </button>
                    )}
                    <DeferredCheeseRecipesManager
                      brands={brands}
                      ingredientSuggestions={unifiedIngredientUniverse}
                      onSaved={propagateCheeseRecipeUpdates}
                    />
                    <CheeseReconcilePanel
                      canManageInventory={canManageInventory}
                      refreshSignal={sheetListSignal}
                      reopenRequest={importReopenRequest}
                    />
                  </div>
                )}

                {/* Per-die line-setting defaults (server master-data) */}
                {manageCategory === "dieDefaults" && canManageInventory && (
                  <DeferredDieLineDefaultsManager dieTypes={dieTypes} />
                )}

                {manageCategory === "cycleCount" && canManageInventory && (
                  <DeferredCycleCountManager suggestions={DEFAULT_CYCLE_COUNT_SECTIONS} />
                )}

                {/* Staff (roster + roles) */}
                {manageCategory === "staff" && (canManageStaff || canApproveResets) && (
                  <div className="space-y-4">
                    <DeferredStaffManagementSurface />
                  </div>
                )}

                {/* Audit log — manager-only read-only event history */}
                {manageCategory === "audit" && canManageStaff && (
                  <div className="space-y-4">
                    <DeferredSurface
                      label="data health"
                      load={loadDataHealthWorkspace}
                      componentProps={{
                        onNavigate: (section) => {
                          setManageCategory(section);
                          setManageInput("");
                          setPinChangeMsg("");
                          setMgSelectedPreset(null);
                        },
                      }}
                    />
                    <DeferredSurface
                      label="sync conflict statistics"
                      load={loadSyncConflictStatsCard}
                      componentProps={{}}
                    />
                    <DeferredSurface
                      label="audit log"
                      load={loadAuditLogCard}
                      componentProps={{}}
                    />
                    <DeferredSurface
                      label="Import Gold evaluation"
                      load={loadImportGoldLabCard}
                      componentProps={{}}
                    />
                  </div>
                )}
                {manageCategory === "gold-retention" && canAccessGoldRetention && (
                  <DeferredSurface
                    label="Gold Lab retention"
                    load={loadImportGoldRetentionCard}
                    componentProps={{ standalone: true }}
                  />
                )}
                {manageCategory === "gold-approvals" &&
                  (serverRole === "manager" || serverRole === "qc-manager") &&
                  (canManageStaff || canManageQc) && (
                    <DeferredSurface
                      key={`gold-approvals:${me?.userId}:${me?.sandbox}`}
                      label="Gold Lab approvals"
                      load={loadImportGoldApprovalsCard}
                      componentProps={{}}
                    />
                )}
                {/* Manage runs — supervisor-only panel to remove individual or blank runs */}
                {manageCategory === "runs" && canManageFactorySettings && <ManageRunsPanel />}

                {confirmationDialog}
                {serverRole === "manager" && canManageFactorySettings && !["pin", "import", "rules", "staff", "audit", "gold-retention", "gold-approvals", "cycleCount", "setupProfiles", "runs"].includes(manageCategory) && (
                  <SharedMasterDataHistory identity={`${me?.userId}:${me?.sandbox ? "sandbox" : "live"}`}
                    canUndo={canManageInventory && canManageProfiles}
                    revision={sharedHistoryRevision} onRefresh={refreshGuardedMasterData} onBusyChange={setUndoBusy} mutationBusy={undoBusy}
                    onOpenImports={() => setManageCategory("import")} onOpenDataHealth={canManageStaff ? () => setManageCategory("audit") : undefined}
                    confirm={(operation) => uiConfirm({ title: "Undo this shared change?",
                      description: `${operation.description}. The server will check ${operation.affectedRecords} records and ${operation.affectedReferences} pending-run references. A changed dependency blocks the entire Undo.`,
                      confirmLabel: "Undo" })} />
                )}
                {/* Device-only evidence is not an administrative server history. */}
                {serverRole === "manager" && canManageFactorySettings && !["pin", "import", "rules", "staff", "audit", "gold-retention", "gold-approvals", "cycleCount", "setupProfiles", "runs"].includes(manageCategory) && (
                  <div className="mt-6 pt-4 border-t border-border">
                    <h3 className="text-sm font-semibold mb-1">Device-only change notices</h3>
                    {(legacyHistoryProblem || changeHistory.some((item) => item.evidence === "legacy-only")) && (
                      <Button type="button" size="sm" variant="outline" disabled={undoBusy}
                        onClick={() => { void resolveLegacyHistoryAfterReview(); }}>Resolve legacy snapshots</Button>
                    )}
                    <p className="text-[11px] text-muted-foreground mb-3">
                      These notices are not server-confirmed Undo receipts. Legacy evidence is non-portable and retained on this device, but cannot restore shared records. Use Import history or Data Health for their supported guarded Undo actions.
                    </p>
                    {legacyHistoryProblem && (
                      <p role="status" className="text-xs text-amber-600 dark:text-amber-300 mb-3">
                        {legacyHistoryProblem}
                      </p>
                    )}
                    {changeHistory.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">No recent changes.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-64 overflow-y-auto">
                        {changeHistory.map((entry) => (
                          <div key={entry.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded border border-border bg-background/40">
                            <span className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide ${
                              entry.type === "merge" ? "bg-amber-500/20 text-amber-300"
                              : entry.type === "remove" ? "bg-destructive/20 text-destructive"
                              : entry.type === "rename" ? "bg-sky-500/20 text-sky-300"
                              : "bg-emerald-500/20 text-emerald-300"
                            }`}>{entry.type}</span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs truncate" title={entry.description}>{entry.description}</p>
                              <p className="text-[10px] text-muted-foreground">{new Date(entry.ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}</p>
                            </div>
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {entry.evidence === "session-only" ? "Session notice" : "Legacy only"} · Undo unavailable
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </fieldset>
            </div>
          </div>
        );
      
}
