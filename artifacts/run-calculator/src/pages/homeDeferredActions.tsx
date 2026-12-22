// Generated boundary: user-initiated Home actions (imports, merges, schedule
// edits) that are not needed for the first Run view. Home keeps thin wrappers
// and loads this module on first use, so these handlers stay out of the
// opening download. Each action receives the Home state it reads as `deps`.
import type * as React from "react";
import type { QueryClient } from "@tanstack/react-query";
import type { UseFieldArrayReturn, UseFormReturn } from "react-hook-form";
import { getStoredResetEpoch } from "../adapters/browserResetPersistence";
import { saveRunValues, markRunValuesUpdated, loadRunValues, loadRunValuesUpdated, saveRunValuesUpdated } from "../adapters/browserRunPersistence";
import { saveAiCorrections } from "../aiCorrections";
import { isValidLocalTime, normalizeDayBreaks } from "../dayTimeline";
import { resolveCrustLineDefaults } from "../dieDefaults";
import { deepEqual } from "../domain/runSyncPolicy";
import { type useMixedImportQueue } from "../hooks/useMixedImportQueue";
import { recordImportHistory } from "../importHistory";
import { createImportOperationId, ImportOperationError, clearPendingImportOperation } from "../importOperations";
import { reviewProfileImport } from "../importProfileReview";
import { startImportReviewTiming } from "../importReviewTiming";
import { ImportReviewCancelledError } from "../importSafetyReview";
import { scheduleAppliedValues, reviewScheduleImport } from "../importScheduleReview";
import { collectBatchWeightCandidatesFromProfile } from "../ingredientBatchWeights";
import { reportUnauthorized } from "../inventoryShared";
import { invalidateMasterDataSlice, setMasterDataSlice } from "../masterData";
import { buildMergeMap } from "../mergeIngredients";
import { type RecipeNameMergeCategory } from "../mergeRecipeNames";
import { saveConfirmedMergeAliasesBestEffort, saveMergedAwayNames, suggestMerges, isCurrentMergeSuggestionRequest, savePendingDuplicateReviews, duplicateReviewGroupKey, type MergeSuggestCategory } from "../mergeSuggest";
import { MIX_SEED } from "../mixSeed";
import { type WorkbookFileSelection } from "../mixedImportQueue";
import { recordPerformance } from "../performanceDiagnostics";
import { runSharedRecipeRefresh, refreshNamedRecipeProfilesAndPropagate, orchestrateSharedRecipeRefresh, isSharedRecipeRefreshEligible } from "../profileRecipeRefresh";
import { flushProfileQueueStrict, canonicalProfileKey, markProfileForceEdited } from "../profileServerSync";
import { reconcileLiveScheduleSave } from "../scheduleLiveReconciliation";
import { scheduleRunListChangedForDate } from "../scheduleEditorReconciliation";
import { reconcileScheduleReimport } from "../scheduleReimport";
import { normalizeScheduledDays, type ScheduledDay } from "../scheduledDays";
import { normalizeSelectableName } from "../setupRecipeNames";
import { findFirstUnreadyScheduledRun } from "../startRunReadiness";
import { captureMasterDataSnapshot, recordMasterDataChange, deleteProfileEntry, loadProfile, loadDayState, SEED_MIX_RECIPE_NAMES, saveDayState, loadList, STALE_BRANDS, loadBrandFlavors, unionDeletedItems, loadDeletedItems, mergeStampMaps, loadDeletedStamps, loadUndeletedStamps, applyRecipeNameMerge, normalizeRecipeRowsForCompare, refreshCheeseOrMixProfileRows, refreshProfilesFromNamedRecipes, backfillFromProfile, tombstoneDeleted, loadProfileSubTab, mergeProfileIntoOpenForm, mergeProfileIntoOpenFormPreservingConcurrentEdits, applyIngredientMerge, removeStaleRecipeReference, type NamedRecipePoolPatch, recipeRowsEqual } from "../storage";
import { type SyncMeasurementTrigger } from "../syncDiagnostics";
import { type SyncPayload, type RunMeta, type FormValues, DEFAULT_VALUES, BRANDS_KEY, DEFAULT_PEP_TYPES, type DayState, type MasterDataChangeType, type DayBreaks } from "../types";
import { todayStr, genId, writeDayResetAt } from "../utils";
import { type CheeseImportPrepared } from "@/cheeseImport";
import { fetchCheeseRecipes, saveCheeseRecipes, deleteCheeseRecipes } from "@/cheeseRecipes";
import { type ImportCommit } from "@/components/ExcelImportDialog";
import { toast } from "@/hooks/use-toast";
import { type CaseUpdateOffer, buildCaseUpdateOffers, defaultCaseUpdateAccepted } from "@/importCaseUpdates";
import { fetchMixes, saveMixes, deleteMixes } from "@/mixes";
import { fetchNamedRecipes, saveNamedRecipes, deleteNamedRecipes } from "@/namedRecipes";
import { requestParseSpecImages } from "@/parseSpecSheet";
import { type PremixImportPrepared } from "@/premixImport";
import { type SauceGuideImportPrepared, type DoughGuideImportPrepared } from "@/recipeGuideImport";
import { noteBreadcrumb } from "@/reloadBreadcrumbs";
import { buildShippingGuideLabel, saveShippingGuide } from "@/savedShippingGuides";
import { fetchSavedSpecSheets, deriveSourceKey } from "@/savedSpecSheets";
import { type ShippingImportPrepared } from "@/shippingImport";
import { type SpecImportPrepared } from "@/specImport";
import { learnRecipeNameChangeAliases, learnIngredientChangeAliases, learnSpecImportAliasesForNameChange } from "@/specImportAliases";
import { type ImportParseResult } from "@/utils/runExcel";
import { loadWorkbookWorkflow } from "@/workbookWorkflow";
import { backfillCheeseRecipeFromMergedSources, type CheeseRecipe, repointCheeseRecipeIngredients, repointCheeseRecipesForBrandMerge, repointCheeseRecipesForFlavorMerge } from "@workspace/cheese-recipes";
import { type FreezerSurplusLedger } from "@workspace/freezer-pull";
import { type MergeSuggestion } from "@workspace/merge-suggest";
import { backfillMixFromMergedSources, type Mix, repointMixIngredients, repointMixesForBrandMerge, repointMixesForFlavorMerge } from "@workspace/mixes";
import { type DoughballVariant, doughballVariantLabelKey, applyDoughCustomerAssignmentsToVariants, SPEC_STATIC_CUSTOMER_ASSIGNMENTS, backfillNamedRecipeFromMergedSources, repointNamedRecipeIngredients, type NamedRecipe, normalizeDoughballVariants, type NamedRecipeTag } from "@workspace/named-recipes";
import { type PremixFreezerPull } from "@workspace/premix-import";
import { moveEntries } from "@workspace/schedule-move";
import { type ShippingPatch } from "@workspace/shipping-import";
import { type ParsedSpecImport, type SpecImportAlias, mergeSpecAliases, specImportRecipeHasUsablePoolData } from "@workspace/spec-import";

async function encodeSpecPhoto(file: File): Promise<{ imageBase64: string; mimeType: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error(`Couldn't read ${file.name}`));
    reader.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn't load ${file.name}`));
    img.src = dataUrl;
  });
  const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not prepare that photo.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const encoded = canvas.toDataURL("image/jpeg", 0.65).split(",")[1] ?? "";
  if (!encoded) throw new Error(`Couldn't prepare ${file.name}`);
  return { imageBase64: encoded, mimeType: "image/jpeg" };
}

export type HandleSpecImportConfirmDeps = {
canImportSpec: boolean;
canManageInventory: boolean;
cycleCountQc: QueryClient;
dayStateRef: React.RefObject<DayState>;
doughRecipesList: NamedRecipe[];
doughSubTab: "dough" | "crusts";
finishSpecImportOutcome: (outcome: "success" | "failure" | "incomplete") => void;
form: UseFormReturn<FormValues>;
lastLocalEditRef: React.RefObject<number>;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
pushLocalDoughSauceToServer: (tags?: { dough?: ReadonlyMap<string, NamedRecipeTag>; sauce?: ReadonlyMap<string, NamedRecipeTag>; doughTrays?: ReadonlyMap<string, number>; doughVariants?: ReadonlyMap<string, ReadonlyArray<DoughballVariant>>; upsertComponents?: boolean; replaceVariants?: boolean; }) => Promise<number>;
reloadMasterData: () => void;
resetFieldArrays: (vals: FormValues) => void;
schedulePush: (ds: DayState, delay?: number, trigger?: SyncMeasurementTrigger) => void;
setDayState: React.Dispatch<React.SetStateAction<DayState>>;
setDoughSubTab: React.Dispatch<React.SetStateAction<"dough" | "crusts">>;
setSheetListSignal: React.Dispatch<React.SetStateAction<number>>;
setShowSpecImport: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportError: React.Dispatch<React.SetStateAction<string | null>>;
setSpecImportPrepared: React.Dispatch<React.SetStateAction<SpecImportPrepared | null>>;
setSpecImportRetryBlocked: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportRetryPending: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportReviewNotice: React.Dispatch<React.SetStateAction<string | null>>;
setSpecReconcileSignal: React.Dispatch<React.SetStateAction<number>>;
specImportBuffersRef: React.RefObject<ArrayBuffer[]>;
specImportOperationRef: React.RefObject<string | null>;
specImportPrepared: SpecImportPrepared | null;
specImportRetryPending: boolean;
specImportSourceNamesRef: React.RefObject<string[]>;
};

export async function handleSpecImportConfirm(deps: HandleSpecImportConfirmDeps, 
  editedParsed: ParsedSpecImport,
  learnedRenames: SpecImportAlias[],
  profilesToRemove: Array<{brand: string; flavor: string}> = [],
  forceUpdateProfileKeys: ReadonlySet<string> = new Set(),
  acceptedNewMixIngredientNames: ReadonlySet<string> = new Set(),
  destructiveChangesAcknowledged = false,
  destructiveReviewSignature?: string,
) {
  const { canImportSpec, canManageInventory, cycleCountQc, dayStateRef, doughRecipesList, doughSubTab, finishSpecImportOutcome, form, lastLocalEditRef, mixedImportQueue, pushLocalDoughSauceToServer, reloadMasterData, resetFieldArrays, schedulePush, setDayState, setDoughSubTab, setSheetListSignal, setShowSpecImport, setSpecImportApplying, setSpecImportError, setSpecImportPrepared, setSpecImportRetryBlocked, setSpecImportRetryPending, setSpecImportReviewNotice, setSpecReconcileSignal, specImportBuffersRef, specImportOperationRef, specImportPrepared, specImportRetryPending, specImportSourceNamesRef } = deps;
  if (!specImportPrepared) return;
  // The commit spans profile and inventory master-data writes after an AI
  // parse. Re-check the same complete predicate used by the picker in case
  // permissions changed while the review dialog was open.
  if (!canImportSpec) {
    toast({
      title: "Import access required",
      description: "Spec imports require profile and inventory permissions.",
      variant: "destructive",
    });
    return;
  }
  setSpecImportApplying(true);
  const commitStartedAt = typeof performance === "undefined" ? null : performance.now();
  // Apply exactly what the user kept/corrected in the review — not the raw
  // parse. Everything else on `prepared` (source names for the snapshot) is
  // preserved. The user's step-1 brand/flavor renames are folded into the
  // learned aliases (rename wins on key collisions) so a re-upload of the
  // same sheet remembers the corrections.
  const toCommit: SpecImportPrepared = {
    ...specImportPrepared,
    parsed: editedParsed,
    newAliases: mergeSpecAliases(specImportPrepared.newAliases, learnedRenames),
    destructiveChangesAcknowledged,
    destructiveReviewSignature,
    profilesMarkedForRemoval: profilesToRemove,
  };
  // The workbook preview is transient UI data: keep it out of the commit
  // pipeline, saved parse snapshots, and import-history summaries.
  delete toCommit.sourcePreviewCells;
  // Imported recipes can introduce ingredients that duplicate standalone ones,
  // so kick off a merge check afterwards (only when recipes were actually
  // imported). Capture before clearing the prepared payload.
  const importedRecipes = editedParsed.recipes.length > 0;
  // Legacy compatibility argument only: capture returns no browser data.
  // Import Undo remains owned by the committed server import operation.
  const importRollbackBefore = captureMasterDataSnapshot();
  const operationId = specImportOperationRef.current ?? createImportOperationId();
  specImportOperationRef.current = operationId;
  try {
    const { mixesAdded, cheeseRecipesAdded, recipesUpdated, autoLinkedRecipes, touchedProfiles, appliedParsed, finalImportReview, aliasSaveFailed, resultHash } =
      await (await loadWorkbookWorkflow()).specImport.commitSpecImport(
        toCommit,
        forceUpdateProfileKeys,
        acceptedNewMixIngredientNames,
        operationId,
      );
    mixedImportQueue.outcome("spec", aliasSaveFailed || toCommit.note?.includes("could not be read") ? "partial" : "applied",
      "Server confirmed this import. Any Undo remains scoped to this operation in Import history.");
    finishSpecImportOutcome("success");
    setSpecImportReviewNotice(null);
    setSpecImportRetryPending(false);
    setSpecImportRetryBlocked(false);
    if (commitStartedAt !== null && typeof performance !== "undefined")
      recordPerformance("import-spec-commit", performance.now() - commitStartedAt, "api");
    recordMasterDataChange(
      "merge",
      `Recipe formula import: ${(toCommit.sourceNames ?? []).join(", ") || "spec sheet"}`,
      importRollbackBefore,
    );
    let specSnapshotId: number | null = null;
    try {
      const saved = await fetchSavedSpecSheets();
      const key = deriveSourceKey(toCommit.sourceNames ?? []);
      specSnapshotId = saved.find((s) => key && s.sourceKey === key)?.id ?? saved[0]?.id ?? null;
    } catch { /* history still records without the optional snapshot reference */ }
    if (!resultHash || specSnapshotId !== null) void recordImportHistory({
      operationId,
      importType: "spec",
      sourceKey: deriveSourceKey(toCommit.sourceNames ?? []),
      sourceLabel: (toCommit.sourceNames ?? []).join(", ") || "Spec sheet",
      customerScope: [...new Set(appliedParsed.profiles.map((p) => p.brand).filter(Boolean))].join(", "),
      status: aliasSaveFailed || toCommit.note?.includes("could not be read") ? "partial" : "complete",
      summary: {
        phases: { parse: toCommit.note?.includes("reused") ? "reused saved parse" : "fresh AI parse", linking: "deterministic linking", commit: "committed changes" },
        counts: {
          created: mixesAdded + cheeseRecipesAdded,
          updated: recipesUpdated,
          renamed: toCommit.newAliases.length,
          removed: profilesToRemove.length,
          unresolved: toCommit.skipped?.profiles?.length ?? 0,
          skipped: (toCommit.skipped?.recipes?.length ?? 0) + (toCommit.skipped?.profiles?.length ?? 0),
        },
        source: {
          profiles: toCommit.parsed.profiles.length,
          recipes: toCommit.parsed.recipes.length,
          ingredientRows: toCommit.parsed.recipes.reduce((n, r) => n + (r.rows?.length ?? 0), 0),
        },
        landed: {
          profiles: touchedProfiles.length,
          recipesCreated: mixesAdded + cheeseRecipesAdded,
          recipesUpdated,
          familyCollapses: autoLinkedRecipes,
        },
        components: {
          ingredientRows: toCommit.parsed.recipes.reduce((n, r) => n + (r.rows?.length ?? 0), 0),
        },
        links: { profiles: touchedProfiles.length, autoLinkedRecipes },
        mismatches: [
          ...(toCommit.skipped?.profiles?.length ? [`${toCommit.skipped.profiles.length} profile link(s) were not landed.`] : []),
          ...(toCommit.skipped?.recipes?.length ? [`${toCommit.skipped.recipes.length} recipe row(s) were skipped.`] : []),
        ],
        warnings: [aliasSaveFailed ? "Learned mappings were not saved and may need review again." : "", toCommit.note ?? ""].filter(Boolean),
        unresolved: toCommit.skipped?.profiles?.map((p) => `${p.brand} ${p.flavor}`) ?? [],
        skipped: toCommit.skipped?.recipes?.map((r) => r.name) ?? [],
        changes: [
          ...finalImportReview.changes.map(({ kind, entity, message }) => ({ kind, entity, message })),
          ...learnedRenames
            .filter((rename) => {
              const from = rename.externalName.trim().toLowerCase();
              const to = rename.canonicalName.trim().toLowerCase();
              return from && to && from !== to;
            })
            .map((rename) => ({
              kind: "renamed",
              entity: rename.kind,
              message: `Renames "${rename.externalName.trim()}" to "${rename.canonicalName.trim()}".`,
            })),
          ...learnedRenames
            .filter((rename) => {
              const from = rename.externalName.trim().toLowerCase();
              const to = rename.canonicalName.trim().toLowerCase();
              return from && to && from !== to;
            })
            .map((rename) => ({
              kind: "approved-name-match",
              entity: rename.kind,
              message: `Manager-approved mapping: "${rename.externalName.trim()}" → "${rename.canonicalName.trim()}".`,
            })),
        ],
        followUp: [
          ...(aliasSaveFailed ? ["Reopen the saved import review and confirm the name mappings again."] : []),
          ...(toCommit.note?.includes("could not be read") ? ["Reopen the saved review and resolve or retry the skipped source files."] : []),
        ],
        snapshotId: specSnapshotId,
      },
    }).catch(() => {});
    // The import itself succeeded, but the learned rename / "use existing"
    // aliases failed to save — warn instead of failing silently, since the
    // next re-import of this sheet would otherwise forget these picks.
    if (aliasSaveFailed) {
      toast({
        title: "Import applied — mappings not remembered",
        description:
          "Saving the learned name mappings failed, so the next re-import of this sheet may ask about the same renames and links again. Check your connection and re-apply if needed.",
        variant: "destructive",
      });
    }
    // Tombstone profiles the manager marked as removed from the workbook.
    // Done after commit so the new profiles are written first; deletion is
    // local-only (same tombstone path as manual brand/flavor deletion in the
    // UI). Each deleteProfileEntry call is synchronous and best-effort.
    if (profilesToRemove.length > 0) {
      for (const { brand, flavor } of profilesToRemove) {
        deleteProfileEntry(brand, flavor);
      }
    }
    // Refresh derived dropdowns/profiles now that storage changed.
    reloadMasterData();
    // If the CURRENT run's brand+flavor profile was rewritten by this import,
    // reload it into the live form immediately. Otherwise the open form still
    // holds the pre-import values, and the next navigation/autosave saves them
    // right back over the freshly imported profile (the "re-imported my specs
    // but the run never changed" clobber). Mirrors addRunWithIdentity's load.
    // Re-resolve the run from the live ref — the captured currentRun/dayState
    // may be stale after the (slow) await if the user navigated meanwhile.
    const liveDay = dayStateRef.current;
    const liveRun = liveDay.runs[liveDay.currentIndex] ?? liveDay.runs[0];
    if (liveRun && (liveRun.brand || liveRun.flavor)) {
      const touched = touchedProfiles.some(
        (t) =>
          t.brand.toLowerCase() === (liveRun.brand ?? "").toLowerCase() &&
          t.flavor.toLowerCase() === (liveRun.flavor ?? "").toLowerCase(),
      );
      const profile = touched ? loadProfile(liveRun.brand, liveRun.flavor) : null;
      const persistedLiveRun = loadDayState().runs.find((run) => run.id === liveRun.id);
      const liveRunAlreadyStarted = Boolean(
        liveRun.startedAt || liveRun.endedAt ||
        persistedLiveRun?.startedAt || persistedLiveRun?.endedAt,
      );
      if (profile && !liveRunAlreadyStarted) {
        // Strip mix recipe names from sauce fields — they belong in the applicator mix field
        if (profile.frontlineRecipeName && SEED_MIX_RECIPE_NAMES.has(profile.frontlineRecipeName)) {
          profile.frontlineRecipeName = "";
          profile.frontlineRecipe = [];
        }
        const now = Date.now();
        saveRunValues(liveRun.id, profile);
        markRunValuesUpdated(liveRun.id, now);
        lastLocalEditRef.current = now;
        form.reset(profile);
        resetFieldArrays(profile);
        // Only an explicit manager classification on the linked shared recipe
        // selects Crust mode. Workbook names and empty formulas are not proof.
        const importedDoughName = normalizeSelectableName(profile.doughRecipeName ?? "").toLowerCase();
        const linkedPremadeCrust = doughRecipesList.some(
          (recipe) =>
            recipe.enabled !== false &&
            recipe.isPremadeCrust === true &&
            normalizeSelectableName(recipe.name).toLowerCase() === importedDoughName,
        );
        if (linkedPremadeCrust && doughSubTab !== "crusts") {
          setDoughSubTab("crusts");
          const currentDay = dayStateRef.current;
          const updatedRuns = currentDay.runs.map((r) =>
            r.id === liveRun.id ? { ...r, subTab: "crusts" as const } : r,
          );
          const updatedDs = { ...currentDay, runs: updatedRuns };
          setDayState(updatedDs);
          saveDayState(updatedDs);
          const fills = resolveCrustLineDefaults(form.getValues());
          for (const [k, val] of Object.entries(fills)) {
            form.setValue(k as keyof typeof fills, val, { shouldDirty: true });
          }
        }
        schedulePush(dayStateRef.current, 0);
      }
    }
    // Any dough / sauce recipes the sheet added are pushed into the server pool
    // so they become factory-wide master-data (like the Mixes / Cheese pools).
    // Recipes attach by NAME only — no "who it goes to" brand/flavor tags are
    // computed or pushed anymore (stored tags on existing pool rows are inert).
    // Best-effort, manager-only server-side; never blocks the committed import.
    if (importedRecipes && canManageInventory) {
      const doughTrays = new Map<string, number>();
      // Per-VARIANT doughball numbers by FAMILY recipe name: the family snap
      // collapses variant names ("11\" CRB recipe") onto one pool recipe but
      // stamps each with its original name (variantLabel) — collect every
      // dough recipe's weight/per-tray under that label so the family recipe
      // carries ALL variants, not just the last one to write.
      const doughVariants = new Map<string, DoughballVariant[]>();
      // Read the APPLIED parse, not the review parse: on a reused-parse
      // import the dough family collapse happens at commit-time relink, so
      // only appliedParsed carries the collapsed family names + variant
      // labels the pool push must fold together.
      for (const r of appliedParsed.recipes) {
        if (r.referenceOnly) continue;
        if (r.kind !== "dough" && r.kind !== "sauce") continue;
        if (!specImportRecipeHasUsablePoolData(r)) continue;
        const name = r.name.trim();
        if (!name) continue;
        if (r.kind === "dough" && (r.doughballsPerTray ?? 0) > 0) {
          doughTrays.set(name.toLowerCase(), r.doughballsPerTray!);
        }
        if (r.kind === "dough") {
          const key = name.toLowerCase();
          // Always register the family key so that table variants and
          // customer assignments can be merged in even when the AI parse
          // of a dough PROCEDURE didn't extract doughball weights (those
          // live in the yield table, not the ingredient body).
          if (!doughVariants.has(key)) doughVariants.set(key, []);
          const label = (r.variantLabel ?? r.name).trim();
          const v: DoughballVariant = { label };
          if ((r.doughballOz ?? 0) > 0) v.weightOz = r.doughballOz;
          if ((r.doughballsPerTray ?? 0) > 0) v.perTray = Math.round(r.doughballsPerTray!);
          if (label && (v.weightOz !== undefined || v.perTray !== undefined)) {
            doughVariants.get(key)!.push(v);
          }
        }
      }
      // Fold in variant-table entries parsed deterministically from the dough
      // workbook's yield table ("OZ / LBS / YIELD / PER TRAY"). The AI may
      // omit rows whose label name differs from the recipe family (e.g.
      // "CORKY'S 7" DOUGH" on a "BRAND & CORKY'S" shared-formula workbook).
      // We merge missing rows under the ONE family the AI already produced,
      // deduping by case-insensitive label so AI-parsed variants aren't doubled.
      // IMPORTANT: this must run BEFORE the touchedProfiles customer-tagging
      // loop below AND before customer assignments are applied so that all
      // variants — AI-parsed AND table-parsed — are present when we decide
      // which variant a profile belongs to.
      if (specImportPrepared?.doughVariantsFromTable?.length) {
        const familyKeys = [...doughVariants.keys()];
        // Only merge when the AI produced exactly one dough family from this
        // workbook — with multiple families we can't safely decide which one
        // the table rows belong to.
        if (familyKeys.length === 1) {
          const familyKey = familyKeys[0]!;
          const existing = doughVariants.get(familyKey) ?? [];
          const existingLow = new Set(existing.map((v) => v.label.trim().toLowerCase()));
          const toAdd: DoughballVariant[] = [];
          for (const tv of specImportPrepared.doughVariantsFromTable) {
            if (existingLow.has(tv.label.trim().toLowerCase())) continue;
            // Skip table entries whose LABEL KEY matches an existing variant.
            // "Brand Dough" and "BRAND 12\" DOUGH" have the same label key on
            // the "brand dough" family (both reduce to "brand") so the AI-named
            // duplicate is suppressed. But "LOWE'S MARGHERITA DOUGH" and
            // "HANNAFORD MARGHERITA DOUGH" have distinct keys even though they
            // share the same weight (11oz/16), so they are kept as two variants.
            const tvKey = doughballVariantLabelKey(tv.label, familyKey);
            const labelDuplicate = existing.some(
              (ev) => doughballVariantLabelKey(ev.label, familyKey) === tvKey,
            );
            if (labelDuplicate) continue;
            // Secondary dedup: when exactly ONE existing variant carries the
            // same weight+perTray, the table entry describes the same doughball
            // under a different label (e.g. AI "Aldo's Dough" 7.7oz/24 vs
            // yield-table "12'' Aldo" 7.7oz/24). Skip it — the weight uniquely
            // identifies the existing variant so there is no ambiguity.
            // When MULTIPLE existing variants share the same weight (e.g. two
            // same-weight Margherita variants for Lowe's and Hannaford), the
            // weight alone is ambiguous and we keep the table entry.
            if (tv.weightOz > 0 && (tv.perTray ?? 0) > 0) {
              const sameWeightCount = existing.filter(
                (ev) =>
                  Math.abs((ev.weightOz ?? 0) - tv.weightOz) <= 0.05 &&
                  (ev.perTray ?? 0) === (tv.perTray ?? 0),
              ).length;
              if (sameWeightCount === 1) continue;
            }
            toAdd.push({
              label: tv.label,
              ...(tv.weightOz > 0 ? { weightOz: tv.weightOz } : {}),
              ...(tv.perTray ? { perTray: tv.perTray } : {}),
            });
          }
          if (toAdd.length > 0) {
            doughVariants.set(familyKey, [...existing, ...toAdd]);
          }
        }
      }
      // Auto-tag each variant with the brand+flavor of every profile that
      // was imported in this run. This wires the "customers" list that lets
      // matchDoughballVariant pick the right variant by brand+flavor alone,
      // without needing a die type (e.g. Lucia's Craft / BBQ → "Craft
      // Bashas Ultra Thin", even when no die is set on the profile).
      // IMPORTANT: runs AFTER the table-variant merge above so all variants
      // (AI-parsed AND table-parsed) are present. This prevents blindly
      // tagging the first AI-parsed variant (e.g. "CORKY'S 7\" DOUGH") when
      // other variants from the yield table would be the correct target.
      for (const { brand: tBrand, flavor: tFlavor } of touchedProfiles) {
        const savedProfile = loadProfile(tBrand, tFlavor);
        const dName = (savedProfile?.doughRecipeName ?? "").trim().toLowerCase();
        if (!dName) continue;
        const familyVariants = doughVariants.get(dName);
        if (!familyVariants) continue;
        // Match against the COMPLETE family (AI + yield-table variants).
        // A profile's stored weight is source evidence only when it identifies
        // exactly one current family variant; duplicate weights, including a
        // table-only sibling the AI omitted, must remain unassigned.
        const profileWeight = Number(savedProfile?.targetDoughballWeight ?? 0);
        const candidates =
          profileWeight > 0
            ? familyVariants.filter(
                (variant) =>
                  Math.abs(Number(variant.weightOz ?? 0) - profileWeight) <= 0.1,
              )
            : familyVariants.length === 1
              ? [familyVariants[0]!]
              : [];
        if (candidates.length !== 1) continue;
        const variant = candidates[0]!;
        const idx = familyVariants.indexOf(variant);
        if (idx < 0) continue;
        const existingCustomers = variant.customers ?? [];
        const already = existingCustomers.some(
          (c) =>
            c.brand.trim().toLowerCase() === tBrand.trim().toLowerCase() &&
            c.flavor.trim().toLowerCase() === tFlavor.trim().toLowerCase(),
        );
        if (!already) {
          familyVariants[idx] = {
            ...variant,
            customers: [...existingCustomers, { brand: tBrand, flavor: tFlavor }],
          };
        }
      }
      // Apply deterministic customer assignments parsed from the dough
      // procedure sheet header (rows before the ingredient table). These
      // carry explicit brand+qualifier→flavor mappings that the AI
      // weight-table parse doesn't capture (e.g. "Lucia's Craft BBQ Chicken
      // → Basha's Ultra Thin variant"), enabling matchDoughballVariant to
      // auto-select the correct weight from brand+flavor alone — no die-type
      // entry needed on the profile. Runs AFTER the table-variant merge so
      // that every variant (AI-parsed and table-parsed) is present when
      // applyDoughCustomerAssignmentsToVariants resolves the full pool.
      if (specImportPrepared?.doughCustomerAssignments?.length) {
        for (const [recipeName, variants] of doughVariants) {
          const enriched = applyDoughCustomerAssignmentsToVariants(
            variants,
            specImportPrepared.doughCustomerAssignments,
            variants,
          );
          if (enriched !== variants) doughVariants.set(recipeName, enriched);
        }
      }
      // Apply static customer assignments derived from spec sheets for dough
      // families whose workbooks have no customer-assignment section (or need
      // supplemental entries not present in the workbook section). Applied
      // unconditionally and ADDITIVELY alongside the workbook-parsed assignments
      // above so that matchDoughballVariant can auto-select the correct weight
      // from brand+flavor alone across all 13 dough families.
      for (const [recipeName, variants] of doughVariants) {
        const staticAssignments = SPEC_STATIC_CUSTOMER_ASSIGNMENTS.get(recipeName);
        if (!staticAssignments?.length) continue;
        const enriched = applyDoughCustomerAssignmentsToVariants(
          variants,
          staticAssignments,
          variants,
        );
        if (enriched !== variants) doughVariants.set(recipeName, enriched);
      }
      void pushLocalDoughSauceToServer({ doughTrays, doughVariants, upsertComponents: true, replaceVariants: true }).catch(() => {});
    }
    // Any mixes detected in the sheet were added to the factory-wide Mixes
    // list — refresh Mix Recipes so they appear right away.
    if (mixesAdded > 0) void invalidateMasterDataSlice(cycleCountQc, "mixes");
    // Any named cheese blends were added to the Cheese Recipes pool — refresh
    // so the run applicator "Cheese" pickers list them right away. Existing
    // pool recipes may also have had their per-pizza OZ column refreshed
    // from the sheet (batch pounds are never touched), which the Cheese
    // Recipes editor shows. When an existing pool recipe's rows were
    // replaced via the review's "update it with this sheet" checkbox
    // (dough/sauce ONLY), those pickers must refetch too.
    if (cheeseRecipesAdded > 0)
      void invalidateMasterDataSlice(cycleCountQc, "cheeseRecipes");
    // Invalidate dough recipes when server recipe rows were replaced or
    // doughball variants were pushed to the server — so autofill and recipe
    // pickers always see the fresh variant/customer lists without waiting for
    // the next app load.
    if (recipesUpdated > 0 || (importedRecipes && canManageInventory)) {
      void invalidateMasterDataSlice(cycleCountQc, "doughRecipes");
    }
    if (recipesUpdated > 0) {
      void invalidateMasterDataSlice(cycleCountQc, "sauceRecipes");
    }
    setShowSpecImport(false);
    setSpecImportPrepared(null);
    specImportBuffersRef.current = [];
    specImportSourceNamesRef.current = [];
    // Duplicate review remains an explicit action from the merge surface;
    // imports never start a scan or spend provider budget in the background.
    // Auto-run spec cross-reference with the newly saved sheet.
    setSpecReconcileSignal((c) => c + 1);
    setSheetListSignal((c) => c + 1);
    const mixNote =
      mixesAdded > 0
        ? ` ${mixesAdded} mix${mixesAdded === 1 ? "" : "es"} added to Mix Recipes — set batch size and per-pizza amounts there.`
        : "";
    const cheeseNote =
      cheeseRecipesAdded > 0
        ? ` ${cheeseRecipesAdded} cheese recipe${cheeseRecipesAdded === 1 ? "" : "s"} added to the Cheese Recipes pool — check batch pounds there.`
        : "";
    const updatedNote =
      recipesUpdated > 0
        ? ` ${recipesUpdated} saved recipe${recipesUpdated === 1 ? "" : "s"} updated with this sheet's ingredients.`
        : "";
    const autoLinkedNote =
      autoLinkedRecipes > 0
        ? ` Auto-linked ${autoLinkedRecipes} near-duplicate recipe name${autoLinkedRecipes === 1 ? "" : "s"} (word order or minor typo) to an existing recipe.`
        : "";
    toast({
      title: "Import saved and confirmed",
      description:
        "The server confirmed the reviewed changes." +
        mixNote +
        cheeseNote +
        updatedNote +
      autoLinkedNote,
    });
    specImportOperationRef.current = null;
  } catch (err) {
    if (err instanceof ImportReviewCancelledError) {
      specImportOperationRef.current = null;
      setSpecImportError(null);
      setSpecImportReviewNotice(null);
      return;
    }
    if (err instanceof Error && err.name === "ImportReviewReconfirmationError") {
      if (specImportRetryPending) {
        setSpecImportRetryBlocked(true);
        setSpecImportReviewNotice(
        "The earlier save is still unconfirmed, and the recipe library changed. No new request was sent. Retry the exact earlier save before starting another import.",
        );
        setSpecImportError(null);
        return;
      }
      const reconfirmation = err as Error & {
        importReview: NonNullable<SpecImportPrepared["importReview"]>;
      };
      // Nothing has been written: relinking/pruning changed the authoritative
      // diff, so replace the stale dialog manifest and reset its checkbox.
      setSpecImportPrepared((current) =>
        current
          ? {
              ...current,
              importReview: reconfirmation.importReview,
              destructiveChangesAcknowledged: false,
              destructiveReviewSignature: undefined,
            }
          : current,
      );
      setSpecImportError(null);
      setSpecImportReviewNotice(
        "Nothing was saved. The current recipe library changed this review; check the updated changes below and confirm again.",
      );
      toast({
        title: "Review updated — not saved",
        description: "Nothing was written. Review the refreshed changes before confirming again.",
      });
      return;
    }
    if (err instanceof ImportOperationError && err.status === 409 && err.message === "STALE_REVIEWED_STATE") {
      // The API rejects a stale reviewed-state hash before any domain write.
      // Retire this unused operation identity so the refreshed review starts
      // as a new, auditable operation rather than reusing an old payload.
      clearPendingImportOperation(operationId);
      specImportOperationRef.current = null;
      setSpecImportRetryPending(false);
      setSpecImportRetryBlocked(false);
      setSpecImportError(null);
      setSpecImportReviewNotice(
        "Nothing was saved because the server data changed during review. Confirm again to refresh the review before applying.",
      );
      return;
    }
    if (
      err instanceof ImportOperationError &&
      (err.status === undefined || err.status >= 500)
    ) {
      const changedPendingReview = err.message.includes("earlier attempt");
      setSpecImportRetryPending(true);
      setSpecImportRetryBlocked(changedPendingReview);
      setSpecImportReviewNotice(
        changedPendingReview
          ? err.message
          : "The server did not confirm the save. Keep this review unchanged and retry the same save; do not start a new import until its status is known.",
      );
      setSpecImportError(null);
      return;
    }
    void recordImportHistory({
      importType: "spec",
      sourceKey: deriveSourceKey(specImportPrepared?.sourceNames ?? []),
      sourceLabel: (specImportPrepared?.sourceNames ?? []).join(", ") || "Spec sheet",
      status: "failed",
      summary: {
        phases: { parse: "completed", linking: "not completed", commit: "not completed" },
        warnings: [err instanceof Error ? err.message : "Import failed while saving."],
        followUp: ["Retry the import; no rollback is implied by this record."],
      },
    }).catch(() => {});
    finishSpecImportOutcome("failure");
    setSpecImportError(
      err instanceof Error ? err.message : "Import failed while saving. Please try again.",
    );
  } finally {
    setSpecImportApplying(false);
  }
}

export type CommitMultiDayImportDeps = {
addBrand: (name: string) => string;
addFlavor: (name: string, brand?: string) => string;
consumeCanonicalSyncWriteResponse: (res: Response, applyToLiveDay: boolean, shouldConsume?: () => boolean) => Promise<{ body: unknown; stale: boolean; recoverableConflict: boolean; }>;
currentRunIdRef: React.MutableRefObject<string>;
dayStateRef: React.RefObject<DayState>;
form: UseFormReturn<FormValues>;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
setCaseUpdateAccepted: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
setCaseUpdatePrompt: React.Dispatch<React.SetStateAction<CaseUpdateOffer[] | null>>;
setImportIntoEditor: React.Dispatch<React.SetStateAction<boolean>>;
setImportProgress: React.Dispatch<React.SetStateAction<{ done: number; total: number; } | null>>;
setImportResult: React.Dispatch<React.SetStateAction<ImportParseResult | null>>;
setScheduledDays: React.Dispatch<React.SetStateAction<ScheduledDay[]>>;
setShowImportDialog: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function commitMultiDayImport(deps: CommitMultiDayImportDeps, payload: ImportCommit) {
  const { addBrand, addFlavor, consumeCanonicalSyncWriteResponse, currentRunIdRef, dayStateRef, form, mixedImportQueue, setCaseUpdateAccepted, setCaseUpdatePrompt, setImportIntoEditor, setImportProgress, setImportResult, setScheduledDays, setShowImportDialog } = deps;
  const { runExcel } = await loadWorkbookWorkflow();
  const byDate = payload.byDate ?? [];
  setImportProgress({ done: 0, total: byDate.length });
  let done = 0;
  let notSentDays = 0;
  let unconfirmedDays = 0;
  let confirmedDays = 0;
  let skippedToday = 0;
  let lastErrorDetail = "";
  const appliedScheduleRows: NonNullable<ReturnType<typeof scheduleAppliedValues>>["runs"] = [];
  // Skipped file rows whose planned cases differ from the matched IN-PROGRESS
  // run's current target: the office re-issued today's schedule with a new
  // count. Collected here and OFFERED to the user after the import (never
  // auto-applied). Finished runs are never modified.
  const caseUpdateOffers: CaseUpdateOffer[] = [];
  for (const day of byDate) {
    const date = day.date;
    let existing: SyncPayload | null = null;
    let existingSnapshotId: string | undefined;
    try {
      const res = await fetch(`/api/sync/${date}?today=${todayStr()}`);
      if (res.ok) {
        existingSnapshotId = res.headers.get("X-Sync-Snapshot") ?? undefined;
        existing = (await res.json()) as SyncPayload | null;
      }
    } catch {}
    if (!existingSnapshotId) {
      notSentDays++;
      done++;
      lastErrorDetail = `Couldn't load the latest ${date} plan before saving it.`;
      setImportProgress({ done, total: byDate.length });
      continue;
    }
    const existingDayState = existing?.dayState ?? { runs: [] as RunMeta[] };
    const existingRuns: RunMeta[] = existingDayState.runs ?? [];
    const existingRunValues: Record<string, FormValues> = existing?.runValues ?? {};
    // Keep manual runs and started/completed imports with their run-value
    // snapshots; replace only untouched imports. Tombstone replaced IDs so the
    // server's additive union cannot resurrect them from the old snapshot.
    const reimportState = reconcileScheduleReimport(existingRuns, existingRunValues);
    const { keptRuns, keptRunValues, droppedRunIds: droppedIds } = reimportState;
    // TODAY only: drop file rows matching runs the floor already started or
    // finished (they're preserved in keptRuns above), so a re-import that
    // includes today can't list the same run twice. One already-ran run
    // consumes one file row; unmatched rows still import normally.
    let dayRuns = day.runs;
    if (date === todayStr()) {
      const alreadyRan = existingRuns
        .filter(r => r.startedAt || r.endedAt)
        .map(r => ({ brand: r.brand ?? "", flavor: r.flavor ?? "", id: r.id, inProgress: !!r.startedAt && !r.endedAt }));
      const skipRes = runExcel.skipAlreadyRanRuns(dayRuns, alreadyRan);
      dayRuns = skipRes.rows;
      skippedToday += skipRes.skipped;
      // A skipped row can still carry news: the re-issued schedule may list a
      // DIFFERENT case count for a run that's already going. Collect an offer
      // for in-progress runs only (finished runs are never modified).
      caseUpdateOffers.push(...buildCaseUpdateOffers(
        skipRes.matches,
        (runId) => runId === currentRunIdRef.current ? form.getValues() : loadRunValues(runId),
      ));
    }
    const newRuns: RunMeta[] = [];
    const newRunValues: Record<string, FormValues> = {};
    for (const r of dayRuns) {
      const id = genId();
      const profile = r.brand ? loadProfile(r.brand, r.flavor) : null;
      const base: FormValues = profile ?? DEFAULT_VALUES;
      newRunValues[id] = { ...base, casesNeeded: r.casesPlanned };
      newRuns.push({ id, brand: r.brand, flavor: r.flavor, notes: r.notes || undefined, imported: true });
    }
    const runs = [...keptRuns, ...newRuns];
    const runValues = { ...keptRunValues, ...newRunValues };
    const outPayload: SyncPayload = {
      ...(existing ?? {}),
      syncVersion: 1,
      completeness: "complete",
      baseSnapshotId: existingSnapshotId,
      dayState: { ...existingDayState, runs, date, resetAt: writeDayResetAt(date, todayStr(), existingDayState.resetAt, dayStateRef.current.resetAt, Date.now()) },
      runValues,
      brands: loadList(BRANDS_KEY, []).filter(b => !STALE_BRANDS.includes(b)),
      brandFlavors: loadBrandFlavors(),
      deletedItems: (() => {
        const base = unionDeletedItems(loadDeletedItems(), existing?.deletedItems);
        if (droppedIds.length > 0) {
          const prev = Array.isArray(base.runs) ? base.runs : [];
          base.runs = [...new Set([...prev, ...droppedIds])];
        }
        return base;
      })(),
      deletedStamps: mergeStampMaps(loadDeletedStamps(), existing?.deletedStamps),
      undeletedStamps: mergeStampMaps(loadUndeletedStamps(), existing?.undeletedStamps),
    };
    const appliedValues = scheduleAppliedValues(date, dayRuns);
    if (!await reviewScheduleImport(date,
      { runs: existingRuns.map((run) => ({ ...run, casesPlanned: existingRunValues[run.id]?.casesNeeded })) },
      {
        runs: runs.map((run) => ({ ...run, casesPlanned: runValues[run.id]?.casesNeeded })),
        brands: payload.createBrands.map((brand) => ({ key: brand, name: brand })),
        flavors: payload.createFlavors.map((item) => ({ key: JSON.stringify(item), ...item })),
      }, false, payload.sourceKey, appliedValues,
    )) {
      setImportProgress(null);
      if (done > 0) {
        // `done` counts dates already processed, including earlier load failures.
        // The declined review and every later date were not sent.
        notSentDays += byDate.length - done;
        mixedImportQueue.outcome("schedule", "partial",
          `${confirmedDays} days confirmed saved; ${unconfirmedDays} requests unconfirmed and ${notSentDays} days not sent. Cancelled and remaining days were not sent. Earlier saves were not undone.`);
        // Days are independently acknowledged. Cancelling a later proposal
        // cannot roll back earlier writes or claim the whole file was cancelled.
        void recordImportHistory({
          importType: "schedule",
          sourceKey: payload.sourceKey,
          sourceLabel: "Schedule workbook",
          status: "partial",
          summary: {
            counts: { confirmedDays, unconfirmedDays, notSentDays, processedDays: done },
            warnings: [
              `Stopped after ${done} processed days; ${confirmedDays} were confirmed saved, ${unconfirmedDays} requests were unconfirmed, and ${notSentDays} days were not sent.`,
              ...(unconfirmedDays > 0 ? ["An unconfirmed request may have reached the server."] : []),
            ],
            followUp: [unconfirmedDays > 0
              ? "Reload the schedule and inspect each unconfirmed day before deciding whether to retry. The cancelled day and remaining days were not sent; earlier saves were not undone."
              : "The cancelled day and remaining days were not sent. Review the saved schedule before resuming; earlier acknowledged saves were not undone."],
          },
        }).catch(() => {});
        void fetch(`/api/sync/scheduled?include=runs&today=${todayStr()}`).then(async (response) => {
          if (!response.ok) throw new Error("Could not refresh the partially imported schedule.");
          setScheduledDays(normalizeScheduledDays(await response.json()));
        }).catch(() => {
          toast({ title: "Reload the schedule", description: "Earlier day saves were not undone. The planner could not be refreshed.", variant: "destructive" });
        });
        setShowImportDialog(false);
        setImportResult(null);
        setImportIntoEditor(false);
        toast({
          title: "Schedule import stopped partway through",
          description: `${confirmedDays} days were confirmed saved; ${unconfirmedDays} requests were unconfirmed and ${notSentDays} days were not sent. The cancelled day and remaining days were not sent. Earlier saves were not undone.`,
        });
      }
      return;
    }
    for (const b of payload.createBrands) addBrand(b);
    for (const cf of payload.createFlavors) addFlavor(cf.flavor, cf.brand);
    outPayload.brands = loadList(BRANDS_KEY, []).filter(b => !STALE_BRANDS.includes(b));
    outPayload.brandFlavors = loadBrandFlavors();
    let dayOk = false;
    try {
      // Pass the client's local `today` so the server keys the day boundary
      // (and its live-view SSE broadcast) on the OPERATOR's date, not its own
      // UTC date. Without this, an import whose "today" differs from the
      // server's UTC day (e.g. a US evening) writes today's runs to the row
      // but never broadcasts them, so the open app never shows today's
      // schedule even though future days appear in the scheduled list.
      const res = await fetch(`/api/sync/${date}?today=${todayStr()}&epoch=${getStoredResetEpoch()}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: outPayload }),
      });
      const { stale } = await consumeCanonicalSyncWriteResponse(
        res,
        date === todayStr(),
      );
      dayOk = res.ok && !stale;
      if (!res.ok) {
        // A 401 means the sign-in session expired (e.g. the daily midnight
        // boundary): every remaining day would fail identically, so stop,
        // tell the user why, and route them back to the login screen.
        if (res.status === 401) {
          setImportProgress(null);
          setShowImportDialog(false);
          setImportResult(null);
          setImportIntoEditor(false);
          toast({
            variant: "destructive",
            title: "Signed out",
            description: "Your sign-in expired, so the schedule could not be saved. Please sign in and import the file again.",
          });
          reportUnauthorized();
          return;
        }
        // Keep the real reason for the summary toast instead of a blind
        // "could not be saved" (this failure was undiagnosable before).
        if (!lastErrorDetail) {
          let serverMsg = "";
          try {
            const body = (await res.clone().json()) as { error?: unknown };
            if (body && typeof body.error === "string") serverMsg = body.error;
          } catch {
            // Non-JSON error body (e.g. a proxy/HTML error page): fall back to a
            // short snippet of the text so the toast still carries a real reason.
            try {
              const text = (await res.text()).trim();
              if (text && !text.startsWith("<")) serverMsg = text.slice(0, 120);
            } catch {}
          }
          lastErrorDetail = serverMsg ? `${res.status}: ${serverMsg}` : `error ${res.status}`;
        }
      }
    } catch (err) {
      if (!lastErrorDetail) lastErrorDetail = err instanceof Error ? (err.message || "network error") : "network error";
    }
    if (!dayOk) unconfirmedDays += 1;
    else {
      confirmedDays += 1;
      if (appliedValues) appliedScheduleRows.push(...appliedValues.runs);
    }
    done += 1;
    setImportProgress({ done, total: byDate.length });
  }
  fetch(`/api/sync/scheduled?include=runs&today=${todayStr()}`).then(r => r.json()).then(d => setScheduledDays(normalizeScheduledDays(d))).catch(() => {});
  setImportProgress(null);
  setShowImportDialog(false);
  setImportResult(null);
  setImportIntoEditor(false);
  // Tell the user why today's run count may be lower than the file's.
  const skippedNote = skippedToday > 0 ? ` ${skippedToday} already ran today, skipped.` : "";
  if (unconfirmedDays === 0 && notSentDays === 0) {
    mixedImportQueue.outcome("schedule", skippedToday > 0 ? "partial" : "applied",
      `${byDate.length} day requests acknowledged separately; ${skippedToday} already-started rows skipped.`);
    payload.onApplied?.();
    void recordImportHistory({
      importType: "schedule",
      sourceKey: payload.sourceKey,
      sourceLabel: "Schedule workbook",
      status: skippedToday > 0 ? "partial" : "complete",
      summary: {
        ...(appliedScheduleRows.length <= 500 && JSON.stringify(appliedScheduleRows).length <= 95_000
          ? { appliedValues: { runs: appliedScheduleRows }, persistence: "sync-acknowledged" as const } : {}),
        phases: { parse: "deterministic multi-day parse", linking: "reviewed brand/flavor links", commit: "saved schedule days" },
        source: { days: byDate.length, runs: byDate.reduce((n, d) => n + d.runs.length, 0) },
        landed: { days: byDate.length, runs: byDate.reduce((n, d) => n + d.runs.length, 0) - skippedToday },
        links: { profiles: byDate.reduce((n, d) => n + d.runs.filter((r) => !!r.brand).length, 0) },
        counts: { parsed: byDate.reduce((n, d) => n + d.runs.length, 0), created: byDate.reduce((n, d) => n + d.runs.length, 0) - skippedToday, skipped: skippedToday },
        mismatches: skippedToday > 0 ? [`${skippedToday} run(s) were already started or finished and were not imported.`] : [],
        followUp: skippedToday > 0 ? ["Review the existing runs if the office schedule changed."] : [],
      },
    }).catch(() => {});
    toast({
      title: "Import complete",
      description: `Runs imported across ${byDate.length} day${byDate.length === 1 ? "" : "s"}.${skippedNote}`,
    });
  } else {
    const sourceRunCount = byDate.reduce((n, day) => n + day.runs.length, 0);
    const outcomeStatus = confirmedDays > 0 || unconfirmedDays > 0 ? "partial" : "failed";
    const recoveryAction = unconfirmedDays > 0
      ? "Reload the schedule and inspect each unconfirmed date before deciding whether to retry. The server may already have saved an unconfirmed request; do not resend without reviewing the current day."
      : confirmedDays > 0
        ? "The confirmed days are saved. The other days were not sent because their latest plans could not be loaded; restore the connection before reviewing those source rows again."
        : "No schedule write was sent because the latest day could not be loaded. Restore the connection, then review the source again.";
    mixedImportQueue.outcome("schedule", outcomeStatus,
      `${confirmedDays} day requests acknowledged; ${unconfirmedDays} unconfirmed and ${notSentDays} not sent. Earlier saves were not undone. Reload and inspect current days before another review.`);
    void recordImportHistory({
      importType: "schedule",
      sourceKey: payload.sourceKey,
      sourceLabel: "Schedule workbook",
      status: outcomeStatus,
      summary: {
        phases: {
          parse: "deterministic multi-day parse",
          linking: "completed",
          commit: unconfirmedDays > 0 ? "some day requests have no confirmed reply" : "no day write was sent",
        },
        source: { days: byDate.length, runs: sourceRunCount },
        counts: {
          requestedDays: byDate.length,
          confirmedDays,
          unconfirmedDays,
          notSentDays,
          skippedToday,
        },
        mismatches: [
          ...(unconfirmedDays > 0 ? [`${unconfirmedDays} schedule day request(s) ended without a confirmed reply; server state may have changed.`] : []),
          ...(notSentDays > 0 ? [`${notSentDays} schedule day(s) were not sent because the latest plan could not be loaded.`] : []),
        ],
        followUp: [recoveryAction],
      },
    }).catch(() => {});
    const resultNotConfirmed = unconfirmedDays > 0;
    const resultPartlySaved = confirmedDays > 0 && notSentDays > 0;
    toast({
      variant: "destructive",
      title: unconfirmedDays > 0
        ? confirmedDays > 0 ? "Schedule import partly confirmed" : "Schedule result not confirmed"
        : resultPartlySaved ? "Schedule import partly saved" : "Schedule was not saved",
      description: resultNotConfirmed
        ? `${confirmedDays} of ${byDate.length} day requests were confirmed; ${unconfirmedDays} did not receive a confirmed reply${lastErrorDetail ? ` (${lastErrorDetail})` : ""}. An unconfirmed day may already have been saved. Reload and inspect affected dates before deciding whether to retry.${skippedNote}`
        : `${confirmedDays} of ${byDate.length} day requests were confirmed; ${notSentDays} were not sent${lastErrorDetail ? ` (${lastErrorDetail})` : ""}. Restore the connection before reviewing those source rows again.${skippedNote}`,
    });
  }
  // OFFER (never auto-apply) new case counts for in-progress runs whose
  // skipped file row listed a different planned total than the floor's
  // current target. Finished runs are never modified. The dialog lets the
  // user Accept/Keep EACH run independently (the office may be right about
  // one run and wrong about another).
  if (caseUpdateOffers.length > 0) {
    // Runs whose new target is BELOW what's already made default to Keep
    // (accepting would instantly show the run as over target); all others
    // default to Accept, matching the old apply-all behavior.
    setCaseUpdateAccepted(defaultCaseUpdateAccepted(caseUpdateOffers));
    setCaseUpdatePrompt(caseUpdateOffers);
  }
}

export type DeprecatedLocalRecipeNameMergeDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
cycleCountQc: QueryClient;
mergeSources: string[];
mergeTarget: string;
noteChange: (type: MasterDataChangeType, description: string, before: Record<string, string>) => void;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
refreshAfterMerge: () => void;
resetMergeForm: () => void;
serverMixNames: string[];
setMergeBusy: React.Dispatch<React.SetStateAction<boolean>>;
setMergeError: React.Dispatch<React.SetStateAction<string>>;
};

export async function deprecatedLocalRecipeNameMerge(deps: DeprecatedLocalRecipeNameMergeDeps, 
  category: RecipeNameMergeCategory,
  sourcesArg?: string[],
  targetArg?: string,
): Promise<boolean> {
  const { buildSyncPayload, cycleCountQc, mergeSources, mergeTarget, noteChange, pushTodayCanonical, refreshAfterMerge, resetMergeForm, serverMixNames, setMergeBusy, setMergeError } = deps;
  const sourcesAll = sourcesArg ?? mergeSources;
  const tgt = targetArg ?? mergeTarget;
  // Guardrail: mergeable mix sources are real (server) mix names OR stale
  // references (names in NO pool — leftover picks the merge cleans up).
  // Factory MIX_SEED names stay excluded: they'd just be re-seeded locally.
  const mixSeedCi = new Set(MIX_SEED.mixRecipeNames.map((n) => n.trim().toLowerCase()));
  const rawSources = category === "mixes"
    ? sourcesAll.filter(
        (s) => serverMixNames.includes(s) || !mixSeedCi.has(s.trim().toLowerCase()),
      )
    : sourcesAll;
  const map = buildMergeMap(rawSources, tgt);
  if (Object.keys(map).length === 0) {
    setMergeError("Pick at least one source and a different target.");
    return false;
  }
  setMergeBusy(true);
  setMergeError("");
  const before = captureMasterDataSnapshot();
  try {
    // Rewrite every localStorage surface, then refresh React state in place so
    // the merged data shows immediately and the sync push carries it.
    const affectedRunIds = applyRecipeNameMerge(category, map);
    // Record each confirmed source→target as a factory-wide AI correction
    // (recipe domain) so every AI feature knows the old recipe name maps to
    // the new one. Best-effort, fire-and-forget.
    void saveAiCorrections(
      Object.keys(map)
        .filter((src) => src.trim() && src.trim().toLowerCase() !== tgt.trim().toLowerCase())
        .map((src) => ({ domain: "recipe", fromText: src, toText: tgt })),
    );
    // Persist the confirmed merge as learned aliases scoped to this recipe-
    // name category so it feeds the AI suggester and "previously merged"
    // list for this tab's own pool only.
    void saveConfirmedMergeAliasesBestEffort(Object.keys(map), tgt, category);
    // Advance the edit stamp on every run the merge re-pointed, so the push
    // below strictly wins the per-run lost-update guard on the server and every
    // peer. Without this, a stale remote payload carrying the pre-merge recipe
    // name at an equal/older stamp (common for unedited/imported runs at ts 0)
    // could overwrite the merged selection on the next sync pull.
    if (affectedRunIds.length > 0) {
      const stamp = Date.now();
      const upd = loadRunValuesUpdated();
      for (const id of affectedRunIds) upd[id] = stamp;
      saveRunValuesUpdated(upd);
    }
    refreshAfterMerge();
    // Push the merged payload (with its deletion tombstones) immediately so an
    // incoming sync-pull's additive union can't re-add the merged-away names.
    try {
      await pushTodayCanonical(buildSyncPayload(loadDayState()));
    } catch {
      // Non-fatal: tombstones are persisted locally.
    }
    // Dough / sauce / cheese / mix recipes are server-backed factory master-
    // data (NOT in day-state sync), and the merge picker's universe is derived
    // from those live server pools. Rewriting only localStorage above lets a
    // react-query refetch immediately resurrect the merged-away source names,
    // so delete the source recipes from the correct server pool by name (the
    // target recipe wins and is kept). Best-effort + manager-gated, mirroring
    // how handleApplyBrandFlavorMerge re-points these same pools.
    // The surviving recipe's brand (when its pool row is found below) scopes
    // the learned import alias — captured here, used after the cleanup block.
    let aliasBrandCtx: string | undefined;
    try {
      const tgtLc = tgt.trim().toLowerCase();
      const sourceNamesLc = new Set(
        Object.keys(map)
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s && s !== tgtLc),
      );
      if (sourceNamesLc.size > 0) {
        // Before deleting the merged-away recipes, backfill the TARGET's
        // blank/zero/missing fields from them (blank-fill-only — real data
        // already on the target always wins). Without this, merging a real
        // recipe into a spec-import stub silently deleted the real batch
        // data from the factory-wide pool. The enriched target is SAVED
        // first; only then are the sources deleted, so a failed save keeps
        // the sources (and their data) alive.
        if (category === "cheese") {
          const pool = await fetchCheeseRecipes();
          let targetRow = pool.find((r) => r.name.trim().toLowerCase() === tgtLc);
          let sourceRows = pool.filter((r) =>
            sourceNamesLc.has(r.name.trim().toLowerCase()),
          );
          // The picked target has NO pool row (a typed/renamed name):
          // promote the richest source by RENAMING it to the target (the
          // pool upsert is id-keyed, so keeping the id renames in place).
          // Without this, deleting the sources below destroyed the only
          // copies of the recipe data — the merged recipe vanished.
          if (!targetRow && sourceRows.length > 0) {
            const best = [...sourceRows].sort(
              (a, b) => (b.components?.length ?? 0) - (a.components?.length ?? 0),
            )[0];
            targetRow = { ...best, name: tgt.trim() };
            sourceRows = sourceRows.filter((r) => r.id !== best.id);
            await saveCheeseRecipes([targetRow]);
          }
          aliasBrandCtx = targetRow?.brand?.trim() || undefined;
          if (targetRow && sourceRows.length > 0) {
            const enriched = backfillCheeseRecipeFromMergedSources(targetRow, sourceRows);
            if (enriched) await saveCheeseRecipes([enriched]);
          }
          // Fan the target's current rows out to every profile whose app{n}
          // slot was just re-pointed to the target by applyRecipeNameMerge.
          // The name fields were already rewritten; without this the profiles
          // keep the old recipe's ingredient rows under the new name.
          if (targetRow) {
            const tRows = normalizeRecipeRowsForCompare(targetRow.components);
            if (tRows.length > 0) refreshCheeseOrMixProfileRows(tgt, tRows);
          }
          const ids = sourceRows.map((r) => r.id);
          if (ids.length > 0) {
            setMasterDataSlice(cycleCountQc, "cheeseRecipes", await deleteCheeseRecipes(ids));
          } else if (targetRow) {
            void invalidateMasterDataSlice(cycleCountQc, "cheeseRecipes");
          }
        } else if (category === "mixes") {
          const pool = await fetchMixes();
          let targetRow = pool.find((m) => m.name.trim().toLowerCase() === tgtLc);
          let sourceRows = pool.filter((m) =>
            sourceNamesLc.has(m.name.trim().toLowerCase()),
          );
          // No pool row for the target name: rename the richest source to
          // the target instead of deleting every copy of the data (see the
          // cheese branch above).
          if (!targetRow && sourceRows.length > 0) {
            const best = [...sourceRows].sort(
              (a, b) => (b.components?.length ?? 0) - (a.components?.length ?? 0),
            )[0];
            targetRow = { ...best, name: tgt.trim() };
            sourceRows = sourceRows.filter((m) => m.id !== best.id);
            await saveMixes([targetRow]);
          }
          aliasBrandCtx = targetRow?.brand?.trim() || undefined;
          if (targetRow && sourceRows.length > 0) {
            const enriched = backfillMixFromMergedSources(targetRow, sourceRows);
            if (enriched) await saveMixes([enriched]);
          }
          // Fan the target mix's rows to profiles (same reason as cheese above).
          if (targetRow) {
            const tRows = normalizeRecipeRowsForCompare(targetRow.components);
            if (tRows.length > 0) refreshCheeseOrMixProfileRows(tgt, tRows);
          }
          const ids = sourceRows.map((m) => m.id);
          if (ids.length > 0) {
            setMasterDataSlice(cycleCountQc, "mixes", await deleteMixes(ids));
          } else if (targetRow) {
            void invalidateMasterDataSlice(cycleCountQc, "mixes");
          }
        } else {
          // dough | sauce — their own named-recipe pools.
          const pool = await fetchNamedRecipes(category);
          let targetRow = pool.find((r) => r.name.trim().toLowerCase() === tgtLc);
          let sourceRows = pool.filter((r) =>
            sourceNamesLc.has(r.name.trim().toLowerCase()),
          );
          // No pool row for the target name: rename the richest source to
          // the target instead of deleting every copy of the data (see the
          // cheese branch above).
          if (!targetRow && sourceRows.length > 0) {
            const best = [...sourceRows].sort(
              (a, b) => (b.components?.length ?? 0) - (a.components?.length ?? 0),
            )[0];
            targetRow = { ...best, name: tgt.trim() };
            sourceRows = sourceRows.filter((r) => r.id !== best.id);
            await saveNamedRecipes(category, [targetRow]);
          }
          if (targetRow && sourceRows.length > 0) {
            const enriched = backfillNamedRecipeFromMergedSources(targetRow, sourceRows);
            if (enriched) await saveNamedRecipes(category, [enriched]);
          }
          // Fan the target recipe's rows to every profile that now references
          // it. applyNamedPoolChange's diff path won't fire here because the
          // TARGET recipe's rows didn't change in the pool — only a source was
          // deleted. Without this, profiles keep the old source's rows under
          // the target name until the server recipe itself changes.
          if (targetRow) {
            const tRows = normalizeRecipeRowsForCompare(targetRow.components);
            if (tRows.length > 0) {
              refreshProfilesFromNamedRecipes(category as "dough" | "sauce", [
                { name: tgt, rows: tRows },
              ]);
            }
          }
          const ids = sourceRows.map((r) => r.id);
          if (ids.length > 0) {
            setMasterDataSlice(
              cycleCountQc,
              category === "dough" ? "doughRecipes" : "sauceRecipes",
              await deleteNamedRecipes(category, ids),
            );
          } else if (targetRow) {
            void invalidateMasterDataSlice(
              cycleCountQc,
              category === "dough" ? "doughRecipes" : "sauceRecipes",
            );
          }
        }
      }
    } catch {
      // Non-fatal: the local merge already succeeded; server pool cleanup is
      // best-effort (the delete endpoints are manager-gated).
    }
    // Learn spec-import aliases (old name → survivor) so a RE-IMPORT of the
    // original workbook maps onto the merged recipe instead of resurrecting
    // it — the importers canonicalize through the SpecImportAlias store, not
    // the merge-suggester aliases saved above. Mixes/cheese use the shared
    // "appType" blend namespace (brand-scoped + context-free); dough/sauce
    // use "recipeName" with the kind in context. Fire-and-forget like the
    // brand/flavor merge path — a failure never blocks the merge.
    void learnRecipeNameChangeAliases(category, Object.keys(map), tgt, aliasBrandCtx).catch(
      () => {},
    );
    resetMergeForm();
    const label =
      category === "mixes" ? "mix" : category === "sauce" ? "sauce" : category;
    noteChange(
      "merge",
      `Merged ${label} recipe ${Object.keys(map).map((s) => `"${s}"`).join(", ")} into "${tgt.trim()}"`,
      before,
    );
    setMergeBusy(false);
    return true;
  } catch (e) {
    setMergeBusy(false);
    setMergeError(e instanceof Error ? e.message : "Merge failed. Please try again.");
    return false;
  }
}

export type HandleCheeseImportConfirmDeps = {
canImportPremixOrCheese: boolean;
cheeseImportOperationRef: React.RefObject<string | null>;
cheeseImportPrepared: CheeseImportPrepared | null;
cycleCountQc: QueryClient;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
noteChange: (type: MasterDataChangeType, description: string, before: Record<string, string>) => void;
propagateCheeseRecipeUpdates: (updatedRecipes: CheeseRecipe[]) => Promise<void>;
setCheeseImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setCheeseImportError: React.Dispatch<React.SetStateAction<string | null>>;
setCheeseImportPrepared: React.Dispatch<React.SetStateAction<CheeseImportPrepared | null>>;
setSheetListSignal: React.Dispatch<React.SetStateAction<number>>;
setShowCheeseImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handleCheeseImportConfirm(deps: HandleCheeseImportConfirmDeps, 
  recipesToApply: CheeseRecipe[],
  newAliases: SpecImportAlias[],
  recipesToRemove: string[] = [],
  destructiveChangesAcknowledged = false,
) {
  const { canImportPremixOrCheese, cheeseImportOperationRef, cheeseImportPrepared, cycleCountQc, mixedImportQueue, noteChange, propagateCheeseRecipeUpdates, setCheeseImportApplying, setCheeseImportError, setCheeseImportPrepared, setSheetListSignal, setShowCheeseImport } = deps;
  if (!cheeseImportPrepared) return;
  if (!canImportPremixOrCheese) {
    toast({
      title: "Inventory access required",
      description: "Importing cheese recipes changes shared inventory master data.",
      variant: "destructive",
    });
    return;
  }
  const destructive = recipesToRemove.length > 0 || recipesToApply.some((recipe) =>
    cheeseImportPrepared.candidates.some((candidate) =>
      candidate.status === "update" && candidate.recipe.id === recipe.id,
    ),
  );
  if (destructive && !destructiveChangesAcknowledged) {
    toast({ title: "Review required", description: "Confirm the shared cheese recipe changes before applying this import.", variant: "destructive" });
    return;
  }
  setCheeseImportApplying(true);
  const commitStartedAt = typeof performance === "undefined" ? null : performance.now();
  const importRollbackBefore = captureMasterDataSnapshot();
  const operationId = cheeseImportOperationRef.current ?? createImportOperationId();
  cheeseImportOperationRef.current = operationId;
  try {
    const result = await (await loadWorkbookWorkflow()).cheeseImport.commitCheeseImport(
      cheeseImportPrepared,
      recipesToApply,
      newAliases,
      recipesToRemove,
      operationId,
    );
    if (commitStartedAt !== null && typeof performance !== "undefined")
      recordPerformance("import-cheese-commit", performance.now() - commitStartedAt, "api");
    noteChange(
      "merge",
      cheeseImportPrepared.auditApproval
        ? `${cheeseImportPrepared.auditApproval.auditId}: ${cheeseImportPrepared.auditApproval.approvedLinks.length} approved cheese links`
        : `Cheese recipe import: ${(cheeseImportPrepared.sourceNames ?? []).join(", ") || "workbook"}`,
      importRollbackBefore,
    );
    if (!operationId) void recordImportHistory({
      operationId,
      importType: "cheese",
      sourceKey: deriveSourceKey(cheeseImportPrepared.sourceNames ?? []),
      sourceLabel: (cheeseImportPrepared.sourceNames ?? []).join(", ") || "Cheese recipe sheet",
      customerScope: [...new Set(recipesToApply.map((r) => r.brand).filter(Boolean))].join(", "),
      status: result.warning || recipesToRemove.length > 0 || cheeseImportPrepared.note?.includes("could not be read") ? "partial" : "complete",
      summary: {
        phases: { parse: "deterministic parse", linking: "reviewed recipe links", commit: "committed recipe pool" },
        source: {
          recipes: cheeseImportPrepared.candidates.length,
          ingredientRows: cheeseImportPrepared.recipes.reduce((n, r) => n + (r.components?.length ?? 0), 0),
        },
        landed: { recipes: result.count, removed: recipesToRemove.length },
        components: { ingredientRows: recipesToApply.reduce((n, r) => n + (r.components?.length ?? 0), 0) },
        links: {
          recipes: cheeseImportPrepared.auditApproval?.approvedLinks.length
            ?? recipesToApply.length - result.count,
        },
        mismatches: recipesToApply.length !== result.count ? [`${recipesToApply.length - result.count} reviewed cheese recipe(s) were not landed.`] : [],
        counts: { parsed: cheeseImportPrepared.candidates.length, updated: result.count, removed: recipesToRemove.length },
        ...(cheeseImportPrepared.auditApproval
          ? {
              warnings: [
                `Held separately: ${cheeseImportPrepared.auditApproval.held.sourceName} (${cheeseImportPrepared.auditApproval.held.reason})`,
                `Before/undo evidence: ${cheeseImportPrepared.auditApproval.evidence.snapshotSha256}`,
              ],
              changes: [
                ...cheeseImportPrepared.auditApproval.approvedLinks.map((link) => ({
                  kind: "approved-cheese-link",
                  entity: link.targetId,
                  message: `${link.brand}: ${link.sourceName} → ${link.targetName}`,
                })),
                {
                  kind: "held-formula-conflict",
                  entity: cheeseImportPrepared.auditApproval.held.sourceId,
                  message: cheeseImportPrepared.auditApproval.held.reason,
                },
                {
                  kind: "audit-evidence",
                  entity: cheeseImportPrepared.auditApproval.auditId,
                  message: `audit=${cheeseImportPrepared.auditApproval.evidence.auditSha256}; comparison=${cheeseImportPrepared.auditApproval.evidence.comparisonSha256}; snapshot=${cheeseImportPrepared.auditApproval.evidence.snapshotSha256}`,
                },
              ],
            }
          : {
              changes: newAliases
                .filter((alias) => alias.externalName.trim() && alias.canonicalName.trim() && alias.externalName.trim().toLowerCase() !== alias.canonicalName.trim().toLowerCase())
                .map((alias) => ({
                  kind: "approved-name-match",
                  entity: alias.kind,
                  message: `Manager-approved mapping: "${alias.externalName.trim()}" → "${alias.canonicalName.trim()}".`,
                })),
            }),
        followUp: [
          ...(result.warning ? ["The retained source could not be saved; retry the reviewed import before relying on repair history."] : []),
          ...(cheeseImportPrepared.note?.includes("could not be read")
            ? ["Review the skipped source files and retry them before relying on this import."]
            : []),
        ],
        snapshotId: result.snapshotId ?? null,
      },
    }).catch(() => {});
    // Refresh the shared cheese-recipes query so imported recipes appear
    // immediately in the manager list and the run "Cheese" pickers.
    void invalidateMasterDataSlice(cycleCountQc, "cheeseRecipes");
    setSheetListSignal((c) => c + 1);
    mixedImportQueue.outcome("cheese", result.warning || cheeseImportPrepared.note?.includes("could not be read") ? "partial" : "applied",
      result.warning || "Server confirmed this import. Guarded Undo remains in Import history.");
    setShowCheeseImport(false);
    setCheeseImportPrepared(null);
    toast({
      title: result.warning ? "Cheese recipes imported with a warning" : "Cheese recipes imported",
      description: result.warning
        ? `${result.count} cheese recipe${result.count === 1 ? "" : "s"} saved. ${result.warning}`
        : `${result.count} cheese recipe${result.count === 1 ? "" : "s"} saved.`,
      ...(result.warning ? { variant: "destructive" as const } : {}),
    });
    // Fan updated per-batch lbs into all profiles that reference the changed
    // recipes by name, and refresh pending runs + the open form.
    void propagateCheeseRecipeUpdates(result.saved);
  } catch (err) {
    if (err instanceof ImportReviewCancelledError) return;
    void recordImportHistory({
      importType: "cheese",
      sourceKey: deriveSourceKey(cheeseImportPrepared?.sourceNames ?? []),
      sourceLabel: (cheeseImportPrepared?.sourceNames ?? []).join(", ") || "Cheese recipe sheet",
      status: "failed",
      summary: {
        phases: { parse: "completed", linking: "completed", commit: "not completed" },
        warnings: [err instanceof Error ? err.message : "Import failed while saving."],
        followUp: ["Retry the import from its reviewed source; no automatic rollback was performed."],
      },
    }).catch(() => {});
    setCheeseImportError(
      err instanceof Error ? err.message : "Import failed while saving. Please try again.",
    );
  } finally {
    setCheeseImportApplying(false);
  }
}

export type SaveScheduledDayDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
consumeCanonicalSyncWriteResponse: (res: Response, applyToLiveDay: boolean, shouldConsume?: () => boolean) => Promise<{ body: unknown; stale: boolean; recoverableConflict: boolean; }>;
currentRunId: string;
dayStateRef: React.RefObject<DayState>;
fetchSchedulePayload: (date: string) => Promise<{ payload: SyncPayload | null; available: boolean; snapshotId?: string; revision?: number; }>;
form: UseFormReturn<FormValues>;
lastFormRunIdRef: React.MutableRefObject<string>;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
resetFieldArrays: (vals: FormValues) => void;
scheduleEditorBreaks: DayBreaks;
scheduleEditorBaselineLoading: boolean;
scheduleEditorLoadedRunsRef: React.RefObject<RunMeta[]>;
scheduleEditorDate: string;
scheduleEditorSaveBaselineRef: React.RefObject<{ date: string; runs: RunMeta[] } | null>;
scheduleEditorRuns: { id: string; brand: string; flavor: string; casesNeeded: number; }[];
scheduleEditorRunValues: Record<string, FormValues>;
setDayState: React.Dispatch<React.SetStateAction<DayState>>;
setScheduleAdvancedRunId: React.Dispatch<React.SetStateAction<string | null>>;
setScheduledDays: React.Dispatch<React.SetStateAction<ScheduledDay[]>>;
setScheduleError: React.Dispatch<React.SetStateAction<string | null>>;
setScheduleSaving: React.Dispatch<React.SetStateAction<boolean>>;
setScheduleView: React.Dispatch<React.SetStateAction<"list" | "editor" | "advanced">>;
};

export async function saveScheduledDay(deps: SaveScheduledDayDeps) {
  const { buildSyncPayload, consumeCanonicalSyncWriteResponse, currentRunId, dayStateRef, fetchSchedulePayload, form, lastFormRunIdRef, pushTodayCanonical, resetFieldArrays, scheduleEditorBaselineLoading, scheduleEditorLoadedRunsRef, scheduleEditorSaveBaselineRef, scheduleEditorBreaks, scheduleEditorDate, scheduleEditorRuns, scheduleEditorRunValues, setDayState, setScheduleAdvancedRunId, setScheduledDays, setScheduleError, setScheduleSaving, setScheduleView } = deps;
  if (!scheduleEditorDate) return;
  setScheduleError(null);
  const saveBaseline = scheduleEditorSaveBaselineRef.current;
  if (scheduleEditorBaselineLoading) {
    setScheduleError("The selected date is still loading. Wait a moment, then save again.");
    return;
  }
  if (!saveBaseline || saveBaseline.date !== scheduleEditorDate) {
    setScheduleError("Couldn't verify the selected date's current run list. Re-select the date before saving.");
    return;
  }
  const invalidBreak = scheduleEditorBreaks.find((item) => item.enabled && (
    item.mode === "after-run"
      ? !item.runId || !scheduleEditorRuns.some((run) => run.id === item.runId)
      : !isValidLocalTime(item.atTime)
  ));
  if (invalidBreak) {
    setScheduleError(`Break ${invalidBreak.slot} needs a valid run or local clock time before the schedule can be saved.`);
    return;
  }
  const unreadyRun = findFirstUnreadyScheduledRun(scheduleEditorRuns, (run) => {
    const stored = scheduleEditorRunValues[run.id];
    const profile = run.brand ? loadProfile(run.brand, run.flavor) : null;
    const base: FormValues = stored ?? profile ?? DEFAULT_VALUES;
    return backfillFromProfile(
      { ...base, casesNeeded: run.casesNeeded },
      run.brand,
      run.flavor,
    );
  });
  if (unreadyRun) {
    const label = [unreadyRun.brand, unreadyRun.flavor].filter(Boolean).join(" — ")
      || "this run";
    setScheduleAdvancedRunId(unreadyRun.id);
    setScheduleView("advanced");
    setScheduleError(
      `${label} requests cases but has no Pizzas Per Case value. Enter it below before saving the schedule.`,
    );
    return;
  }
  setScheduleSaving(true);
  // TODAY: apply the edits through the LIVE day-state path, never a raw PUT.
  // A raw PUT for today loses silently: it carries no runValuesUpdatedAt
  // stamps (the server's per-run LWW keeps every stored stamped value), no
  // run tombstones (the additive union resurrects removed runs), and it never
  // touches this tab's in-memory day — so the next push (e.g. Start Run)
  // visibly "reverts" everything to the original schedule.
  if (scheduleEditorDate === todayStr()) {
    try {
      const now = Date.now();
      const freshestDayState = dayStateRef.current;
      const reconciliation = reconcileLiveScheduleSave(
        scheduleEditorLoadedRunsRef.current,
        scheduleEditorRuns,
        freshestDayState.runs,
      );
      if (!reconciliation.ok) {
        setScheduleError("Today's schedule must keep at least one run.");
        setScheduleSaving(false);
        return;
      }
      const newRuns = reconciliation.runs;
      for (const runId of reconciliation.removedRunIds) {
        tombstoneDeleted("runs", runId);
      }
      // Persist values with a fresh edit stamp ONLY when they actually
      // changed, so untouched runs don't gratuitously win the LWW merge.
      let currentValsChanged = false;
      for (const r of scheduleEditorRuns) {
        const stored = scheduleEditorRunValues[r.id];
        const profile = r.brand ? loadProfile(r.brand, r.flavor) : null;
        const base: FormValues = stored ?? profile ?? DEFAULT_VALUES;
        const v = backfillFromProfile({ ...base, casesNeeded: r.casesNeeded }, r.brand, r.flavor);
        if (!deepEqual(v, loadRunValues(r.id))) {
          saveRunValues(r.id, v);
          markRunValuesUpdated(r.id, now);
          if (r.id === currentRunId) currentValsChanged = true;
        }
      }
      const prevCurId = freshestDayState.runs[freshestDayState.currentIndex]?.id;
      const newIndex = Math.max(0, newRuns.findIndex(r => r.id === prevCurId));
      const newDs = { ...freshestDayState, runs: newRuns, currentIndex: newIndex, breaks: normalizeDayBreaks(scheduleEditorBreaks), breaksUpdatedAt: now };
      setDayState(newDs);
      saveDayState(newDs);
      // Re-load the form if the current run's stored values changed (or the
      // current run itself was removed), so the live form can't autosave the
      // pre-edit values back over the schedule changes.
      if (currentValsChanged || newRuns[newIndex].id !== prevCurId) {
        const curVals = loadRunValues(newRuns[newIndex].id);
        lastFormRunIdRef.current = newRuns[newIndex].id;
        form.reset(curVals);
        resetFieldArrays(curVals);
      }
      const response = await pushTodayCanonical(buildSyncPayload(newDs));
      if (!response.ok) throw new Error(`schedule sync write failed: ${response.status}`);
      setScheduleView("list");
    } catch {
      setScheduleError("Couldn't save — check your connection and try again.");
    }
    setScheduleSaving(false);
    return;
  }
  try {
    const scheduleBase = await fetchSchedulePayload(scheduleEditorDate);
    if (!scheduleBase.available || !scheduleBase.snapshotId) {
      setScheduleError("Couldn't load the latest plan before saving. Check your connection and try again.");
      setScheduleSaving(false);
      return;
    }
    const latestRuns = scheduleBase.payload?.dayState?.runs;
    if (scheduleRunListChangedForDate(saveBaseline, scheduleEditorDate, latestRuns)) {
      setScheduleError("The saved run list changed while this editor was open. Reopen the day before saving.");
      setScheduleSaving(false);
      return;
    }
    const runs: RunMeta[] = scheduleEditorRuns.map(r => ({ id: r.id, brand: r.brand, flavor: r.flavor }));
    const runValues: Record<string, FormValues> = {};
    for (const r of scheduleEditorRuns) {
      // Merge in priority: editor-set values > saved profile > defaults
      const stored = scheduleEditorRunValues[r.id];
      const profile = r.brand ? loadProfile(r.brand, r.flavor) : null;
      const base: FormValues = stored ?? profile ?? DEFAULT_VALUES;
      // Stored editor values are a snapshot — if their sauce is blank but the
      // profile has one now, carry the profile's sauce (blank-fill only).
      runValues[r.id] = backfillFromProfile({ ...base, casesNeeded: r.casesNeeded }, r.brand, r.flavor);
    }
    const payload: SyncPayload = {
      syncVersion: 1,
      completeness: "complete",
      baseSnapshotId: scheduleBase.snapshotId,
      dayState: { runs, date: scheduleEditorDate, resetAt: writeDayResetAt(scheduleEditorDate, todayStr(), undefined, dayStateRef.current.resetAt, Date.now()), breaks: normalizeDayBreaks(scheduleEditorBreaks), breaksUpdatedAt: Date.now() },
      runValues,
      brands: loadList(BRANDS_KEY, []).filter(b => !STALE_BRANDS.includes(b)),
      brandFlavors: loadBrandFlavors(),
      deletedItems: loadDeletedItems(),
      deletedStamps: loadDeletedStamps(),
      undeletedStamps: loadUndeletedStamps(),
    };
    const res = await fetch(`/api/sync/${scheduleEditorDate}?today=${todayStr()}&epoch=${getStoredResetEpoch()}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload }),
    });
    const { stale } = await consumeCanonicalSyncWriteResponse(
      res,
      scheduleEditorDate === todayStr(),
    );
    if (res.ok && !stale) {
      fetch(`/api/sync/scheduled?include=runs&today=${todayStr()}`).then(r => r.json()).then(d => setScheduledDays(normalizeScheduledDays(d))).catch(() => {});
      setScheduleView("list");
    } else if (!res.ok) {
      setScheduleError(res.status === 401 ? "Session expired — please sign in again and re-save." : `Couldn't save (server error ${res.status}) — check your connection and try again.`);
    }
  } catch {
    setScheduleError("Couldn't save — check your connection and try again.");
  }
  setScheduleSaving(false);
}

export type HandlePremixImportConfirmDeps = {
canImportPremixOrCheese: boolean;
cycleCountQc: QueryClient;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
premixImportOperationRef: React.RefObject<string | null>;
premixImportPrepared: PremixImportPrepared | null;
setPremixImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setPremixImportError: React.Dispatch<React.SetStateAction<string | null>>;
setPremixImportPrepared: React.Dispatch<React.SetStateAction<PremixImportPrepared | null>>;
setSheetListSignal: React.Dispatch<React.SetStateAction<number>>;
setShowPremixImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handlePremixImportConfirm(deps: HandlePremixImportConfirmDeps, 
  mixesToApply: Mix[],
  freezerPulls: PremixFreezerPull[],
  newAliases: SpecImportAlias[],
  mixesToRemove: string[] = [],
  destructiveChangesAcknowledged = false,
) {
  const { canImportPremixOrCheese, cycleCountQc, mixedImportQueue, premixImportOperationRef, premixImportPrepared, setPremixImportApplying, setPremixImportError, setPremixImportPrepared, setSheetListSignal, setShowPremixImport } = deps;
  if (!premixImportPrepared) return;
  if (!canImportPremixOrCheese) {
    toast({
      title: "Inventory access required",
      description: "Importing premix sheets changes shared mix and freezer-pull settings.",
      variant: "destructive",
    });
    return;
  }
  const destructive = mixesToRemove.length > 0 || mixesToApply.some((mix) =>
    premixImportPrepared.existingMixes.some((current) =>
      current.id === mix.id && JSON.stringify(current.components ?? []) !== JSON.stringify(mix.components ?? []),
    ),
  );
  if (destructive && !destructiveChangesAcknowledged) {
    toast({ title: "Review required", description: "Confirm the shared mix formula changes before applying this import.", variant: "destructive" });
    return;
  }
  setPremixImportApplying(true);
  const commitStartedAt = typeof performance === "undefined" ? null : performance.now();
  const operationId = premixImportOperationRef.current ?? createImportOperationId();
  premixImportOperationRef.current = operationId;
  try {
    const result = await (await loadWorkbookWorkflow()).premixImport.commitPremixImport(
      premixImportPrepared,
      mixesToApply,
      freezerPulls,
      newAliases,
      mixesToRemove,
      operationId,
    );
    if (commitStartedAt !== null && typeof performance !== "undefined")
      recordPerformance("import-premix-commit", performance.now() - commitStartedAt, "api");
    if (!operationId) void recordImportHistory({
      operationId,
      importType: "premix",
      sourceKey: deriveSourceKey(premixImportPrepared.sourceNames ?? []),
      sourceLabel: (premixImportPrepared.sourceNames ?? []).join(", ") || "Premix sheet",
      customerScope: [...new Set(mixesToApply.map((m) => m.brand).filter(Boolean))].join(", "),
      status: result.warning || premixImportPrepared.note ? "partial" : "complete",
      summary: {
        phases: { parse: premixImportPrepared.note?.includes("reused") ? "reused saved parse" : "deterministic parse", linking: "deterministic linking", commit: "committed changes" },
        counts: { created: mixesToApply.filter((m) => !m.id || m.id.startsWith("import-")).length, updated: mixesToApply.length, removed: mixesToRemove.length, skipped: (premixImportPrepared.candidates?.length ?? 0) - mixesToApply.length },
        source: {
          mixes: premixImportPrepared.candidates.length,
          ingredientRows: premixImportPrepared.candidates.reduce((n, c) => n + (c.mix.components?.length ?? 0), 0),
        },
        landed: {
          mixes: mixesToApply.length,
          removed: mixesToRemove.length,
          freezerPulls: result.freezerPullCount,
        },
        components: {
          ingredientRows: mixesToApply.reduce((n, m) => n + (m.components?.length ?? 0), 0),
        },
        links: { redirectedMixes: mixesToApply.filter((m) => m.id && !m.id.startsWith("import-")).length },
        mismatches: [
          ...(premixImportPrepared.candidates.length !== mixesToApply.length
            ? [`${premixImportPrepared.candidates.length - mixesToApply.length} parsed mix(es) were not landed.`] : []),
          ...(result.warning ? [result.warning] : []),
        ],
        warnings: [premixImportPrepared.note ?? "", result.warning ?? ""].filter(Boolean),
        skipped: premixImportPrepared.candidates.filter((c) => !mixesToApply.some((m) => m.id === c.mix.id)).map((c) => c.mix.name),
        changes: newAliases
          .filter((alias) => alias.externalName.trim() && alias.canonicalName.trim() && alias.externalName.trim().toLowerCase() !== alias.canonicalName.trim().toLowerCase())
          .map((alias) => ({
            kind: "approved-name-match",
            entity: alias.kind,
            message: `Manager-approved mapping: "${alias.externalName.trim()}" → "${alias.canonicalName.trim()}".`,
          })),
        followUp: [
          ...(result.warning ? ["Open Freezer Pull settings and save the missing reminders."] : []),
          ...(premixImportPrepared.note?.includes("could not be read") ? ["Reopen the saved review and resolve or retry the skipped source files."] : []),
        ],
        snapshotId: result.snapshotId ?? null,
      },
    }).catch(() => {});
    premixImportOperationRef.current = null;
    // Refresh the shared mixes query so imported mixes appear immediately in
    // the Mixes view and feed the make-day plan without waiting for polling.
    void invalidateMasterDataSlice(cycleCountQc, "mixes");
    // Refresh the Mix Monitoring saved-sheet lists so the just-saved premix
    // sheet snapshot shows up immediately.
    setSheetListSignal((c) => c + 1);
    mixedImportQueue.outcome("premix", result.warning || premixImportPrepared.note ? "partial" : "applied",
      result.warning || "Server confirmed this import. Guarded Undo remains in Import history.");
    setShowPremixImport(false);
    setPremixImportPrepared(null);
    const parts = [
      `${mixesToApply.length} mix${mixesToApply.length === 1 ? "" : "es"} saved.`,
    ];
    if (result.freezerPullCount > 0) {
      parts.push(
        `Freezer-pull reminder${result.freezerPullCount === 1 ? "" : "s"} set for ${result.freezerPullCount} ingredient${result.freezerPullCount === 1 ? "" : "s"}.`,
      );
    }
    toast({
      title: "Premix sheet imported",
      description: parts.join(" "),
    });
    if (result.warning) {
      toast({
        title: "Freezer-pull reminders not saved",
        description: result.warning,
        variant: "destructive",
      });
    }
  } catch (err) {
    if (err instanceof ImportReviewCancelledError) return;
    void recordImportHistory({
      importType: "premix",
      sourceKey: deriveSourceKey(premixImportPrepared?.sourceNames ?? []),
      sourceLabel: (premixImportPrepared?.sourceNames ?? []).join(", ") || "Premix sheet",
      status: "failed",
      summary: {
        phases: { parse: "completed", linking: "completed", commit: "not completed" },
        warnings: [err instanceof Error ? err.message : "Import failed while saving."],
        followUp: ["Retry the import; no rollback is implied by this record."],
      },
    }).catch(() => {});
    setPremixImportError(
      err instanceof Error ? err.message : "Import failed while saving. Please try again.",
    );
  } finally {
    setPremixImportApplying(false);
  }
}

export type HandleSetupProfileSavedDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
dayStateRef: React.RefObject<DayState>;
form: UseFormReturn<FormValues>;
lastFormRunIdRef: React.MutableRefObject<string>;
learnedBatchWeightsRef: React.RefObject<Map<string, number>>;
persistOpenPendingRunSnapshotUpdates: (updates: Record<string, unknown>, options?: { pushCanonicalIfUnchanged?: boolean; expectedRunId?: string; }) => Promise<void>;
propagateProfileToPendingRuns: (brand: string, flavor: string) => Promise<void>;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
queueBatchWeightChanges: (entries: { name: string; lbs: number; }[], refreshBeforeWrite?: boolean) => Promise<void>;
resetFieldArrays: (vals: FormValues) => void;
screenMode: string | null;
setDayState: React.Dispatch<React.SetStateAction<DayState>>;
setDoughSubTab: React.Dispatch<React.SetStateAction<"dough" | "crusts">>;
sharedRecipeRefreshGenerationRef: React.RefObject<number>;
};

export async function handleSetupProfileSaved(deps: HandleSetupProfileSavedDeps, 
  brand: string,
  flavor: string,
  savedValues?: FormValues,
  sharedRefreshGeneration?: number,
) {
  const { buildSyncPayload, dayStateRef, form, lastFormRunIdRef, learnedBatchWeightsRef, persistOpenPendingRunSnapshotUpdates, propagateProfileToPendingRuns, pushTodayCanonical, queueBatchWeightChanges, resetFieldArrays, screenMode, setDayState, setDoughSubTab, sharedRecipeRefreshGenerationRef } = deps;
  if (screenMode !== null) return;
  const formAtRefreshStart = savedValues ? undefined : structuredClone(form.getValues());
  // Capture the selected run before any profile queue/bootstrap work. Both
  // pending runs are eligible for shared recipe refresh, so checking only
  // eligibility after an await can apply the old run's refresh to whichever
  // pending run the operator selected in the meantime.
  const originatingRunId =
    dayStateRef.current?.runs[dayStateRef.current.currentIndex]?.id;
  // Boot reconciliation is best-effort background work. If an acknowledged
  // manager save arrived after it started, abandon the stale pass before it
  // can flush or fan out old profile rows.
  if (
    sharedRefreshGeneration !== undefined &&
    sharedRefreshGeneration !== sharedRecipeRefreshGenerationRef.current
  ) {
    return;
  }
  // SetupProfileEditor calls this only after saveProfileAndWaitForServer
  // receives an exact server acknowledgement. Publish only the values from
  // that acknowledged save, never a stale open-run form.
  if (savedValues) {
    const entries = collectBatchWeightCandidatesFromProfile(
      savedValues as unknown as Record<string, unknown>,
      learnedBatchWeightsRef.current,
      DEFAULT_PEP_TYPES,
    );
    await queueBatchWeightChanges(entries);
  }
  // A shared-recipe edit first rewrites linked profiles locally and queues
  // those profile writes. Do not publish pending-run snapshots until the
  // profile server has acknowledged the same values; otherwise a slow
  // profile POST can race the run sync and leave the canonical run pointing
  // at the previous profile snapshot.
  try {
    await flushProfileQueueStrict();
  } catch {
    // Keep the local edit and queued profile operation intact. A different
    // queued profile write can fail independently during a transient pool
    // checkout timeout; do not strand the dependent pending-run refresh.
  }
  if (
    sharedRefreshGeneration !== undefined &&
    sharedRefreshGeneration !== sharedRecipeRefreshGenerationRef.current
  ) {
    return;
  }
  // The profile is the source of truth for every run that hasn't started:
  // fan the fresh save out to today's pending runs and future scheduled days.
  await propagateProfileToPendingRuns(brand, flavor);
  if (
    sharedRefreshGeneration !== undefined &&
    sharedRefreshGeneration !== sharedRecipeRefreshGenerationRef.current
  ) {
    return;
  }
  const liveDay = dayStateRef.current;
  const liveRun = liveDay?.runs[liveDay.currentIndex];
  if (!liveRun) return;
  if (liveRun.id !== originatingRunId) return;
  if (
    (liveRun.brand ?? "").trim().toLowerCase() !== brand.trim().toLowerCase() ||
    (liveRun.flavor ?? "").trim().toLowerCase() !== flavor.trim().toLowerCase()
  ) {
    return;
  }
  // A started run owns an immutable recipe snapshot. Profile propagation
  // above still updates future work, but the open production form must not
  // rehydrate from the newly edited profile after Start.
  // React state can briefly lag the stamped localStorage lifecycle after a
  // reload/start handoff. Read the durable run metadata too so a shared
  // recipe save can never rehydrate an already-started production snapshot.
  const persistedDay = loadDayState();
  const persistedRun = persistedDay.runs.find((run) => run.id === liveRun.id);
  if (liveRun.startedAt || liveRun.endedAt || persistedRun?.startedAt || persistedRun?.endedAt) return;
  const savedSubTab = loadProfileSubTab(brand, flavor);
  if (savedSubTab && liveRun.subTab !== savedSubTab) {
    const nextDayState = {
      ...liveDay,
      runs: liveDay.runs.map((run) =>
        run.id === liveRun.id ? { ...run, subTab: savedSubTab } : run,
      ),
    };
    setDayState(nextDayState);
    saveDayState(nextDayState);
    setDoughSubTab(savedSubTab);
    try {
      const ack = await pushTodayCanonical(buildSyncPayload(nextDayState));
      if (!ack.ok) return;
    } catch {
      return;
    }
  }
  // Start is the immutable snapshot boundary. Shared setup/profile changes
  // continue updating future work, but never rewrite production or history.
  await runSharedRecipeRefresh(liveRun, async () => {
    const profile = loadProfile(liveRun.brand, liveRun.flavor);
    if (!profile) return;
    // Same guard as the spec-import reload: a mix recipe name must never land
    // in the sauce fields (mixes live on the applicator cards).
    if (profile.frontlineRecipeName && SEED_MIX_RECIPE_NAMES.has(profile.frontlineRecipeName)) {
      profile.frontlineRecipeName = "";
      profile.frontlineRecipe = [];
    }
    const current = form.getValues();
    const merged = formAtRefreshStart
      ? mergeProfileIntoOpenFormPreservingConcurrentEdits(
          current,
          profile,
          formAtRefreshStart,
        )
      : mergeProfileIntoOpenForm(current, profile);
    if (merged === current) return;
    // Bulk profile propagation deliberately skips the selected run. Persist
    // only the profile-owned changes here so the durable pending snapshot
    // cannot be left behind the refreshed form or overwrite unrelated edits.
    const openRunUpdates: Record<string, unknown> = {};
    for (const field of Object.keys(DEFAULT_VALUES) as (keyof FormValues)[]) {
      if (!deepEqual(current[field], merged[field])) {
        openRunUpdates[field] = merged[field];
      }
    }
    lastFormRunIdRef.current = liveRun.id;
    form.reset(merged);
    resetFieldArrays(merged);
    await persistOpenPendingRunSnapshotUpdates(openRunUpdates, {
      expectedRunId: liveRun.id,
    });
    toast({
      title: "Run form updated",
      description: `This run now uses the saved setup for ${liveRun.brand} — ${liveRun.flavor}.`,
    });
  });
}

export type CommitExcelImportDeps = {
addBrand: (name: string) => string;
addFlavor: (name: string, brand?: string) => string;
consumeCanonicalSyncWriteResponse: (res: Response, applyToLiveDay: boolean, shouldConsume?: () => boolean) => Promise<{ body: unknown; stale: boolean; recoverableConflict: boolean; }>;
dayStateRef: React.RefObject<DayState>;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
setImportResult: React.Dispatch<React.SetStateAction<ImportParseResult | null>>;
setScheduledDays: React.Dispatch<React.SetStateAction<ScheduledDay[]>>;
setShowImportDialog: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function commitExcelImport(deps: CommitExcelImportDeps, payload: ImportCommit) {
  const { addBrand, addFlavor, consumeCanonicalSyncWriteResponse, dayStateRef, mixedImportQueue, setImportResult, setScheduledDays, setShowImportDialog } = deps;
  const date = payload.date;
  // Fetch the existing day payload so we can append additively WITHOUT
  // dropping any existing run metadata (started/ended times, stoppages,
  // actuals) or other day-level fields (shiftNotes, recipe presets, etc.).
  let existing: SyncPayload | null = null;
  let existingSnapshotId: string | undefined;
  try {
    const res = await fetch(`/api/sync/${date}?today=${todayStr()}`);
    if (res.ok) {
      existingSnapshotId = res.headers.get("X-Sync-Snapshot") ?? undefined;
      existing = (await res.json()) as SyncPayload | null;
    }
  } catch {}
  if (!existingSnapshotId) {
    mixedImportQueue.outcome("schedule", "failed", "Current schedule could not be loaded. No schedule write was sent.");
    setShowImportDialog(false);
    setImportResult(null);
    toast({
      variant: "destructive",
      title: "Schedule was not saved",
      description: "The latest plan could not be loaded. Check your connection and import the file again.",
    });
    return;
  }
  const existingDayState = existing?.dayState ?? { runs: [] as RunMeta[] };
  const existingRuns: RunMeta[] = existingDayState.runs ?? [];
  const existingRunValues: Record<string, FormValues> = existing?.runValues ?? {};
  const newRuns: RunMeta[] = [];
  const newRunValues: Record<string, FormValues> = {};
  for (const r of payload.runs) {
    const id = genId();
    const profile = r.brand ? loadProfile(r.brand, r.flavor) : null;
    const base: FormValues = profile ?? DEFAULT_VALUES;
    newRunValues[id] = { ...base, casesNeeded: r.casesPlanned };
    newRuns.push({ id, brand: r.brand, flavor: r.flavor, notes: r.notes || undefined });
  }
  const runs = [...existingRuns, ...newRuns];
  const runValues = { ...existingRunValues, ...newRunValues };
  const outPayload: SyncPayload = {
    ...(existing ?? {}),
    syncVersion: 1,
    completeness: "complete",
    baseSnapshotId: existingSnapshotId,
    dayState: { ...existingDayState, runs, date, resetAt: writeDayResetAt(date, todayStr(), existingDayState.resetAt, dayStateRef.current.resetAt, Date.now()) },
    runValues,
    brands: loadList(BRANDS_KEY, []).filter(b => !STALE_BRANDS.includes(b)),
    brandFlavors: loadBrandFlavors(),
    deletedItems: unionDeletedItems(loadDeletedItems(), existing?.deletedItems),
    deletedStamps: mergeStampMaps(loadDeletedStamps(), existing?.deletedStamps),
    undeletedStamps: mergeStampMaps(loadUndeletedStamps(), existing?.undeletedStamps),
  };
  const appliedValues = scheduleAppliedValues(date, payload.runs);
  if (!await reviewScheduleImport(date,
    { runs: existingRuns.map((run) => ({ ...run, casesPlanned: existingRunValues[run.id]?.casesNeeded })) },
    {
      runs: runs.map((run) => ({ ...run, casesPlanned: runValues[run.id]?.casesNeeded })),
      brands: payload.createBrands.map((brand) => ({ key: brand, name: brand })),
      flavors: payload.createFlavors.map((item) => ({ key: JSON.stringify(item), ...item })),
    }, false, payload.sourceKey, appliedValues,
  )) return;
  for (const b of payload.createBrands) addBrand(b);
  for (const cf of payload.createFlavors) addFlavor(cf.flavor, cf.brand);
  outPayload.brands = loadList(BRANDS_KEY, []).filter(b => !STALE_BRANDS.includes(b));
  outPayload.brandFlavors = loadBrandFlavors();
  let ok = false;
  try {
    // Key the day boundary + live-view broadcast on the operator's local
    // `today`, not the server's UTC date (see commitMultiDayImport) — else an
    // import onto today never shows up live when the two dates disagree.
    const res = await fetch(`/api/sync/${date}?today=${todayStr()}&epoch=${getStoredResetEpoch()}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: outPayload }),
    });
    // Mirror the same 401 guard that commitMultiDayImport uses: a session
    // expiry at the PUT step must redirect to login, not surface as a generic
    // "Import failed" toast that gives the user no actionable path forward.
    if (res.status === 401) {
      setShowImportDialog(false);
      setImportResult(null);
      toast({
        variant: "destructive",
        title: "Signed out",
        description: "Your sign-in expired, so the schedule could not be saved. Please sign in and import the file again.",
      });
      reportUnauthorized();
      return;
    }
    const { stale } = await consumeCanonicalSyncWriteResponse(
      res,
      date === todayStr(),
    );
    ok = res.ok && !stale;
    if (ok) {
      fetch(`/api/sync/scheduled?include=runs&today=${todayStr()}`).then(r => r.json()).then(d => setScheduledDays(normalizeScheduledDays(d))).catch(() => {});
    }
  } catch {}
  setShowImportDialog(false);
  setImportResult(null);
  if (ok) {
    mixedImportQueue.outcome("schedule", "applied", `Schedule day ${date} acknowledged separately by the server.`);
    payload.onApplied?.();
    void recordImportHistory({
      importType: "schedule",
      sourceKey: payload.sourceKey,
      sourceLabel: "Schedule workbook",
      status: "complete",
      summary: {
        ...(appliedValues ? { appliedValues, persistence: "sync-acknowledged" as const } : {}),
        phases: { parse: "deterministic parse", linking: "reviewed brand/flavor links", commit: "saved schedule day" },
        source: { runs: payload.runs.length, brands: payload.createBrands.length, flavors: payload.createFlavors.length },
        landed: { runs: payload.runs.length },
        links: { profiles: payload.runs.filter((r) => !!r.brand).length },
        counts: { parsed: payload.runs.length, created: payload.runs.length, skipped: 0 },
      },
    }).catch(() => {});
    toast({
      title: "Import complete",
      description: `${payload.runs.length} run${payload.runs.length === 1 ? "" : "s"} imported to ${date}.`,
    });
  } else {
    mixedImportQueue.outcome("schedule", "partial", "Schedule request was not confirmed. Check the current day before reviewing again; no rollback or automatic retry.");
    toast({
      variant: "destructive",
      title: "Import failed",
      description: "Could not save the imported runs. Please try again.",
    });
  }
}

export type DeprecatedLocalIngredientMergeDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
cycleCountQc: QueryClient;
mergeCatalogEntries: (sourceNames: string[], targetName: string) => Promise<void>;
mergeSources: string[];
mergeTarget: string;
noteChange: (type: MasterDataChangeType, description: string, before: Record<string, string>) => void;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
refreshAfterMerge: () => void;
resetMergeForm: () => void;
setMergeBusy: React.Dispatch<React.SetStateAction<boolean>>;
setMergeError: React.Dispatch<React.SetStateAction<string>>;
};

export async function deprecatedLocalIngredientMerge(deps: DeprecatedLocalIngredientMergeDeps, sourcesArg?: string[], targetArg?: string): Promise<boolean> {
  const { buildSyncPayload, cycleCountQc, mergeCatalogEntries, mergeSources, mergeTarget, noteChange, pushTodayCanonical, refreshAfterMerge, resetMergeForm, setMergeBusy, setMergeError } = deps;
  const srcs = sourcesArg ?? mergeSources;
  const tgt = targetArg ?? mergeTarget;
  const map = buildMergeMap(srcs, tgt);
  if (Object.keys(map).length === 0) {
    setMergeError("Pick at least one source and a different target.");
    return false;
  }
  setMergeBusy(true);
  setMergeError("");
  // Snapshot master-data BEFORE the merge rewrites localStorage, so the change
  // can be recorded for undo on success. Separate inventory products are
  // independent warehouse records and are intentionally not folded here.
  const mergeBefore = captureMasterDataSnapshot();
  try {
    // Rewrite every localStorage surface, then refresh React state in place so
    // the merged data shows immediately and the live-sync push carries the
    // merged lists — without tearing down the open Merge panel via a reload.
    applyIngredientMerge(map);
    void mergeCatalogEntries(srcs, tgt);
    // Persist the merged-away source names to the DURABLE factory-wide
    // tombstone (best effort). Unlike the per-day sync blob, this survives a
    // day boundary and reaches a device that was offline during the merge, so
    // the merged names never resurface. Targets (a source mapping to itself)
    // are never tombstoned.
    {
      const tombTargets = new Set(Object.values(map).map(t => t.trim().toLowerCase()));
      const tombSources = Object.keys(map).filter(s => !tombTargets.has(s.trim().toLowerCase()));
      void saveMergedAwayNames(tombSources).catch(() => {});
    }
    // Retarget prior ingredient aliases and save direct mappings in the
    // background; alias persistence must not delay the confirmed merge.
    void saveConfirmedMergeAliasesBestEffort(srcs, tgt);
    // Also learn spec-import INGREDIENT aliases (all three kinds — the
    // Ingredients merge tab is category-agnostic and the same physical
    // ingredient can appear in dough, sauce and cheese recipe rows) so a
    // spec-sheet re-import maps the merged-away row names onto the survivor
    // instead of resurrecting them. Best-effort like the other learns.
    try {
      await learnIngredientChangeAliases(srcs, tgt);
    } catch {
      // Non-fatal: the next re-import just re-offers the old name.
    }
    // Also record each confirmed source→target as a factory-wide correction
    // (ingredient domain) so every other name-resolving AI helper honors it.
    void saveAiCorrections(
      srcs
        .filter((src) => src.trim() && src.trim().toLowerCase() !== tgt.trim().toLowerCase())
        .map((src) => ({ domain: "ingredient", fromText: src, toText: tgt })),
    );
    // Refresh all React surfaces the merge rewrote, in place, BEFORE pushing.
    // This resets the current-run form to the merged values, so the sync
    // payload below (which serializes the active run from form.getValues())
    // ships merged names rather than the stale pre-merge ones.
    refreshAfterMerge();
    // Push the merged payload (with its mergedAway tombstones) to the server
    // immediately. Otherwise an incoming sync-pull could race ahead of the
    // debounced push and the additive list-union re-adds the merged-away names
    // from the still-stale server copy. Best-effort: the local tombstone filter
    // is the backstop if this push fails.
    try {
      await pushTodayCanonical(buildSyncPayload(loadDayState()));
    } catch {
      // Non-fatal: tombstones are persisted locally.
    }
    // Dough/sauce/cheese/mix recipes are server-backed master-data (their own
    // tables, NOT in day-state sync), and their component rows store ingredient
    // NAMES. The rewrites above only touched local lists/presets/runs, so those
    // server recipes still name the merged-away ingredient — it would resurface
    // when a run hydrates rows from the pool (and consume inventory under the
    // old name). Re-point any affected server recipes to the target so the
    // merge is complete everywhere, mirroring the brand/flavor merge. Each
    // block is best-effort (writes need manage-inventory) and updates the
    // React-Query cache so the merged names show without a refetch.
    try {
      const cheese = await fetchCheeseRecipes();
      const changed = repointCheeseRecipeIngredients(cheese, srcs, tgt);
      if (changed.length > 0) {
        const saved = await saveCheeseRecipes(changed);
        setMasterDataSlice(cycleCountQc, "cheeseRecipes", saved);
      }
    } catch {
      // Non-fatal: the local merge already succeeded.
    }
    try {
      const mixesList = await fetchMixes();
      const changed = repointMixIngredients(mixesList, srcs, tgt);
      if (changed.length > 0) {
        const saved = await saveMixes(changed);
        setMasterDataSlice(cycleCountQc, "mixes", saved);
      }
    } catch {
      // Non-fatal: the local merge already succeeded.
    }
    for (const kind of ["dough", "sauce"] as const) {
      try {
        const recipes = await fetchNamedRecipes(kind);
        const changed = repointNamedRecipeIngredients(recipes, srcs, tgt);
        if (changed.length > 0) {
          const saved = await saveNamedRecipes(kind, changed);
          cycleCountQc.setQueryData(
            [kind === "dough" ? "doughRecipes" : "sauceRecipes"],
            saved,
          );
        }
      } catch {
        // Non-fatal: the local merge already succeeded.
      }
    }
    // Clear the merge form. The panel stays open so the user can apply more
    // suggestions.
    resetMergeForm();
    // Record a metadata-only session notice, not a reversible Undo receipt.
    // Recorded last so a failed merge above never logs.
    noteChange(
      "merge",
      `Merged ${srcs.filter((s) => s.trim()).map((s) => `"${s}"`).join(", ")} into "${tgt}"`,
      mergeBefore,
    );
    setMergeBusy(false);
    return true;
  } catch (e) {
    setMergeBusy(false);
    setMergeError(e instanceof Error ? e.message : "Merge failed. Please try again.");
    return false;
  }
}

export type HandleSpecImportFileDeps = {
canImportSpec: boolean;
canUseAiTools: boolean;
finishSpecImportOutcome: (outcome: "success" | "failure" | "incomplete") => void;
recoverPendingImportBeforeNew: () => Promise<boolean>;
setShowSpecImport: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportAiRetryCount: React.Dispatch<React.SetStateAction<number>>;
setSpecImportError: React.Dispatch<React.SetStateAction<string | null>>;
setSpecImportLoading: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportPrepared: React.Dispatch<React.SetStateAction<SpecImportPrepared | null>>;
setSpecImportProgress: React.Dispatch<React.SetStateAction<{ done: number; total: number } | null>>;
setSpecImportRetryBlocked: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportRetryPending: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportReviewNotice: React.Dispatch<React.SetStateAction<string | null>>;
specImportAbortRef: React.RefObject<AbortController | null>;
specImportBuffersRef: React.RefObject<ArrayBuffer[]>;
specImportGenRef: React.RefObject<number>;
specImportOperationRef: React.RefObject<string | null>;
specImportRetryPending: boolean;
specImportSourceNamesRef: React.RefObject<string[]>;
specImportStartedAtRef: React.RefObject<number | null>;
};

export async function handleSpecImportFile(deps: HandleSpecImportFileDeps, e: WorkbookFileSelection) {
  const { canImportSpec, canUseAiTools, finishSpecImportOutcome, recoverPendingImportBeforeNew, setShowSpecImport, setSpecImportAiRetryCount, setSpecImportError, setSpecImportLoading, setSpecImportPrepared, setSpecImportProgress, setSpecImportRetryBlocked, setSpecImportRetryPending, setSpecImportReviewNotice, specImportAbortRef, specImportBuffersRef, specImportGenRef, specImportOperationRef, specImportRetryPending, specImportSourceNamesRef, specImportStartedAtRef } = deps;
  const selectedFiles = Array.from(e.target.files ?? []);
  e.target.value = "";
  noteBreadcrumb(selectedFiles.length > 0 ? `spec import: ${selectedFiles.length} file(s) selected` : "spec import: picker canceled");
  if (selectedFiles.length === 0) return;
  if (specImportRetryPending) {
    toast({
      title: "Previous import needs recovery",
      description: "Retry the exact saved operation before starting another import.",
      variant: "destructive",
    });
    return;
  }
  if (!(await recoverPendingImportBeforeNew())) return;
  const parseStartedAt = typeof performance === "undefined" ? null : performance.now();
  if (!canImportSpec) {
    toast({
      title: "Import access required",
      description: "Spec imports require profile and inventory permissions.",
      variant: "destructive",
    });
    return;
  }
  const files = selectedFiles.slice(0, (await loadWorkbookWorkflow()).specImport.MAX_SPEC_IMPORT_FILES);
  finishSpecImportOutcome("incomplete");
  specImportStartedAtRef.current = typeof performance === "undefined" ? Date.now() : performance.now();
  // Generation guard: parsing is slow (AI call), and a user importing files
  // back-to-back can close the dialog and pick the next file while the old
  // parse is still in flight. Without this guard the OLD promise resolves
  // later and clobbers the NEW import's state (stale file info, spinner
  // flags flipping off early). Any state write below is a no-op once a
  // newer pick (or dialog close) bumped the generation.
  const gen = ++specImportGenRef.current;
  specImportAbortRef.current?.abort();
  const abortController = new AbortController();
  specImportAbortRef.current = abortController;
  setSpecImportPrepared(null);
  setSpecImportAiRetryCount(0);
  specImportOperationRef.current = null;
  setSpecImportError(null);
  setSpecImportReviewNotice(null);
  setSpecImportRetryPending(false);
  setSpecImportRetryBlocked(false);
  setSpecImportProgress(files.length > 1 ? { done: 0, total: files.length } : null);
  setSpecImportLoading(true);
  setShowSpecImport(true);
  try {
    // Read each workbook independently so one unreadable file doesn't sink the
    // batch — prepareSpecImportMulti skips unparseable buffers and throws only
    // if every file failed. Reads run one at a time (not Promise.all) to keep
    // peak memory low on a big batch — reading many workbooks at once can
    // freeze or crash the browser tab mid-import.
    const buffers: ArrayBuffer[] = [];
    for (const f of files) {
      buffers.push(await f.arrayBuffer().catch(() => new ArrayBuffer(0)));
    }
    // The multi-file preparation releases its input buffers. Keep a private
    // copy only while an incomplete review is open so an authorized user can
    // make one bounded retry; never persist the raw workbook bytes.
    specImportBuffersRef.current = buffers.map((buffer) => buffer.slice(0));
    specImportSourceNamesRef.current = files.map((file) => file.name);
    const prepared =
      buffers.length === 1
        ? await (await loadWorkbookWorkflow()).specImport.prepareSpecImport(
            buffers[0],
            files[0]?.name,
            abortController.signal,
            { allowAi: canUseAiTools },
          )
        : await (await loadWorkbookWorkflow()).specImport.prepareSpecImportMulti(
            buffers,
            (done, total) => {
              if (gen === specImportGenRef.current) setSpecImportProgress({ done, total });
            },
            files.map((f) => f.name),
            abortController.signal,
            { allowAi: canUseAiTools },
          );
    if (gen !== specImportGenRef.current) return;
    if (parseStartedAt !== null && typeof performance !== "undefined") {
      recordPerformance("import-spec-parse", performance.now() - parseStartedAt, "api");
    }
    startImportReviewTiming(prepared, "spec");
    // Remember which file(s) this came from so each distinct spec sheet keeps
    // its own two most recent versions (per-file retention, newest = default).
    prepared.sourceNames = files.map((f) => f.name).filter(Boolean);
    setSpecImportPrepared(prepared);
  } catch (err) {
    if (gen !== specImportGenRef.current) return;
    finishSpecImportOutcome(
      abortController.signal.aborted || (err instanceof Error && err.name === "AbortError")
        ? "incomplete"
        : "failure",
    );
    void recordImportHistory({
      importType: "spec",
      sourceKey: deriveSourceKey(files.map((file) => file.name)),
      sourceLabel: files.map((file) => file.name).join(", ") || "Spec sheet",
      status: "failed",
      summary: {
        phases: { parse: "not completed", linking: "not started", commit: "not started" },
        source: { files: files.length },
        warnings: [err instanceof Error ? err.message : "Could not read or interpret the source files."],
        followUp: ["Retry the original source files. Nothing was applied."],
      },
    }).catch(() => {});
    setSpecImportError(
      err instanceof Error ? err.message : "Could not read or interpret that workbook.",
    );
  } finally {
    if (gen === specImportGenRef.current) {
      setSpecImportLoading(false);
      setSpecImportProgress(null);
    }
  }
}

export type HandleShippingImportConfirmDeps = {
canImportProfileGuide: boolean;
dayStateRef: React.RefObject<DayState>;
form: UseFormReturn<FormValues>;
lastLocalEditRef: React.RefObject<number>;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
reloadMasterData: () => void;
resetFieldArrays: (vals: FormValues) => void;
schedulePush: (ds: DayState, delay?: number, trigger?: SyncMeasurementTrigger) => void;
setShippingImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setShippingImportError: React.Dispatch<React.SetStateAction<string | null>>;
setShippingImportPrepared: React.Dispatch<React.SetStateAction<ShippingImportPrepared | null>>;
setShowShippingImport: React.Dispatch<React.SetStateAction<boolean>>;
shippingImportFileNameRef: React.RefObject<string>;
};

export async function handleShippingImportConfirm(deps: HandleShippingImportConfirmDeps, rows: { brand: string; flavors: string[]; patch: ShippingPatch }[], acknowledged = false) {
  const { canImportProfileGuide, dayStateRef, form, lastLocalEditRef, mixedImportQueue, reloadMasterData, resetFieldArrays, schedulePush, setShippingImportApplying, setShippingImportError, setShippingImportPrepared, setShowShippingImport, shippingImportFileNameRef } = deps;
  if (!canImportProfileGuide) {
    toast({
      title: "Profile access required",
      description: "Importing a shipping guide changes saved setup profiles.",
      variant: "destructive",
    });
    return;
  }
  if (!acknowledged) {
    setShippingImportError("Please acknowledge the reviewed changes before applying.");
    return;
  }
  setShippingImportApplying(true);
  try {
    const workflow = await loadWorkbookWorkflow();
    const reviewed = await reviewProfileImport("Review shipping guide changes", rows, "shipping", deriveSourceKey(shippingImportFileNameRef.current ? [shippingImportFileNameRef.current] : []));
    if (!reviewed) return;
    const result = workflow.shippingImport.commitShippingImport(rows, acknowledged);
    reviewed.verify();
    const shippingSkipped = rows.filter((row) => !row.brand.trim() || Object.keys(row.patch).length === 0).length;
    void recordImportHistory({
      importType: "shipping",
      sourceKey: deriveSourceKey(shippingImportFileNameRef.current ? [shippingImportFileNameRef.current] : []),
      sourceLabel: buildShippingGuideLabel(rows.length, shippingImportFileNameRef.current),
      status: shippingSkipped > 0 ? "partial" : "complete",
      summary: {
        ...(reviewed.values ? { appliedValues: reviewed.values, persistence: "local-verified" as const } : {}),
        phases: { parse: "deterministic parse", linking: "reviewed brand links", commit: "committed profile patches" },
        source: { rows: rows.length, fields: rows.reduce((n, r) => n + Object.keys(r.patch).length, 0) },
        landed: { rows: result.rowsApplied, profiles: result.profilesUpdated },
        links: { profiles: result.profilesUpdated },
        mismatches: shippingSkipped > 0 ? [`${shippingSkipped} row(s) had no usable brand or mapped fields.`] : [],
        counts: { parsed: rows.length, updated: result.profilesUpdated, skipped: shippingSkipped },
        followUp: shippingSkipped > 0 ? ["Reopen the guide and resolve the skipped brand rows."] : [],
      },
    }).catch(() => {});
    // Profiles changed in storage — refresh derived dropdowns/profiles so
    // the packaging pickers and the current form pick the values up.
    reloadMasterData();
    // If the currently-open run's brand+flavor was patched by the shipping
    // guide, reload its freshly-updated profile into the live form so
    // packaging values appear immediately rather than on the next nav.
    // Mirrors the same reload that handleSpecImportConfirm does after a spec
    // import rewrites the active run's profile.
    {
      const shipLiveDay = dayStateRef.current;
      const shipLiveRun = shipLiveDay.runs[shipLiveDay.currentIndex] ?? shipLiveDay.runs[0];
      if (shipLiveRun?.brand || shipLiveRun?.flavor) {
        const runB = (shipLiveRun.brand ?? "").trim().toLowerCase();
        const runF = (shipLiveRun.flavor ?? "").trim().toLowerCase();
        const wasPatched = rows.some((row) => {
          if ((row.brand ?? "").trim().toLowerCase() !== runB) return false;
          const fl = row.flavors ?? [];
          return fl.length === 0 || fl.some((f) => f.trim().toLowerCase() === runF);
        });
        if (wasPatched) {
          const shippingProfile = loadProfile(shipLiveRun.brand, shipLiveRun.flavor);
          if (shippingProfile) {
            const now = Date.now();
            saveRunValues(shipLiveRun.id, shippingProfile);
            markRunValuesUpdated(shipLiveRun.id, now);
            lastLocalEditRef.current = now;
            form.reset(shippingProfile);
            resetFieldArrays(shippingProfile);
            schedulePush(dayStateRef.current, 0);
          }
        }
      }
    }
    // Persist a durable snapshot of the reviewed guide so the Setup Profiles
    // "Auto-Fill From Imports" panel can later cross-reference what this
    // palletizing guide said against the spec sheets. Best-effort: the import
    // itself already succeeded, so a failed snapshot must not surface as an
    // import error.
    const fileName = shippingImportFileNameRef.current.trim();
    const sourceKey = deriveSourceKey(fileName ? [fileName] : []);
    void saveShippingGuide(
      buildShippingGuideLabel(rows.length, fileName),
      { rows },
      sourceKey,
    ).catch(() => {
      /* snapshot is advisory; import already applied */
    });
    mixedImportQueue.outcome("shipping", shippingSkipped > 0 ? "partial" : "applied",
      `${result.rowsApplied} rows verified locally. Not a server transaction or delivery receipt; unselected rows were not applied.`);
    setShowShippingImport(false);
    setShippingImportPrepared(null);
    toast({
      title: "Shipping guide imported",
      description: `Packaging settings updated for ${result.rowsApplied} brand${result.rowsApplied === 1 ? "" : "s"}.`,
    });
  } catch (err) {
    setShippingImportError(
      err instanceof Error ? err.message : "Import failed while saving. Please try again.",
    );
  } finally {
    setShippingImportApplying(false);
  }
}

export type DeprecatedLocalBrandFlavorMergeDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
cycleCountQc: QueryClient;
mergeBfBrand: string;
mergeBfMode: "brands" | "flavors";
mergeBrands: (sources: string[], target: string) => void;
mergeFlavors: (brand: string, sources: string[], target: string) => void;
mergeSources: string[];
mergeTarget: string;
noteChange: (type: MasterDataChangeType, description: string, before: Record<string, string>) => void;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
resetMergeForm: () => void;
setMergeBusy: React.Dispatch<React.SetStateAction<boolean>>;
setMergeError: React.Dispatch<React.SetStateAction<string>>;
};

export async function deprecatedLocalBrandFlavorMerge(deps: DeprecatedLocalBrandFlavorMergeDeps, 
  sourcesArg?: string[],
  targetArg?: string,
): Promise<boolean> {
  const { buildSyncPayload, cycleCountQc, mergeBfBrand, mergeBfMode, mergeBrands, mergeFlavors, mergeSources, mergeTarget, noteChange, pushTodayCanonical, resetMergeForm, setMergeBusy, setMergeError } = deps;
  const map = buildMergeMap(sourcesArg ?? mergeSources, targetArg ?? mergeTarget);
  const srcs = Object.keys(map);
  const tgt = (targetArg ?? mergeTarget).trim();
  if (srcs.length === 0) {
    setMergeError("Pick at least one source and a different target.");
    return false;
  }
  if (mergeBfMode === "flavors" && !mergeBfBrand.trim()) {
    setMergeError("Pick a brand first.");
    return false;
  }
  setMergeBusy(true);
  setMergeError("");
  const before = captureMasterDataSnapshot();
  try {
    if (mergeBfMode === "brands") mergeBrands(srcs, tgt);
    else mergeFlavors(mergeBfBrand, srcs, tgt);
    // Record each confirmed source→target as a factory-wide AI correction
    // (brand or flavor domain) so every name-resolving AI feature knows the
    // merged-away names map to the survivor. Best-effort, fire-and-forget.
    void saveAiCorrections(
      srcs
        .filter((src) => src.trim() && src.trim().toLowerCase() !== tgt.trim().toLowerCase())
        .map((src) => ({
          domain: mergeBfMode === "brands" ? "brand" : "flavor",
          fromText: src,
          toText: tgt,
        })),
    );
    // Persist the confirmed merge as learned aliases, scoped to this
    // category ("brand", or "flavor" scoped to the one brand it happened
    // within) so it feeds the AI suggester and "previously merged" list for
    // this tab only — never leaking into another brand's flavor pool.
    void saveConfirmedMergeAliasesBestEffort(
      srcs,
      tgt,
      mergeBfMode === "brands" ? "brand" : "flavor",
      mergeBfMode === "flavors" ? mergeBfBrand : undefined,
    );
    // ALSO learn a spec-import alias: the Excel importers (spec, premix,
    // cheese) canonicalize through the spec-import alias store, not the merge
    // suggester's — without this, re-importing an old workbook resurrects the
    // merged-away brand/flavor as if it were new.
    try {
      await learnSpecImportAliasesForNameChange(
        mergeBfMode === "brands" ? "brand" : "flavor",
        srcs,
        tgt,
        mergeBfMode === "flavors" ? mergeBfBrand : undefined,
      );
    } catch {
      // Non-fatal: the next re-import just shows the old name for review.
    }
    try {
      await pushTodayCanonical(buildSyncPayload(loadDayState()));
    } catch {
      // Non-fatal: tombstones are persisted locally.
    }
    // Cheese recipes and mixes are server-backed master-data (NOT in day-state
    // sync), so a brand/flavor merge won't touch them — re-point any that still
    // name a merged-away brand (or flavor, within the brand) so they stop
    // showing under the old label in the Cheese Recipes / Mixes managers.
    try {
      const cheese = await fetchCheeseRecipes();
      const changed =
        mergeBfMode === "brands"
          ? repointCheeseRecipesForBrandMerge(cheese, srcs, tgt)
          : repointCheeseRecipesForFlavorMerge(cheese, mergeBfBrand, srcs, tgt);
      if (changed.length > 0) {
        const saved = await saveCheeseRecipes(changed);
        setMasterDataSlice(cycleCountQc, "cheeseRecipes", saved);
      }
    } catch {
      // Non-fatal: the merge itself already succeeded.
    }
    try {
      const mixesList = await fetchMixes();
      const changed =
        mergeBfMode === "brands"
          ? repointMixesForBrandMerge(mixesList, srcs, tgt)
          : repointMixesForFlavorMerge(mixesList, mergeBfBrand, srcs, tgt);
      if (changed.length > 0) {
        const saved = await saveMixes(changed);
        setMasterDataSlice(cycleCountQc, "mixes", saved);
      }
    } catch {
      // Non-fatal: the merge itself already succeeded.
    }
    resetMergeForm();
    const label = mergeBfMode === "brands" ? "brand" : "flavor";
    noteChange(
      "merge",
      `Merged ${label}s ${srcs.map((s) => `"${s}"`).join(", ")} into "${tgt}"` +
        (mergeBfMode === "flavors" ? ` (${mergeBfBrand})` : ""),
      before,
    );
    setMergeBusy(false);
    return true;
  } catch (e) {
    setMergeBusy(false);
    setMergeError(e instanceof Error ? e.message : "Merge failed. Please try again.");
    return false;
  }
}

export type PerformScheduleMoveDeps = {
clientId: React.RefObject<string>;
fetchSchedulePayload: (date: string) => Promise<{ payload: SyncPayload | null; available: boolean; snapshotId?: string; revision?: number; }>;
freezerSurplus: FreezerSurplusLedger;
refreshScheduleAfterMutation: (fromDate: string, toDate: string) => Promise<void>;
setScheduleError: React.Dispatch<React.SetStateAction<string | null>>;
setScheduleSwapAvailability: React.Dispatch<React.SetStateAction<{ from: string; to: string; sourceScheduled: boolean; destinationScheduled: boolean; canSwap: boolean; reason: string | null; checking?: boolean; } | null>>;
};

export async function performScheduleMove(deps: PerformScheduleMoveDeps, fromDate: string, sel: "all" | { runId: string }, toDate: string): Promise<boolean> {
  const { clientId, fetchSchedulePayload, freezerSurplus, refreshScheduleAfterMutation, setScheduleError, setScheduleSwapAvailability } = deps;
  setScheduleError(null);
  const today = todayStr();
  if (!toDate || toDate === fromDate) return false;
  if (fromDate < today || toDate < today) {
    setScheduleError("Choose today or a future date.");
    return false;
  }
  const sourceFetch = await fetchSchedulePayload(fromDate);
  if (!sourceFetch.available) {
    setScheduleError("Couldn't load the source day. Check your connection and try again.");
    return false;
  }
  const src = sourceFetch.payload;
  if (!src?.dayState) {
    setScheduleError("That scheduled day is no longer available. Refresh and try again.");
    return false;
  }
  const targetResult = await fetchSchedulePayload(toDate);
  if (!targetResult.available) {
    setScheduleError("Couldn't load the destination plan. The source is unchanged; check your connection and try again.");
    return false;
  }
  const destinationRuns = targetResult.payload?.dayState?.runs ?? [];
  let ids: string[] | "all";
  if (sel === "all") ids = "all";
  else {
    if (!src.dayState.runs.some(r => r.id === sel.runId)) {
      setScheduleError("That run is no longer on the source day. Refresh and try again.");
      return false;
    }
    ids = [sel.runId];
  }
  const { idMap } = moveEntries(src.dayState.runs, destinationRuns, ids, genId);
  if (idMap.length === 0) {
    setScheduleError("There were no runs to move. Refresh and try again.");
    return false;
  }
  // A destination collision regenerates the moved run id. An explicit
  // freezer allocation is keyed by that id, so moving it under a new id
  // would make the carried-in cases disappear from the destination. Keep
  // the move reversible and actionable instead of silently orphaning the
  // warehouse decision; a non-colliding move keeps the id and allocation.
  const allocatedRunWithCollision = idMap.find(
    ({ from, to }) =>
      from !== to &&
      freezerSurplus.allocations.some((allocation) => allocation.runId === from),
  );
  if (allocatedRunWithCollision) {
    setScheduleError(
      "This run has a freezer pull and cannot move onto a duplicate run. Release the pull first, then move it.",
    );
    return false;
  }
  try {
    const response = await fetch("/api/sync/schedule-move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceDate: fromDate,
        destinationDate: toDate,
        sourceRevision: sourceFetch.revision ?? 0,
        destinationRevision: targetResult.revision ?? 0,
        resetEpoch: getStoredResetEpoch(),
        runIds: ids,
        senderId: clientId.current,
      }),
    });
    const result = await response.json().catch(() => ({})) as { code?: string };
    if (!response.ok) {
      setScheduleError(response.status >= 500
        ? "The move result is uncertain. Refresh both dates before retrying; do not repeat it until confirmed."
        : result.code === "SCHEDULE_REVISION_CONFLICT"
          ? "A schedule changed before the move was saved. No changes were made; refresh and choose again."
          : result.code === "SCHEDULE_RUN_ID_COLLISION"
            ? "A run with the same ID is already on the destination date. The source was left unchanged."
            : result.code === "SCHEDULE_RUN_ALREADY_STARTED"
              ? "A run that has started cannot be moved."
              : "The move was rejected. No changes were made; refresh and try again.");
      await refreshScheduleAfterMutation(fromDate, toDate);
      return false;
    }
  } catch {
    setScheduleError("The move could not be confirmed. Refresh both dates before trying again.");
    await refreshScheduleAfterMutation(fromDate, toDate);
    return false;
  }
  await refreshScheduleAfterMutation(fromDate, toDate);
  setScheduleSwapAvailability(null);
  setScheduleError(null);
  return true;
}

export type HandlePremixImportFileDeps = {
premixImportAbortRef: React.RefObject<AbortController | null>;
premixImportGenRef: React.RefObject<number>;
premixImportOperationRef: React.RefObject<string | null>;
recoverPendingImportBeforeNew: () => Promise<boolean>;
setPremixImportError: React.Dispatch<React.SetStateAction<string | null>>;
setPremixImportLoading: React.Dispatch<React.SetStateAction<boolean>>;
setPremixImportPrepared: React.Dispatch<React.SetStateAction<PremixImportPrepared | null>>;
setPremixImportProgress: React.Dispatch<React.SetStateAction<{ done: number; total: number } | null>>;
setShowPremixImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handlePremixImportFile(deps: HandlePremixImportFileDeps, e: WorkbookFileSelection) {
  const { premixImportAbortRef, premixImportGenRef, premixImportOperationRef, recoverPendingImportBeforeNew, setPremixImportError, setPremixImportLoading, setPremixImportPrepared, setPremixImportProgress, setShowPremixImport } = deps;
  const { premixImport } = await loadWorkbookWorkflow();
  const files = Array.from(e.target.files ?? []).slice(0, premixImport.MAX_PREMIX_IMPORT_FILES);
  e.target.value = "";
  noteBreadcrumb(files.length > 0 ? `premix import: ${files.length} file(s) selected` : "premix import: picker canceled");
  if (files.length === 0) return;
  if (!(await recoverPendingImportBeforeNew())) return;
  const parseStartedAt = typeof performance === "undefined" ? null : performance.now();
  // Generation guard — see handleSpecImportFile: a still-running older
  // prepare must never clobber a newer pick's state.
  const gen = ++premixImportGenRef.current;
  premixImportAbortRef.current?.abort();
  const abortController = new AbortController();
  premixImportAbortRef.current = abortController;
  setPremixImportPrepared(null);
  premixImportOperationRef.current = null;
  setPremixImportError(null);
  setPremixImportProgress(files.length > 1 ? { done: 0, total: files.length } : null);
  setPremixImportLoading(true);
  setShowPremixImport(true);
  try {
    // Sequential reads (not Promise.all) to keep peak memory low on a big
    // batch — reading many workbooks at once can freeze/crash the tab.
    const buffers: ArrayBuffer[] = [];
    for (const f of files) {
      buffers.push(await f.arrayBuffer().catch(() => new ArrayBuffer(0)));
    }
    const prepared = await premixImport.preparePremixImport(
      buffers,
      (done, total) => {
        if (gen === premixImportGenRef.current)
          setPremixImportProgress(total > 1 ? { done, total } : null);
      },
      files.map((f) => f.name),
      abortController.signal,
    );
    if (gen !== premixImportGenRef.current) return;
    if (parseStartedAt !== null && typeof performance !== "undefined") {
      recordPerformance("import-premix-parse", performance.now() - parseStartedAt, "api");
    }
    startImportReviewTiming(prepared, "premix");
    // Remember which file(s) this came from so each distinct premix workbook
    // keeps its own two most recent versions (per-file retention).
    prepared.sourceNames = files.map((f) => f.name).filter(Boolean);
    setPremixImportPrepared(prepared);
  } catch (err) {
    if (gen !== premixImportGenRef.current) return;
    void recordImportHistory({
      importType: "premix",
      sourceKey: deriveSourceKey(files.map((file) => file.name)),
      sourceLabel: files.map((file) => file.name).join(", ") || "Premix sheet",
      status: "failed",
      summary: {
        phases: { parse: "not completed", linking: "not started", commit: "not started" },
        source: { files: files.length },
        warnings: [err instanceof Error ? err.message : "Could not read or interpret the source files."],
        followUp: ["Retry the original source files. Nothing was applied."],
      },
    }).catch(() => {});
    setPremixImportError(
      err instanceof Error ? err.message : "Could not read or interpret that workbook.",
    );
  } finally {
    if (gen === premixImportGenRef.current) {
      setPremixImportLoading(false);
      setPremixImportProgress(null);
    }
  }
}

export type HandleSuggestMergesDeps = {
brands: string[];
canManageInventory: boolean;
mergeSuggestRequestRef: React.RefObject<{ generation: number; controller: AbortController | null; }>;
mergeSuggestScope: { category: MergeSuggestCategory; brand?: string; universe: string[]; };
persistPendingDuplicateReview: (count: number) => void;
setMergeFromImport: React.Dispatch<React.SetStateAction<boolean>>;
setMergeSuggestBusy: React.Dispatch<React.SetStateAction<boolean>>;
setMergeSuggestError: React.Dispatch<React.SetStateAction<string>>;
setMergeSuggestions: React.Dispatch<React.SetStateAction<MergeSuggestion[]>>;
setMergeSuggestNote: React.Dispatch<React.SetStateAction<string>>;
setMergeSuggestRan: React.Dispatch<React.SetStateAction<boolean>>;
setMergeSuggestSelected: React.Dispatch<React.SetStateAction<Set<string>>>;
};

export async function handleSuggestMerges(deps: HandleSuggestMergesDeps, 
  forceRefresh = false,
): Promise<number | null> {
  const { brands, canManageInventory, mergeSuggestRequestRef, mergeSuggestScope, persistPendingDuplicateReview, setMergeFromImport, setMergeSuggestBusy, setMergeSuggestError, setMergeSuggestions, setMergeSuggestNote, setMergeSuggestRan, setMergeSuggestSelected } = deps;
  setMergeFromImport(false);
  const scope = mergeSuggestScope;
  const request = mergeSuggestRequestRef.current;
  request.controller?.abort();
  const controller = new AbortController();
  request.controller = controller;
  const generation = ++request.generation;
  setMergeSuggestBusy(true);
  setMergeSuggestError("");
  setMergeSuggestNote("");
  setMergeSuggestRan(true);
  try {
    const { suggestions } = await suggestMerges(
      scope.universe,
      scope.category,
      scope.brand,
      // Known brands power the deterministic cross-brand guard: a suggestion
      // pairing names that mention DIFFERENT brands ("Lowes …" vs "Bashas …")
      // is dropped before it reaches the manager.
      brands,
      { signal: controller.signal, forceRefresh },
    );
    if (!isCurrentMergeSuggestionRequest(generation, request.generation, controller.signal)) return null;
     let visibleSuggestions = suggestions;
     if (scope.category === "ingredient" && canManageInventory) {
       try {
         const remote = await savePendingDuplicateReviews(
           suggestions,
           "ingredient",
           undefined,
           controller.signal,
         );
         if (!isCurrentMergeSuggestionRequest(generation, request.generation, controller.signal)) {
           return null;
         }
         persistPendingDuplicateReview(remote.count);
         const localKeys = new Set(
           suggestions.map((suggestion) =>
             duplicateReviewGroupKey(suggestion.target, suggestion.sources, "ingredient"),
           ),
         );
         const remoteSuggestions = remote.groups
           .filter((group) => group.category === "ingredient" && group.status === "pending")
            .filter((group) =>
              !localKeys.has(
                duplicateReviewGroupKey(group.target, group.sources, "ingredient"),
              ),
            )
           .map(({ target, sources }) => ({ target, sources }));
         visibleSuggestions = [...suggestions, ...remoteSuggestions];
       } catch {
         // The scan remains useful locally; retain the local reminder rather
         // than hiding it when the shared ledger is temporarily unavailable.
       }
     }
     setMergeSuggestions(visibleSuggestions);
    setMergeSuggestSelected(new Set());
      if (visibleSuggestions.length === 0) {
      setMergeSuggestNote("No duplicate groups found.");
    }
     return visibleSuggestions.length;
  } catch (e) {
    if (!isCurrentMergeSuggestionRequest(generation, request.generation, controller.signal)) return null;
    setMergeSuggestions([]);
    setMergeSuggestSelected(new Set());
    setMergeSuggestError(e instanceof Error ? e.message : "Couldn't get suggestions.");
    return null;
  } finally {
    if (isCurrentMergeSuggestionRequest(generation, request.generation)) {
      request.controller = null;
      setMergeSuggestBusy(false);
    }
  }
}

export type HandleCheeseImportFileDeps = {
cheeseImportAbortRef: React.RefObject<AbortController | null>;
cheeseImportGenRef: React.RefObject<number>;
cheeseImportOperationRef: React.RefObject<string | null>;
recoverPendingImportBeforeNew: () => Promise<boolean>;
setCheeseImportError: React.Dispatch<React.SetStateAction<string | null>>;
setCheeseImportLoading: React.Dispatch<React.SetStateAction<boolean>>;
setCheeseImportPrepared: React.Dispatch<React.SetStateAction<CheeseImportPrepared | null>>;
setCheeseImportProgress: React.Dispatch<React.SetStateAction<{ done: number; total: number } | null>>;
setShowCheeseImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handleCheeseImportFile(deps: HandleCheeseImportFileDeps, e: WorkbookFileSelection) {
  const { cheeseImportAbortRef, cheeseImportGenRef, cheeseImportOperationRef, recoverPendingImportBeforeNew, setCheeseImportError, setCheeseImportLoading, setCheeseImportPrepared, setCheeseImportProgress, setShowCheeseImport } = deps;
  const { cheeseImport } = await loadWorkbookWorkflow();
  const files = Array.from(e.target.files ?? []).slice(0, cheeseImport.MAX_CHEESE_IMPORT_FILES);
  e.target.value = "";
  noteBreadcrumb(files.length > 0 ? `cheese import: ${files.length} file(s) selected` : "cheese import: picker canceled");
  if (files.length === 0) return;
  if (!(await recoverPendingImportBeforeNew())) return;
  const parseStartedAt = typeof performance === "undefined" ? null : performance.now();
  // Generation guard — see handleSpecImportFile: a still-running older
  // prepare must never clobber a newer pick's state.
  const gen = ++cheeseImportGenRef.current;
  cheeseImportAbortRef.current?.abort();
  const abortController = new AbortController();
  cheeseImportAbortRef.current = abortController;
  setCheeseImportPrepared(null);
  cheeseImportOperationRef.current = null;
  setCheeseImportError(null);
  setCheeseImportProgress(files.length > 1 ? { done: 0, total: files.length } : null);
  setCheeseImportLoading(true);
  setShowCheeseImport(true);
  try {
    const buffers: ArrayBuffer[] = [];
    for (const f of files) {
      buffers.push(await f.arrayBuffer().catch(() => new ArrayBuffer(0)));
    }
    const prepared = await cheeseImport.prepareCheeseImport(
      buffers,
      (done, total) => {
        if (gen === cheeseImportGenRef.current)
          setCheeseImportProgress(total > 1 ? { done, total } : null);
      },
      files.map((f) => f.name),
      abortController.signal,
    );
    if (gen !== cheeseImportGenRef.current) return;
    if (parseStartedAt !== null && typeof performance !== "undefined") {
      recordPerformance("import-cheese-parse", performance.now() - parseStartedAt, "api");
    }
    startImportReviewTiming(prepared, "cheese");
    prepared.sourceNames = files.map((f) => f.name).filter(Boolean);
    setCheeseImportPrepared(prepared);
  } catch (err) {
    if (gen !== cheeseImportGenRef.current) return;
    void recordImportHistory({
      importType: "cheese",
      sourceKey: deriveSourceKey(files.map((file) => file.name)),
      sourceLabel: files.map((file) => file.name).join(", ") || "Cheese recipe sheet",
      status: "failed",
      summary: {
        phases: { parse: "not completed", linking: "not started", commit: "not started" },
        source: { files: files.length },
        warnings: [err instanceof Error ? err.message : "Could not read or interpret the source files."],
        followUp: ["Retry the original source files. Nothing was applied."],
      },
    }).catch(() => {});
    cheeseImportOperationRef.current = null;
    setCheeseImportError(
      err instanceof Error ? err.message : "Could not read or interpret that workbook.",
    );
  } finally {
    if (gen === cheeseImportGenRef.current) {
      setCheeseImportLoading(false);
      setCheeseImportProgress(null);
    }
  }
}

export type HandleSauceGuideImportConfirmDeps = {
canImportProfileGuide: boolean;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
reloadMasterData: () => void;
sauceGuideSourceKeyRef: React.RefObject<string | undefined>;
setSauceGuideImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setSauceGuideImportError: React.Dispatch<React.SetStateAction<string | null>>;
setSauceGuideImportPrepared: React.Dispatch<React.SetStateAction<SauceGuideImportPrepared | null>>;
setShowSauceGuideImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handleSauceGuideImportConfirm(deps: HandleSauceGuideImportConfirmDeps, rows: { brand: string; flavors: string[]; recipeName: string; ozPerPizza: number; wasNullBrand: boolean; wasNullRecipe: boolean }[], acknowledged = false) {
  const { canImportProfileGuide, mixedImportQueue, reloadMasterData, sauceGuideSourceKeyRef, setSauceGuideImportApplying, setSauceGuideImportError, setSauceGuideImportPrepared, setShowSauceGuideImport } = deps;
  if (!canImportProfileGuide) {
    toast({
      title: "Profile access required",
      description: "Importing a sauce guide changes saved setup profiles.",
      variant: "destructive",
    });
    return;
  }
  if (!acknowledged) {
    setSauceGuideImportError("Please acknowledge the reviewed changes before applying.");
    return;
  }
  setSauceGuideImportApplying(true);
  try {
    const workflow = await loadWorkbookWorkflow();
    const reviewed = await reviewProfileImport("Review sauce guide changes", rows
      .filter((row) => row.brand.trim() && row.recipeName.trim() && row.ozPerPizza > 0 && !(row.wasNullBrand && row.wasNullRecipe))
      .map((row) => ({ ...row, patch: { frontlineRecipeName: row.recipeName.trim(), sauceOzPerPizza: row.ozPerPizza } })), "sauce", sauceGuideSourceKeyRef.current);
    if (!reviewed) return;
    const result = workflow.recipeGuideImport.commitSauceGuideImport(rows, acknowledged);
    reviewed.verify();
    void recordImportHistory({
      importType: "sauce",
      sourceKey: sauceGuideSourceKeyRef.current,
      sourceLabel: "Sauce recipe guide",
      status: result.rowsSkippedBothUnmatched > 0 ? "partial" : "complete",
      summary: {
        ...(reviewed.values ? { appliedValues: reviewed.values, persistence: "local-verified" as const } : {}),
        phases: { parse: "deterministic parse", linking: "reviewed recipe links", commit: "committed profile patches" },
        source: { rows: rows.length },
        landed: { rows: result.rowsApplied, profiles: result.profilesUpdated },
        links: { profiles: result.profilesUpdated },
        mismatches: result.rowsSkippedBothUnmatched > 0 ? [`${result.rowsSkippedBothUnmatched} row(s) were not linked to a brand and recipe.`] : [],
        counts: { parsed: rows.length, updated: result.profilesUpdated, skipped: result.rowsSkippedBothUnmatched },
        followUp: result.rowsSkippedBothUnmatched > 0 ? ["Reopen the guide and resolve both unmatched fields."] : [],
      },
    }).catch(() => {});
    reloadMasterData();
    mixedImportQueue.outcome("sauce", result.rowsSkippedBothUnmatched > 0 ? "partial" : "applied",
      `${result.rowsApplied} rows verified locally; ${result.rowsSkippedBothUnmatched} skipped. Not a server delivery receipt.`);
    setShowSauceGuideImport(false);
    setSauceGuideImportPrepared(null);
    const skippedNote = result.rowsSkippedBothUnmatched > 0
      ? ` (${result.rowsSkippedBothUnmatched} row${result.rowsSkippedBothUnmatched === 1 ? "" : "s"} skipped — unresolved match)`
      : "";
    toast({
      title: "Sauce guide imported",
      description: `Sauce assignments updated for ${result.rowsApplied} row${result.rowsApplied === 1 ? "" : "s"} (${result.profilesUpdated} profile${result.profilesUpdated === 1 ? "" : "s"})${skippedNote}.`,
    });
  } catch (err) {
    setSauceGuideImportError(err instanceof Error ? err.message : "Import failed. Please try again.");
  } finally {
    setSauceGuideImportApplying(false);
  }
}

export type HandleDoughGuideImportConfirmDeps = {
canImportProfileGuide: boolean;
doughGuideSourceKeyRef: React.RefObject<string | undefined>;
mixedImportQueue: ReturnType<typeof useMixedImportQueue>;
reloadMasterData: () => void;
setDoughGuideImportApplying: React.Dispatch<React.SetStateAction<boolean>>;
setDoughGuideImportError: React.Dispatch<React.SetStateAction<string | null>>;
setDoughGuideImportPrepared: React.Dispatch<React.SetStateAction<DoughGuideImportPrepared | null>>;
setShowDoughGuideImport: React.Dispatch<React.SetStateAction<boolean>>;
};

export async function handleDoughGuideImportConfirm(deps: HandleDoughGuideImportConfirmDeps, rows: { brand: string; flavors: string[]; doughRecipeName: string; wasNullBrand: boolean; wasNullRecipe: boolean }[], acknowledged = false) {
  const { canImportProfileGuide, doughGuideSourceKeyRef, mixedImportQueue, reloadMasterData, setDoughGuideImportApplying, setDoughGuideImportError, setDoughGuideImportPrepared, setShowDoughGuideImport } = deps;
  if (!canImportProfileGuide) {
    toast({
      title: "Profile access required",
      description: "Importing a dough guide changes saved setup profiles.",
      variant: "destructive",
    });
    return;
  }
  if (!acknowledged) {
    setDoughGuideImportError("Please acknowledge the reviewed changes before applying.");
    return;
  }
  setDoughGuideImportApplying(true);
  try {
    const workflow = await loadWorkbookWorkflow();
    const reviewed = await reviewProfileImport("Review dough guide changes", rows
      .filter((row) => row.brand.trim() && row.doughRecipeName.trim() && !(row.wasNullBrand && row.wasNullRecipe))
      .map((row) => ({ ...row, patch: { doughRecipeName: row.doughRecipeName.trim() } })), "dough", doughGuideSourceKeyRef.current);
    if (!reviewed) return;
    const result = workflow.recipeGuideImport.commitDoughGuideImport(rows, acknowledged);
    reviewed.verify();
    void recordImportHistory({
      importType: "dough",
      sourceKey: doughGuideSourceKeyRef.current,
      sourceLabel: "Dough recipe guide",
      status: result.rowsSkippedBothUnmatched > 0 ? "partial" : "complete",
      summary: {
        ...(reviewed.values ? { appliedValues: reviewed.values, persistence: "local-verified" as const } : {}),
        phases: { parse: "deterministic parse", linking: "reviewed recipe links", commit: "committed profile patches" },
        source: { rows: rows.length },
        landed: { rows: result.rowsApplied, profiles: result.profilesUpdated },
        links: { profiles: result.profilesUpdated },
        mismatches: result.rowsSkippedBothUnmatched > 0 ? [`${result.rowsSkippedBothUnmatched} row(s) were not linked to a brand and recipe.`] : [],
        counts: { parsed: rows.length, updated: result.profilesUpdated, skipped: result.rowsSkippedBothUnmatched },
        followUp: result.rowsSkippedBothUnmatched > 0 ? ["Reopen the guide and resolve both unmatched fields."] : [],
      },
    }).catch(() => {});
    reloadMasterData();
    mixedImportQueue.outcome("dough", result.rowsSkippedBothUnmatched > 0 ? "partial" : "applied",
      `${result.rowsApplied} rows verified locally; ${result.rowsSkippedBothUnmatched} skipped. Not a server delivery receipt.`);
    setShowDoughGuideImport(false);
    setDoughGuideImportPrepared(null);
    const skippedNote = result.rowsSkippedBothUnmatched > 0
      ? ` (${result.rowsSkippedBothUnmatched} row${result.rowsSkippedBothUnmatched === 1 ? "" : "s"} skipped — unresolved match)`
      : "";
    toast({
      title: "Dough recipe guide imported",
      description: `Dough assignments updated for ${result.rowsApplied} row${result.rowsApplied === 1 ? "" : "s"} (${result.profilesUpdated} profile${result.profilesUpdated === 1 ? "" : "s"})${skippedNote}.`,
    });
  } catch (err) {
    setDoughGuideImportError(err instanceof Error ? err.message : "Import failed. Please try again.");
  } finally {
    setDoughGuideImportApplying(false);
  }
}

export type HandleSpecPhotoImportDeps = {
canImportSpec: boolean;
canUseAiTools: boolean;
finishSpecImportOutcome: (outcome: "success" | "failure" | "incomplete") => void;
setShowSpecImport: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportError: React.Dispatch<React.SetStateAction<string | null>>;
setSpecImportLoading: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportPrepared: React.Dispatch<React.SetStateAction<SpecImportPrepared | null>>;
setSpecImportProgress: React.Dispatch<React.SetStateAction<{ done: number; total: number } | null>>;
setSpecPhotoFiles: React.Dispatch<React.SetStateAction<File[]>>;
specImportAbortRef: React.RefObject<AbortController | null>;
specImportBuffersRef: React.RefObject<ArrayBuffer[]>;
specImportGenRef: React.RefObject<number>;
specImportSourceNamesRef: React.RefObject<string[]>;
specImportStartedAtRef: React.RefObject<number | null>;
specPhotoFiles: File[];
};

export async function handleSpecPhotoImport(deps: HandleSpecPhotoImportDeps) {
  const { canImportSpec, canUseAiTools, finishSpecImportOutcome, setShowSpecImport, setSpecImportError, setSpecImportLoading, setSpecImportPrepared, setSpecImportProgress, setSpecPhotoFiles, specImportAbortRef, specImportBuffersRef, specImportGenRef, specImportSourceNamesRef, specImportStartedAtRef, specPhotoFiles } = deps;
  if (!canImportSpec || !canUseAiTools || specPhotoFiles.length === 0) {
    if (specPhotoFiles.length > 0 && !canUseAiTools) {
      toast({
        title: "AI access required",
        description: "Photo transcription is available only to users with AI tools access.",
        variant: "destructive",
      });
    }
    return;
  }
  const files = specPhotoFiles.slice(0, (await loadWorkbookWorkflow()).specImport.MAX_SPEC_IMPORT_FILES);
  finishSpecImportOutcome("incomplete");
  specImportStartedAtRef.current = typeof performance === "undefined" ? Date.now() : performance.now();
  const gen = ++specImportGenRef.current;
  specImportAbortRef.current?.abort();
  const controller = new AbortController();
  specImportAbortRef.current = controller;
  setSpecImportPrepared(null);
  specImportBuffersRef.current = [];
  specImportSourceNamesRef.current = [];
  setSpecImportError(null);
  setSpecImportProgress(files.length > 1 ? { done: 0, total: files.length } : null);
  setSpecImportLoading(true);
  setShowSpecImport(true);
  try {
    const images = [];
    for (let i = 0; i < files.length; i++) {
      images.push(await encodeSpecPhoto(files[i]));
      if (gen === specImportGenRef.current) setSpecImportProgress({ done: i + 1, total: files.length });
    }
    const transcription = await requestParseSpecImages({ images }, controller.signal);
    if (gen !== specImportGenRef.current) return;
    if (!transcription.workbookText.trim()) throw new Error(transcription.note || "No readable spec-sheet text was found.");
    const prepared = await (await loadWorkbookWorkflow()).specImport.prepareSpecImportFromText(
      transcription.workbookText,
      files.map((file) => file.name).join(", "),
      controller.signal,
    );
    if (gen !== specImportGenRef.current) return;
    prepared.sourceNames = files.map((file) => file.name).filter(Boolean);
    if (transcription.note) prepared.note = [prepared.note, transcription.note].filter(Boolean).join(" ");
    setSpecImportPrepared(prepared);
    setSpecPhotoFiles([]);
  } catch (err) {
    if (gen === specImportGenRef.current) {
      finishSpecImportOutcome(
        controller.signal.aborted || (err instanceof Error && err.name === "AbortError")
          ? "incomplete"
          : "failure",
      );
      setSpecImportError(err instanceof Error ? err.message : "Could not read or interpret those photos.");
    }
  } finally {
    if (gen === specImportGenRef.current) {
      setSpecImportLoading(false);
      setSpecImportProgress(null);
    }
  }
}

export type DeprecatedLocalRemoveStaleReferenceDeps = {
buildSyncPayload: (ds: DayState) => SyncPayload;
isRecipeNameCategory: boolean;
mergeCategory: "ingredients" | "mixes" | "dough" | "sauce" | "cheese" | "brandflavor";
mergePoolLabel: "Mix Recipes" | "Dough Recipes" | "Sauce Recipes" | "Cheese Recipes";
mergeTarget: string;
noteChange: (type: MasterDataChangeType, description: string, before: Record<string, string>) => void;
pushTodayCanonical: (payload: SyncPayload) => Promise<Response>;
refreshAfterMerge: () => void;
serverCheeseNames: string[];
serverDoughNames: string[];
serverMixNames: string[];
serverSauceNames: string[];
setMergeBusy: React.Dispatch<React.SetStateAction<boolean>>;
setMergeError: React.Dispatch<React.SetStateAction<string>>;
setMergeSources: React.Dispatch<React.SetStateAction<string[]>>;
setMergeTarget: React.Dispatch<React.SetStateAction<string>>;
};

export async function deprecatedLocalRemoveStaleReference(deps: DeprecatedLocalRemoveStaleReferenceDeps, name: string): Promise<void> {
  const { buildSyncPayload, isRecipeNameCategory, mergeCategory, mergePoolLabel, mergeTarget, noteChange, pushTodayCanonical, refreshAfterMerge, serverCheeseNames, serverDoughNames, serverMixNames, serverSauceNames, setMergeBusy, setMergeError, setMergeSources, setMergeTarget } = deps;
  if (!isRecipeNameCategory) return;
  const category = mergeCategory as RecipeNameMergeCategory;
  const nameCi = name.trim().toLowerCase();
  const poolCi = new Set(
    [...serverDoughNames, ...serverSauceNames, ...serverCheeseNames, ...serverMixNames].map(
      (n) => n.trim().toLowerCase(),
    ),
  );
  if (poolCi.has(nameCi)) {
    toast({
      title: "Can't remove a real recipe here",
      description: `"${name}" exists as a recipe in Manage Lists. Delete it from its own section there instead.`,
      variant: "destructive",
    });
    return;
  }
  setMergeBusy(true);
  setMergeError("");
  const before = captureMasterDataSnapshot();
  try {
    const affectedRunIds = removeStaleRecipeReference(category, name);
    // Advance the edit stamp on every run the removal touched so the push
    // below wins the per-run lost-update guard (same reasoning as a merge —
    // otherwise a stale peer resurrects the cleared selection).
    if (affectedRunIds.length > 0) {
      const stamp = Date.now();
      const upd = loadRunValuesUpdated();
      for (const id of affectedRunIds) upd[id] = stamp;
      saveRunValuesUpdated(upd);
    }
    // Drop the removed name from any in-progress merge selection.
    setMergeSources((s) => s.filter((n) => n.trim().toLowerCase() !== nameCi));
    if (mergeTarget.trim().toLowerCase() === nameCi) setMergeTarget("");
    refreshAfterMerge();
    // Push immediately (with the deletion tombstone) so an incoming sync
    // pull's additive union can't re-add the removed name.
    try {
      await pushTodayCanonical(buildSyncPayload(loadDayState()));
    } catch {
      // Non-fatal: the tombstone is persisted locally and rides the next push.
    }
    noteChange("remove", `Removed old reference "${name}" (${mergePoolLabel})`, before);
    toast({
      title: "Old reference removed",
      description: `"${name}" was cleared from runs, saved setups, templates and history.`,
    });
  } finally {
    setMergeBusy(false);
  }
}

export type HandleSpecAiFallbackDeps = {
canUseAiTools: boolean;
setSpecImportAiRetryCount: React.Dispatch<React.SetStateAction<number>>;
setSpecImportError: React.Dispatch<React.SetStateAction<string | null>>;
setSpecImportLoading: React.Dispatch<React.SetStateAction<boolean>>;
setSpecImportPrepared: React.Dispatch<React.SetStateAction<SpecImportPrepared | null>>;
specImportAbortRef: React.RefObject<AbortController | null>;
specImportAiRetryCount: number;
specImportBuffersRef: React.RefObject<ArrayBuffer[]>;
specImportGenRef: React.RefObject<number>;
specImportPrepared: SpecImportPrepared | null;
specImportSourceNamesRef: React.RefObject<string[]>;
};

export async function handleSpecAiFallback(deps: HandleSpecAiFallbackDeps) {
  const { canUseAiTools, setSpecImportAiRetryCount, setSpecImportError, setSpecImportLoading, setSpecImportPrepared, specImportAbortRef, specImportAiRetryCount, specImportBuffersRef, specImportGenRef, specImportPrepared, specImportSourceNamesRef } = deps;
  const baseline = specImportPrepared;
  const buffers = specImportBuffersRef.current;
  if (
    !canUseAiTools ||
    !baseline?.unresolved?.length ||
    buffers.length === 0 ||
    specImportAiRetryCount >= 1
  ) return;
  setSpecImportAiRetryCount((count) => count + 1);
  const gen = ++specImportGenRef.current;
  specImportAbortRef.current?.abort();
  const controller = new AbortController();
  specImportAbortRef.current = controller;
  setSpecImportLoading(true);
  setSpecImportError(null);
  try {
    const workflow = await loadWorkbookWorkflow();
    const retried =
      buffers.length === 1
        ? await workflow.specImport.prepareSpecImport(
            buffers[0].slice(0),
            specImportSourceNamesRef.current[0],
            controller.signal,
            { allowAi: true },
          )
        : await workflow.specImport.prepareSpecImportMulti(
            buffers.map((buffer) => buffer.slice(0)),
            undefined,
            specImportSourceNamesRef.current,
            controller.signal,
            { allowAi: true },
          );
    if (gen !== specImportGenRef.current) return;
    setSpecImportPrepared({
      ...retried,
      sourceNames: baseline.sourceNames,
    });
    if (!retried.unresolved?.length) {
      toast({
        title: "Interpretation retry complete",
        description: "Review the results below. Nothing was applied automatically.",
      });
    }
  } catch (err) {
    if (gen === specImportGenRef.current) {
      const detail = err instanceof Error
        ? err.message
        : "Could not interpret the unresolved import items.";
      setSpecImportError(null);
      setSpecImportPrepared({
        ...baseline,
        note: [
          baseline.note,
          `The bounded AI retry did not complete: ${detail} Previously prepared results remain available for review.`,
        ].filter(Boolean).join("\n"),
        ...(err instanceof Error && err.name === "ParseSpecAuthorizationError"
          ? { aiRetryBlocked: true }
          : {}),
      });
    }
  } finally {
    if (gen === specImportGenRef.current) setSpecImportLoading(false);
  }
}

export type ApplyNamedPoolChangeDeps = {
dayStateRef: React.RefObject<DayState>;
form: UseFormReturn<FormValues>;
handleSetupProfileSaved: (brand: string, flavor: string, savedValues?: FormValues, sharedRefreshGeneration?: number) => Promise<void>;
namedPoolSnapRef: React.RefObject<{ dough: Map<string, string> | null; sauce: Map<string, string> | null; }>;
persistOpenPendingRunSnapshotUpdates: (updates: Record<string, unknown>, options?: { pushCanonicalIfUnchanged?: boolean; expectedRunId?: string; }) => Promise<void>;
propagateRecipeRowsToPendingRuns: (recipeName: string, rows: ReadonlyArray<{ ingredient: string; lbs: number; }>, kind?: "cheese" | "mix" | "dough" | "sauce", previousPoolSignature?: string) => Promise<void>;
propagateSigRef: React.RefObject<Map<string, string>>;
replaceDough: UseFieldArrayReturn<FormValues, "doughRecipe">["replace"];
replaceFrontline: UseFieldArrayReturn<FormValues, "frontlineRecipe">["replace"];
screenMode: string | null;
sharedRecipeRefreshGenerationRef: React.RefObject<number>;
};

export async function applyNamedPoolChange(deps: ApplyNamedPoolChangeDeps, 
  kind: "dough" | "sauce",
  list: NamedRecipe[],
  backgroundGeneration?: number,
  acknowledgedNames?: ReadonlySet<string>,
  initiatingRunId?: string,
) {
  const { dayStateRef, form, handleSetupProfileSaved, namedPoolSnapRef, persistOpenPendingRunSnapshotUpdates, propagateRecipeRowsToPendingRuns, propagateSigRef, replaceDough, replaceFrontline, screenMode, sharedRecipeRefreshGenerationRef } = deps;
  if (screenMode !== null) return;
  const backgroundGenerationIsCurrent = () =>
    backgroundGeneration === undefined
    || backgroundGeneration === sharedRecipeRefreshGenerationRef.current;
  if (!backgroundGenerationIsCurrent()) return;
  const refreshRunId =
    initiatingRunId ?? dayStateRef.current.runs[dayStateRef.current.currentIndex]?.id;
  const onNamedProfileSaved = (brand: string, flavor: string) => {
    // A manager acknowledgement is authoritative even when the profile was
    // already touched by the boot reconciler. Clear the propagation
    // signature and upgrade the queued profile write before the dependent
    // pending-run snapshot is published; otherwise the signature dedupe can
    // make an acknowledged recipe edit look already propagated.
    if (acknowledgedNames && acknowledgedNames.size > 0) {
      const key = canonicalProfileKey(brand, flavor);
      markProfileForceEdited(key, { brand, flavor });
      propagateSigRef.current.delete(key);
    }
    return handleSetupProfileSaved(brand, flavor, undefined, backgroundGeneration);
  };
  const snap = new Map<string, string>();
  const byKey = new Map<string, NamedRecipePoolPatch>();
  for (const r of list) {
    if (r.enabled === false) continue;
    const name = normalizeSelectableName(r.name);
    const key = name.toLowerCase();
    if (!key) continue;
    const rows = normalizeRecipeRowsForCompare(r.components);
    const weight = kind === "dough" ? Number(r.doughballWeightOz ?? 0) : 0;
    const perTray = kind === "dough" ? Number(r.doughballsPerTray ?? 0) : 0;
    const variants = kind === "dough" ? normalizeDoughballVariants(r.doughballVariants) : [];
    // Include customer-assignment fingerprint in the snap so that re-importing
    // a dough procedure (which adds customer entries to variants) triggers the
    // profile fan-out even when recipe rows didn't change.
    const variantSig =
      kind === "dough"
        ? variants
            .map(
              (vr) =>
                `${vr.label}:${(vr.customers ?? []).map((c) => `${c.brand}|${c.flavor}`).join(",")}`,
            )
            .join(";")
        : "";
    snap.set(key, JSON.stringify({ rows, weight, perTray, variantSig }));
    byKey.set(key, {
      name,
      rows,
      ...(weight > 0 ? { doughballWeightOz: weight } : {}),
      ...(perTray > 0 ? { doughballsPerTray: perTray } : {}),
      ...(variants.length > 0 ? { doughballVariants: variants } : {}),
    });
  }
  const refreshLinkedProfiles = async (
    patches: Parameters<typeof refreshNamedRecipeProfilesAndPropagate>[1],
  ) => {
    const acknowledged = patches.filter((patch) =>
      acknowledgedNames?.has(normalizeSelectableName(patch.name).toLowerCase()),
    );
    const passive = patches.filter((patch) =>
      !acknowledgedNames?.has(normalizeSelectableName(patch.name).toLowerCase()),
    );
    const touched = new Map<string, { brand: string; flavor: string }>();
    for (const [selected, options] of [
      [acknowledged, undefined],
      [passive, { emptyRowsOnly: true }],
    ] as const) {
      if (selected.length === 0) continue;
      const refreshed = await refreshNamedRecipeProfilesAndPropagate(
        kind,
        selected,
        options,
        onNamedProfileSaved,
      );
      for (const profile of refreshed) {
        touched.set(
          `${profile.brand.trim().toLowerCase()}__${profile.flavor.trim().toLowerCase()}`,
          profile,
        );
      }
    }
    return [...touched.values()];
  };
  const prev = namedPoolSnapRef.current[kind];
  namedPoolSnapRef.current[kind] = snap;
  if (prev === null) {
    // A pool snapshot observed during boot or from another browser is
    // passive evidence. It may backfill missing rows, but populated profile
    // rows remain authoritative; only an acknowledged manager save may
    // replace them. This prevents an older peer bootstrap from undoing a
    // newer recipe edit.
    const patches = [...byKey.values()].filter((p) => p.rows.length > 0);
    if (patches.length > 0) {
      await refreshLinkedProfiles(patches);
      if (!backgroundGenerationIsCurrent()) return;
    }
    return;
  }
  const changed: NamedRecipePoolPatch[] = [];
  for (const [key, sig] of snap) {
    if (
      acknowledgedNames?.has(key)
      || (prev.get(key) !== undefined && prev.get(key) !== sig)
    ) {
      changed.push(byKey.get(key)!);
    }
  }
  if (changed.length === 0) return;
  let formUpdated = false;
  const touched = await orchestrateSharedRecipeRefresh({
    getCurrentRun: () => dayStateRef.current.runs[dayStateRef.current.currentIndex],
    initiatingRunId: refreshRunId,
    refreshProfiles: () => refreshLinkedProfiles(changed),
    refreshOpenForm: async () => {
      if (!backgroundGenerationIsCurrent()) return;
      const liveRun = dayStateRef.current.runs[dayStateRef.current.currentIndex];
      if (!liveRun || liveRun.id !== refreshRunId) return;
      const persistedRun = liveRun
        ? loadDayState().runs.find((run) => run.id === liveRun.id)
        : undefined;
      if (!isSharedRecipeRefreshEligible(liveRun) || !isSharedRecipeRefreshEligible(persistedRun)) return;
      const linkedRaw = kind === "dough" ? form.getValues("doughRecipeName") : form.getValues("frontlineRecipeName");
      const linked = String(linkedRaw ?? "").trim().toLowerCase();
      const hit = linked
        ? changed.find((c) => c.name.trim().toLowerCase() === linked)
        : undefined;
      const openRunUpdates: Record<string, unknown> = {};
      if (hit) {
        const curRows = (kind === "dough" ? form.getValues("doughRecipe") : form.getValues("frontlineRecipe")) ?? [];
        const copy = hit.rows.map((row) => ({ ...row }));
        if (!recipeRowsEqual(curRows, copy)) {
          if (kind === "dough") {
            form.setValue("doughRecipe", copy, { shouldDirty: true });
            replaceDough(copy);
          } else {
            form.setValue("frontlineRecipe", copy, { shouldDirty: true });
            replaceFrontline(copy);
          }
          formUpdated = true;
        }
        openRunUpdates[kind === "dough" ? "doughRecipe" : "frontlineRecipe"] = copy;
      }
      if (!hit) return;
      // Weight/per-tray are per-flavor — pool values only fill a blank form,
      // never overwrite a value the profile/operator already set.
      const wantW = hit.doughballWeightOz ?? 0;
      if (kind === "dough" && wantW > 0 && !(Number(form.getValues("targetDoughballWeight") ?? 0) > 0)) {
        form.setValue("targetDoughballWeight", wantW, { shouldDirty: true });
        formUpdated = true;
      }
      const wantTray = hit.doughballsPerTray ?? 0;
      if (kind === "dough" && wantTray > 0 && !(Number(form.getValues("doughballsPerTray") ?? 0) > 0)) {
        form.setValue("doughballsPerTray", wantTray, { shouldDirty: true });
        formUpdated = true;
      }
      if (Object.keys(openRunUpdates).length > 0) {
        if (!backgroundGenerationIsCurrent()) return;
        await persistOpenPendingRunSnapshotUpdates(openRunUpdates, {
          expectedRunId: refreshRunId,
        });
      }
    },
  });
  if (!backgroundGenerationIsCurrent()) return;
  for (const recipe of changed) {
    await propagateRecipeRowsToPendingRuns(
      recipe.name,
      recipe.rows,
      kind,
      prev.get(recipe.name.trim().toLowerCase()),
    );
  }
  if (!formUpdated && touched.length === 0) return;
  const label = kind === "dough" ? "dough" : "sauce";
  toast({
    title: changed.length === 1 ? `Shared ${label} recipe "${changed[0].name}" updated` : `Shared ${label} recipes updated`,
    description: formUpdated
      ? "This run's recipe was refreshed to match."
      : `${touched.length} saved setup${touched.length === 1 ? "" : "s"} refreshed to match.`,
  });
}
