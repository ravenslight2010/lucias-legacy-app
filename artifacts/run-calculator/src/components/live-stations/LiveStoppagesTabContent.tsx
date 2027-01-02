import { memo } from "react";
import { useHomeTabCtx } from "../../contexts/HomeTabCtx";
import {
  fmtElapsed,
  fmtTime,
  fmtClock,
} from "../../utils";
import ApplicatorEvidenceReview from "../../components/ApplicatorEvidenceReview";
import { RecipeShareButtons } from "../../components/RecipeShareButtons";
import AlertSettingsDialog from "../../components/AlertSettingsDialog";
import { SetupRecipesRoleGate } from "../../components/SetupRecipesRoleGate";
import { TickBar } from "../../components/TickBar";
import { LineSetupRoleGate } from "../../components/LineSetupRoleGate";
import { DoughRoleGate } from "../../components/DoughRoleGate";
import { useFreezerPullItems } from "../../hooks/useFreezerPullItems";
import { useDropdownScrollKeeper } from "../../hooks/useDropdownScrollKeeper";
import { useSupervisorPin } from "../../hooks/useSupervisorPin";
import { updateSupervisorPin } from "../../supervisorPinApi";
import { useMixes } from "../../hooks/useMixes";
import { useOptimisticMixUpdates } from "../../hooks/useOptimisticMixUpdates";
import { useIngredients } from "../../hooks/useIngredients";
import FillMissingPanel from "../../components/FillMissingPanel";
import ReportIssueDialog from "../../components/ReportIssueDialog";
// showAppNotification is imported from useNotifications to fire sauce push alerts
import { showAppNotification } from "../../hooks/useNotifications";
import { usePendingResetSummary } from "../../hooks/usePendingResetCount";
import { useUnreviewedIncidentSummary } from "../../hooks/useUnreviewedIncidentCount";
import { useProductionRules } from "../../hooks/useProductionRules";
import { useLiveRun } from "../../contexts/LiveRunContext";
import {
  Factory,
  Layers,
  Clock,
  Droplets,
  ClipboardList,
  LifeBuoy,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Pencil,
  Check,
  CheckSquare,
  Play,
  Pause,
  Square,
  Timer,
  Trash2,
  Eraser,
  X,
  BarChart2,
  CheckCircle2,
  Lock,
  KeyRound,
  ShieldCheck,
  Settings,
  Download,
  Upload,
  FileSpreadsheet,
  Printer,
  History,
  FileText,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  GripVertical,
  Maximize2,
  Minimize2,
  TrendingUp,
  MessageSquare,
  Monitor,
  ExternalLink,
  OctagonX,
  TrendingDown,
  CircleDot,
  Sparkles,
  CalendarPlus,
  Compass,
  RotateCcw,
  FlaskConical,
  CalendarDays,
  ListChecks,
  PauseCircle,
  Share2,
  Copy,
  Activity,
  Package,
  Warehouse,
  Boxes,
  Menu,
  LogOut,
  Bell,
  Snowflake,
  Zap,
  MoveDown,
  Blend,
  ClipboardCheck,
  Users,
  Truck,
  RefreshCw,
  MapPin,
} from "lucide-react";
import { useAuth } from "@/useAuth";
import type { ImportParseResult } from "@/utils/runExcel";
import { loadWorkbookWorkflow } from "@/workbookWorkflow";
import { buildCaseUpdateOffers, defaultCaseUpdateAccepted, caseUpdateWarningLine, type CaseUpdateOffer } from "@/importCaseUpdates";
import {
  PENDING_DUPLICATE_REVIEW_SCAN,
  loadPendingDuplicateReview,
  pendingDuplicateReviewAfterResolution,
  savePendingDuplicateReview,
} from "@/pendingDuplicateReview";
import type { ImportCommit } from "@/components/ExcelImportDialog";
import { CameraFilePicker } from "@/components/CameraFilePicker";
import { ConfirmDeleteButton } from "@/components/ConfirmDeleteButton";
import type { SpecImportPrepared } from "@/specImport";
import { requestParseSpecImages } from "@/parseSpecSheet";
import type { ExportSelection } from "@/specExport";
import { mergeSpecAliases, cleanSpecNamedRecipeName, findSpecImportNamedRecipeFamilyMatch, specImportNamedRecipeNamesEqual, specImportRecipeHasUsablePoolData, type ParsedSpecImport, type SpecImportAlias } from "@workspace/spec-import";
import type { PremixImportPrepared } from "@/premixImport";
import type { ShippingImportPrepared } from "@/shippingImport";
import type { SauceGuideImportPrepared, DoughGuideImportPrepared } from "@/recipeGuideImport";
import type { ShippingPatch } from "@workspace/shipping-import";
import { saveShippingGuide, buildShippingGuideLabel } from "@/savedShippingGuides";
import { deriveSourceKey, fetchSavedSpecSheets } from "@/savedSpecSheets";
import type { PremixFreezerPull } from "@workspace/premix-import";
import CheeseReconcilePanel from "@/components/CheeseReconcilePanel";
import { useDieLineDefaults } from "../../hooks/useDieLineDefaults";
import type { CheeseImportPrepared } from "@/cheeseImport";
import { useCheeseRecipes } from "@/hooks/useCheeseRecipes";
import type { CheeseRecipe, CheeseComponent } from "@workspace/cheese-recipes";
import {
  cheesePerFlavorComponentOz,
  repointCheeseRecipesForBrandMerge,
  repointCheeseRecipesForFlavorMerge,
  repointCheeseRecipeIngredients,
  backfillCheeseRecipeFromMergedSources,
  specCheeseDraftToRecipe,
  addCheeseRecipesIfAbsentByName,
} from "@workspace/cheese-recipes";
import { fetchCheeseRecipes, saveCheeseRecipes, deleteCheeseRecipes } from "@/cheeseRecipes";
import { useNamedRecipes } from "@/hooks/useNamedRecipes";
import { addNamedRecipesToServerIfAbsent, fetchNamedRecipes, saveNamedRecipes, deleteNamedRecipes } from "@/namedRecipes";
import { namedRecipeFromDraft, repointNamedRecipeIngredients, backfillNamedRecipeFromMergedSources, planNameConsolidation, matchDoughballVariant, normalizeDoughballVariants, applyDoughCustomerAssignmentsToVariants, doughballVariantLabelKey, SPEC_STATIC_CUSTOMER_ASSIGNMENTS, type DoughballVariant, type NamedRecipe, type NamedRecipeTag } from "@workspace/named-recipes";
import { fetchSpecImportAliases, saveSpecImportAliases, learnSpecImportAliasesForNameChange, learnRecipeNameChangeAliases, learnIngredientChangeAliases, maybeLearnIngredientRename, maybeLearnTypeRename } from "@/specImportAliases";
import { refreshPhotoAliasesCache } from "@/photoAliasesStore";

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import SetupProfileEditor from "@/components/SetupProfileEditor";
import LineMapDashboard from "@/components/LineMapDashboard";
import { noteBreadcrumb, getLastActionBeforeLoad } from "@/reloadBreadcrumbs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
export const LiveStoppagesTabContent = memo(function LiveStoppagesTabContent() {
  const hx = useHomeTabCtx();
  const {
    activeStopId, confirmDeleteStopId, currentRun, dayState,
    deleteStop, endStop, runStatus, setConfirmDeleteStopId,
    setEditingStop, setManualStopEnd, setManualStopNotes, setManualStopReason,
    setManualStopStart, setManualStopType, setShowManualStopDialog, setShowStopDialog,
    setStopNotes, setStopReason,
  } = hx;

  const { nowTime } = useLiveRun();
  return (
    <>
                {/* ── Stoppage Log ──
                    Shows the WHOLE day's events across ALL runs (grouped per
                    run), not just the current run — otherwise a pause logged on
                    a run that has since ended silently disappears from this
                    screen and it looks like nothing was recorded. */}
                {currentRun && (() => {
                  const runGroups = dayState.runs
                    .map((r: any, i: any) => ({ run: r, idx: i, stops: r.stoppages ?? [] }))
                    .filter((g: any) => g.stops.length > 0);
                  const allStops = runGroups.flatMap((g: any) => g.stops);
                  const hasActiveRun = !!currentRun.startedAt && !currentRun.endedAt;
                  if (allStops.length === 0 && !hasActiveRun) return null;
                  const stopOnlyMs = allStops.filter((s: any) => s.endedAt && s.type !== "pause").reduce((acc: any, s: any) => acc + (s.endedAt! - s.startedAt), 0);
                  const noReasonCount = allStops.filter((s: any) => !s.reason.trim()).length;
                  return (
                    <div
                      data-testid="stoppage-log"
                      className="mb-5 rounded-lg border border-border/50 bg-card/40 overflow-hidden"
                    >
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30">
                        <div className="flex items-center gap-2">
                          <OctagonX className="w-4 h-4 text-orange-400 shrink-0" />
                          <span className="text-sm font-semibold">Stoppage Log</span>
                          {allStops.length > 0 && <span className="text-xs text-muted-foreground">{allStops.length} event{allStops.length !== 1 ? "s" : ""}</span>}
                          {noReasonCount > 0 && (
                            <span className="text-xs font-semibold text-amber-400 animate-pulse">{noReasonCount} need reason</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {stopOnlyMs > 0 && (
                            <span className="text-xs text-orange-800 dark:text-orange-400 font-semibold">
                              {fmtTime(stopOnlyMs / 1000)} down
                            </span>
                          )}
                          {activeStopId && (runStatus === "running" || runStatus === "paused") && (
                            <button
                              type="button"
                              onClick={endStop}
                              className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-orange-600 hover:bg-orange-500 text-white text-xs font-semibold transition-colors animate-pulse"
                            >
                              <CircleDot className="w-3 h-3" /> End Stop
                            </button>
                          )}
                          {!activeStopId && (
                            <button
                              type="button"
                              onClick={() => { setStopReason(""); setStopNotes(""); setShowStopDialog(true); }}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-orange-700/60 text-foreground hover:bg-orange-100/80 dark:hover:bg-orange-950/40 text-xs font-semibold transition-colors"
                            >
                              <Plus className="w-3 h-3" /> Log Stop
                            </button>
                          )}
                          {hasActiveRun && (
                            <button
                              type="button"
                              onClick={() => {
                                const now = new Date();
                                const pad = (n: number) => String(n).padStart(2, "0");
                                const local = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
                                setManualStopType("stop");
                                setManualStopReason("");
                                setManualStopNotes("");
                                setManualStopStart(local);
                                setManualStopEnd("");
                                setShowManualStopDialog(true);
                              }}
                              className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border/60 text-muted-foreground hover:bg-muted/50 text-xs font-semibold transition-colors"
                              title="Add a past event you couldn't log at the time"
                            >
                              <CalendarPlus className="w-3 h-3" /> Add Past
                            </button>
                          )}
                        </div>
                      </div>
                      {allStops.length === 0 ? (
                        <p className="text-xs text-muted-foreground text-center py-4">No events recorded yet. Pauses and stops are logged automatically.</p>
                      ) : (
                        <div>
                          {runGroups.map((group: any) => (
                          <div key={group.run.id}>
                          <div className="flex items-center gap-2 px-4 py-1.5 bg-muted/30 border-y border-border/20">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground truncate">
                              {(`${group.run.brand ?? ""}${group.run.flavor ? ` – ${group.run.flavor}` : ""}`.trim()) || `Run ${group.idx + 1}`}
                            </span>
                            {group.idx === dayState.currentIndex && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-orange-800 dark:text-orange-400 shrink-0">Current</span>
                            )}
                          </div>
                          <div className="divide-y divide-border/20">
                          {[...group.stops].reverse().map((stop: any) => {
                            const isPause = stop.type === "pause";
                            const isManual = stop.type === "manual";
                            const dur = stop.endedAt ? (stop.endedAt - stop.startedAt) / 1000 : null;
                            const isActive = !stop.endedAt;
                            const noReason = !stop.reason.trim();
                            const rowBackground = isActive && !isPause
                              ? "bg-orange-100/70 dark:bg-orange-950/20"
                              : !isActive && isManual
                                ? "bg-violet-50/70 dark:bg-transparent"
                                : !isActive && !isPause
                                  ? "bg-orange-50/70 dark:bg-transparent"
                                  : isActive
                                    ? "bg-blue-100/70 dark:bg-blue-950/20"
                                    : "";
                            return (
                              <div key={stop.id} className={`flex items-start gap-3 px-4 py-2.5 text-sm ${rowBackground}`}>
                                <div className="mt-0.5 shrink-0">
                                  {isPause
                                    ? <PauseCircle className={`w-3.5 h-3.5 text-blue-700 dark:text-blue-400 ${isActive ? "animate-pulse" : ""}`} />
                                    : <OctagonX className={`w-3.5 h-3.5 ${isActive ? "text-orange-800 dark:text-orange-400 animate-pulse" : "text-orange-800 dark:text-orange-400"}`} />
                                  }
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className={`text-[10px] font-semibold uppercase tracking-wider ${isPause ? "text-blue-700 dark:text-blue-400" : isManual ? "text-violet-700 dark:text-violet-300" : "text-orange-800 dark:text-orange-400/70"}`}>
                                      {isPause ? "Pause" : isManual ? "Manual" : "Stop"}
                                    </span>
                                    {noReason ? (
                                      <button
                                        type="button"
                                        onClick={() => setEditingStop({ ...stop })}
                                        className="text-xs italic text-amber-800 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-300 transition-colors"
                                      >
                                        No reason — tap to add
                                      </button>
                                    ) : (
                                      <span className="text-xs font-medium">{stop.reason}</span>
                                    )}
                                    {stop.notes && <span className="text-xs text-foreground">— {stop.notes}</span>}
                                  </div>
                                  <div className="text-[10px] text-foreground mt-0.5">
                                    {fmtClock(stop.startedAt)}{stop.endedAt ? ` → ${fmtClock(stop.endedAt)}` : " (ongoing)"}
                                  </div>
                                </div>
                                <span className={`text-xs font-semibold tabular-nums shrink-0 mt-0.5 ${isActive ? (isPause ? "text-blue-700 dark:text-blue-400" : "text-orange-800 dark:text-orange-400") : "text-foreground"}`}>
                                  {dur !== null ? fmtTime(dur) : fmtElapsed(nowTime.getTime() - stop.startedAt)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setEditingStop({ ...stop })}
                                  className="text-muted-foreground/40 hover:text-foreground transition-colors shrink-0 mt-0.5"
                                  title="Edit"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                {confirmDeleteStopId === stop.id ? (
                                  <div className="flex items-center gap-1 shrink-0 mt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => { deleteStop(stop.id); setConfirmDeleteStopId(null); }}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-destructive/80 hover:bg-destructive text-white font-semibold transition-colors"
                                    >Del</button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteStopId(null)}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-muted/60 hover:bg-muted text-muted-foreground font-semibold transition-colors"
                                    >No</button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteStopId(stop.id)}
                                    className="text-muted-foreground/30 hover:text-destructive transition-colors shrink-0 mt-0.5"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                          </div>
                          </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
    </>
  );
});
