// The Home context intentionally remains a broad, application-owned runtime bag.
// The JSX moved here is kept behavior-identical to its original implementation.
// @ts-nocheck
import { useEffect, useRef, type ReactElement } from "react";
import { useHomeCtx } from "../contexts/HomeCtx";
import type { DayBreaks, FormValues } from "../types";
import WeekBoard from "../scheduleBoard/WeekBoard";
import { getLineStopTime } from "../factoryDataSync";

export default function ScheduledDaysDialog(): ReactElement | null {
  const {
    DialogLayerProvider,
    HOME_DIALOG_OVERLAY_CLASS,
    setShowScheduleDialog,
    role,
    HOME_DIALOG_CARD_SCROLL_CLASS,
    scheduleView,
    canManageFactorySettings,
    moveRun,
    clientId,
    CalendarPlus,
    X,
    isManager,
    scheduledDays,
    runValuesById,
    scheduledAttentionState,
    scheduledLoadError,
    refreshScheduledDays,
    ScheduledRecipeWarningCard,
    openSetupEditor,
    todayStr,
    todayPlannedRunCount,
    openScheduleEditor,
    Pencil,
    scheduleError,
    expandedScheduleDay,
    scheduleSwapAvailability,
    scheduleMoveDate,
    setExpandedScheduleDay,
    ChevronDown,
    setScheduleDeleteConfirm,
    setScheduleError,
    scheduleMove,
    setScheduleMove,
    setScheduleSwapAvailability,
    tomorrowStr,
    setScheduleMoveDate,
    checkScheduleSwapEligibility,
    ArrowRight,
    scheduleDeleteConfirm,
    scheduleDeletingDate,
    deleteScheduledDay,
    Trash2,
    scheduleMoving,
    setScheduleMoving,
    performScheduleSwap,
    performScheduleMove,
    setSetupEditorBrand,
    setSetupEditorFlavor,
    setSetupEditorOpen,
    Plus,
    setScheduleView,
    ChevronLeft,
    scheduleEditorDate,
    Popover,
    scheduleCalendarOpen,
    setScheduleCalendarOpen,
    PopoverTrigger,
    Button,
    scheduleEditorIsLiveDay,
    CalendarDays,
    PopoverContent,
    Calendar,
    setScheduleEditorDate,
    scheduleBreakSummary,
    isSupervisor,
    scheduleBreaksExpanded,
    setScheduleBreaksExpanded,
    scheduleEditorBreaks,
    TouchSelect,
    setScheduleEditorBreaks,
    scheduleEditorRuns,
    isValidLocalTime,
    calculateDayTimeline,
    productionStartTime,
    buildProgressAwareTimelineRuns,
    scheduleEditorBaselineLoading,
    scheduleEditorLoadedRunsRef,
    scheduleWriteAcknowledgementVersion,
    selectScheduleEditorDate,
    dayState,
    currentRunId,
    form,
    loadRunValues,
    scheduleEditorRunValues,
    fmtClock,
    RunEstimateBasis,
    scheduleImportInputRef,
    Upload,
    handleScheduleImportFile,
    genId,
    setScheduleEditorRuns,
    setScheduleEditorRunValues,
    DEFAULT_VALUES,
    loadProfile,
    brands,
    brandFlavors,
    setScheduleAdvancedRunId,
    Settings,
    scheduleSaving,
    saveScheduledDay,
    scheduleAdvancedRunId,
    updateAdvancedField,
    dieTypes,
    doughRecipeNames,
    updateAdvancedArray,
    doughIngredients,
    ingredientTypeOptions,
    pepTypes,
    cheeseRecipeNames,
    cheeseIngredients,
    frontlineRecipeNames,
    frontlineIngredients,
  } = useHomeCtx();
  const boardMode = scheduleView === "board" || canManageFactorySettings === false;
  const liveToday = todayStr();
  const liveRuns = dayState?.runs ?? [];
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!boardMode && scheduleView === "list") listHeadingRef.current?.focus();
  }, [boardMode, scheduleView]);
  const refreshKey = JSON.stringify({
    scheduleWriteAcknowledgementVersion,
    scheduled: scheduledDays.map((day) => [day.date, day.revision ?? 0, day.runCount]),
    todayBreaks: dayState?.breaks ?? [],
    todayRuns: liveRuns.map((run) => {
      const values = runValuesById.get(run.id) ?? {};
      return [
        run.id, run.brand, run.flavor, run.subTab, run.startedAt ?? null, run.endedAt ?? null,
        values.casesNeeded, values.dieType, values.allergen,
        values.pizzasPerCase, values.approxLineSpeed, values.crustsPerCycle, values.cycleSpeed,
        values.speedAdjustment, values.freezerTime, values.preTunnelMin, values.postTunnelMin,
        values.pressOvenMin, values.frontlineMin,
        values.tempCycleSpeed, values.tempCrustsPerCycle, values.tempFreezerTime,
      ];
    }),
  });

  return (
          <DialogLayerProvider value={80}>
          <div className={HOME_DIALOG_OVERLAY_CLASS} onClick={() => setShowScheduleDialog(false)}>
            <div role="dialog" aria-modal="true" aria-labelledby="scheduled-days-dialog-title" className={`${HOME_DIALOG_CARD_SCROLL_CLASS} bg-background border border-border rounded-xl shadow-2xl w-full ${boardMode ? "max-w-6xl" : "max-w-md"} flex flex-col`} onClick={e => e.stopPropagation()}>
              {boardMode ? (
                <WeekBoard
                  today={liveToday}
                  canEdit={canManageFactorySettings}
                  productionStart={productionStartTime}
                  lineStopTarget={getLineStopTime()}
                  senderId={clientId?.current ?? ""}
                  onMoveRun={(from, runId, to) => performScheduleMove(from, { runId }, to)}
                  onReorderToday={(runId, delta) => {
                    const idx = liveRuns.findIndex((r) => r.id === runId);
                    if (idx >= 0) moveRun(idx, idx + delta);
                  }}
                  todayLiveOrder={liveRuns.map((r) => r.id)}
                  refreshKey={refreshKey}
                  onOpenDay={canManageFactorySettings ? (date) => openScheduleEditor(date) : undefined}
                  onShowList={canManageFactorySettings ? () => setScheduleView("list") : undefined}
                  onClose={() => setShowScheduleDialog(false)}
                  externalError={scheduleError}
                />
              ) : scheduleView === "list" ? (
                <>
                  <div className="flex items-center gap-2 px-5 py-4 border-b border-border/40">
                    <CalendarPlus className="w-5 h-5 text-primary shrink-0" />
                    <h2 ref={listHeadingRef} tabIndex={-1} id="scheduled-days-dialog-title" className="text-base font-bold flex-1">Scheduled Days</h2>
                    <button type="button" onClick={() => setScheduleView("board")} className="rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted">Week board</button>
                    <button type="button" aria-label="Close scheduled days" onClick={() => setShowScheduleDialog(false)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
                  </div>
                  <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-3 min-h-0">
                    {/* Recipe Setup Needed (managers): upcoming scheduled runs whose
                        brand+flavor has no saved profile (or a profile with no recipe
                        rows). Their reorder demand silently falls back to defaults, so
                        warn managers and let them jump to set the profile up. Lives on
                        the Schedule screen (moved from Warehouse) so the warning sits
                        beside the runs it's about. Detection stays in the shared
                        @workspace/scheduled-recipe-check lib. */}
                    {isManager &&
                      (() => {
                        const scheduledRuns = scheduledDays.flatMap((day) =>
                          (day.runs ?? [])
                            .filter((r) => r.brand)
                            .map((r) => ({
                              date: day.date,
                              brand: r.brand,
                              flavor: r.flavor,
                              casesNeeded: r.casesNeeded,
                            })),
                        );
                        return (
                          <ScheduledRecipeWarningCard
                            scheduledRuns={scheduledRuns}
                            onSetup={(brand, flavor) => {
                              // Opens the standalone Setup Profiles editor
                              // directly on this brand+flavor, instead of
                              // reusing/creating a run — editing the saved
                              // profile never touches the current run.
                              setShowScheduleDialog(false);
                              openSetupEditor(brand, flavor);
                            }}
                          />
                        );
                      })()}
                    {/* Today — the LIVE day. Editing routes through the live
                        day-state path (stamped values + tombstones + push), so
                        changes stick instead of being reverted by the next
                        sync push (e.g. Start Run). */}
                    <div data-testid="schedule-today-card" className="rounded-lg bg-primary/5 border border-primary/30 overflow-hidden">
                      <div className="flex items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            Today — {new Date(todayStr() + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
                          </p>
                          <p className="text-xs text-muted-foreground">{todayPlannedRunCount} run{todayPlannedRunCount !== 1 ? "s" : ""} on today's plan</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openScheduleEditor(todayStr())}
                          className="flex items-center gap-1 px-2 py-1 text-xs rounded-md bg-muted/50 hover:bg-muted border border-border/50 text-muted-foreground hover:text-foreground transition-colors shrink-0"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      </div>
                    </div>
                    {scheduleError && (
                      <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        {scheduleError}
                      </p>
                    )}
                    {scheduledLoadError && (
                      <div role="alert" className="flex items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        <span className="flex-1">{scheduledLoadError}</span>
                        <button
                          type="button"
                          onClick={() => void refreshScheduledDays()}
                          className="shrink-0 rounded border border-destructive/40 px-2 py-1 font-semibold hover:bg-destructive/10"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                    {scheduledDays.length === 0 && scheduledAttentionState === "loading" ? (
                      <div className="py-10 text-center">
                        <p className="text-sm font-medium text-muted-foreground">Loading the saved schedule…</p>
                      </div>
                    ) : scheduledDays.length === 0 && scheduledAttentionState === "unavailable" ? (
                      <div className="py-10 text-center">
                        <p className="text-sm font-medium text-destructive">Schedule unavailable</p>
                        <p className="mt-1 text-xs text-muted-foreground">A failed load is not the same as an empty schedule.</p>
                      </div>
                    ) : scheduledDays.length === 0 ? (
                      <div className="text-center py-10">
                        <CalendarPlus className="w-10 h-10 text-muted-foreground/30 mx-auto mb-3" />
                        <p className="text-sm font-medium text-muted-foreground">No days scheduled yet</p>
                        <p className="text-xs text-muted-foreground/60 mt-1">Pre-plan a future day's runs so they load automatically at midnight.</p>
                      </div>
                    ) : scheduledDays.map(day => {
                      const isExpanded = expandedScheduleDay === day.date;
                      const moveChoice = scheduleSwapAvailability?.from === day.date
                        && scheduleSwapAvailability.to === scheduleMoveDate
                        ? scheduleSwapAvailability
                        : null;
                      const destinationAlreadyScheduled = !!moveChoice
                        && !moveChoice.checking
                        && moveChoice.sourceScheduled
                        && moveChoice.destinationScheduled;
                      return (
                        <div key={day.date} data-testid={`schedule-day-${day.date}`} className="rounded-lg bg-muted/30 border border-border/50 overflow-hidden">
                          {/* ── Header row ── */}
                          <div className="flex items-center justify-between gap-3 p-3">
                            <button
                              type="button"
                              className="flex items-center gap-2 min-w-0 flex-1 text-left"
                              onClick={() => setExpandedScheduleDay(isExpanded ? null : day.date)}
                            >
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">
                                  {new Date(day.date + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
                                </p>
                                <p className="text-xs text-muted-foreground">{day.runCount} run{day.runCount !== 1 ? "s" : ""} planned</p>
                              </div>
                            </button>
                            <div className="flex gap-1.5 shrink-0 items-center">
                              <button
                                type="button"
                                data-testid={`move-day-${day.date}`}
                                onClick={() => {
                                  setScheduleDeleteConfirm(null);
                                setScheduleError(null);
                                  if (scheduleMove?.from === day.date && scheduleMove.runId === null) {
                                    setScheduleMove(null);
                                    setScheduleSwapAvailability(null);
                                  } else {
                                    setScheduleMove({ from: day.date, runId: null });
                                    const nextDate = tomorrowStr();
                                    setScheduleMoveDate(nextDate);
                                    void checkScheduleSwapEligibility(day.date, nextDate);
                                  }
                                }}
                                className="flex items-center gap-1 px-2 py-1 text-xs rounded-md bg-muted/50 hover:bg-muted border border-border/50 text-muted-foreground hover:text-foreground transition-colors"
                              >
                                <ArrowRight className="w-3 h-3" /> Move
                              </button>
                              <button
                                type="button"
                                onClick={() => openScheduleEditor(day.date)}
                                className="flex items-center gap-1 px-2 py-1 text-xs rounded-md bg-muted/50 hover:bg-muted border border-border/50 text-muted-foreground hover:text-foreground transition-colors"
                              >
                                <Pencil className="w-3 h-3" /> Edit
                              </button>
                              {scheduleDeleteConfirm === day.date ? (
                                <span className="flex gap-1 items-center">
                                  <button
                                    type="button"
                                    disabled={scheduleDeletingDate === day.date}
                                    className="px-2 py-1 text-xs rounded-md bg-destructive text-destructive-foreground font-semibold hover:bg-destructive/80 disabled:opacity-50 transition-colors"
                                    onMouseDown={() => deleteScheduledDay(day.date)}
                                  >
                                    {scheduleDeletingDate === day.date ? "Deleting…" : "Yes"}
                                  </button>
                                  <button type="button" className="px-2 py-1 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80 transition-colors" onMouseDown={() => setScheduleDeleteConfirm(null)}>No</button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setScheduleDeleteConfirm(day.date)}
                                  className="p-1 rounded-md text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {/* ── Move whole-day panel ── */}
                          {scheduleMove?.from === day.date && scheduleMove.runId === null && (
                            <div className="border-t border-border/40 px-3 py-2.5 bg-primary/5">
                              <label className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground block mb-1.5">Move all runs to</label>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="date"
                                  value={scheduleMoveDate}
                                  min={todayStr()}
                                  onChange={e => {
                                    const nextDate = e.target.value;
                                    setScheduleMoveDate(nextDate);
                                    void checkScheduleSwapEligibility(day.date, nextDate);
                                  }}
                                  className="w-full sm:flex-1 h-10 sm:h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-xs outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                              {moveChoice?.checking ? (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <p className="text-xs text-muted-foreground" role="status">Checking destination options…</p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setScheduleMove(null);
                                      setScheduleSwapAvailability(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : moveChoice && !moveChoice.sourceScheduled ? (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <p className="text-xs text-muted-foreground" role="status">The source schedule is no longer available. Refresh before moving it.</p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setScheduleMove(null);
                                      setScheduleSwapAvailability(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : destinationAlreadyScheduled ? (
                                <div className="mt-2 space-y-2">
                                  <p className="text-xs text-muted-foreground">
                                    This date already has a schedule. Choose to swap the day schedules, append these runs, or cancel without changes.
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {moveChoice.canSwap ? (
                                      <button
                                        type="button"
                                        disabled={scheduleMoving}
                                        onClick={async () => {
                                          setScheduleMoving(true);
                                          const swapped = await performScheduleSwap(day.date, scheduleMoveDate);
                                          setScheduleMoving(false);
                                          if (swapped) setScheduleMove(null);
                                        }}
                                        className="min-h-10 px-3 py-2 text-xs rounded-md bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                                      >
                                        {scheduleMoving ? "Saving…" : "Swap day schedules"}
                                      </button>
                                    ) : (
                                      <p className="w-full text-xs text-muted-foreground" role="status">
                                        {moveChoice.reason === "today-started-after-6am"
                                          ? "Today’s plan has started; swaps are unavailable after 6:59 a.m. Append or cancel instead."
                                          : "Swap availability could not be confirmed. Append runs or cancel instead."}
                                      </p>
                                    )}
                                    <button
                                      type="button"
                                      disabled={scheduleMoving}
                                      onClick={async () => {
                                        setScheduleMoving(true);
                                        const moved = await performScheduleMove(day.date, "all", scheduleMoveDate);
                                        setScheduleMoving(false);
                                        if (moved) setScheduleMove(null);
                                      }}
                                      className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-foreground hover:bg-muted/80 disabled:opacity-50"
                                    >
                                      {scheduleMoving ? "Saving…" : "Append runs"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={scheduleMoving}
                                      onClick={() => {
                                        setScheduleMove(null);
                                        setScheduleSwapAvailability(null);
                                      }}
                                      className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80 disabled:opacity-50"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : moveChoice ? (
                                <div className="flex flex-wrap gap-2 mt-2">
                                  <button
                                    type="button"
                                    disabled={scheduleMoving || !scheduleMoveDate || scheduleMoveDate === day.date}
                                    onClick={async () => {
                                      setScheduleMoving(true);
                                      const moved = await performScheduleMove(day.date, "all", scheduleMoveDate);
                                      setScheduleMoving(false);
                                      if (moved) setScheduleMove(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                                  >
                                    {scheduleMoving ? "Moving…" : "Move"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setScheduleMove(null);
                                      setScheduleSwapAvailability(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-2 mt-2">
                                  <button
                                    type="button"
                                    disabled={scheduleMoving || !scheduleMoveDate || scheduleMoveDate === day.date}
                                    onClick={async () => {
                                      setScheduleMoving(true);
                                      const moved = await performScheduleMove(day.date, "all", scheduleMoveDate);
                                      setScheduleMoving(false);
                                      if (moved) setScheduleMove(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50"
                                  >
                                    {scheduleMoving ? "Moving…" : "Move"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setScheduleMove(null);
                                      setScheduleSwapAvailability(null);
                                    }}
                                    className="min-h-10 px-3 py-2 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          {/* ── Expandable run list ── */}
                          <div
                            className="overflow-hidden transition-all duration-200"
                            style={{ maxHeight: isExpanded ? `${(day.runs?.length ?? 0) * 72 + 8}px` : "0px", opacity: isExpanded ? 1 : 0 }}
                          >
                            <div className="border-t border-border/40 px-3 pb-2 pt-1 space-y-1">
                              {(day.runs ?? []).length === 0 ? (
                                <p className="text-xs text-muted-foreground/60 py-1 pl-5">No runs recorded</p>
                              ) : (day.runs ?? []).map((run, i) => (
                                <div key={i} className="py-1 pl-5">
                                  <div className="flex items-center gap-2">
                                    <span className="w-4 h-4 rounded-full bg-primary/15 text-primary flex items-center justify-center text-[10px] font-bold shrink-0">{i + 1}</span>
                                    <span className="text-xs font-medium truncate flex-1 min-w-0">
                                      {run.brand}{run.flavor ? ` — ${run.flavor}` : ""}
                                    </span>
                                    {run.casesNeeded > 0 && (
                                      <span className="text-xs text-muted-foreground shrink-0">{run.casesNeeded} cs</span>
                                    )}
                                    <button
                                      type="button"
                                      disabled={!run.brand && !run.flavor}
                                      onClick={() => {
                                        setSetupEditorBrand(run.brand || undefined);
                                        setSetupEditorFlavor(run.flavor || undefined);
                                        setSetupEditorOpen(true);
                                      }}
                                      className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded bg-muted/50 hover:bg-muted border border-border/50 text-muted-foreground hover:text-foreground transition-colors shrink-0 disabled:opacity-40"
                                    >
                                      <Pencil className="w-2.5 h-2.5" /> Setup
                                    </button>
                                    <button
                                      type="button"
                                        data-testid={`move-run-${run.id}`}
                                      disabled={!run.id}
                                      onClick={() => {
                                        if (scheduleMove?.from === day.date && scheduleMove.runId === run.id) {
                                          setScheduleMove(null);
                                          setScheduleSwapAvailability(null);
                                        } else {
                                          setScheduleError(null);
                                          setScheduleMove({ from: day.date, runId: run.id });
                                          setScheduleMoveDate(tomorrowStr());
                                          setScheduleSwapAvailability(null);
                                        }
                                      }}
                                      className="flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded bg-muted/50 hover:bg-muted border border-border/50 text-muted-foreground hover:text-foreground transition-colors shrink-0 disabled:opacity-40"
                                    >
                                      <ArrowRight className="w-2.5 h-2.5" /> Move
                                    </button>
                                  </div>
                                  {scheduleMove?.from === day.date && scheduleMove.runId === run.id && run.id && (
                                    <div className="flex items-center gap-2 mt-1.5 ml-6">
                                      <input
                                        type="date"
                                         data-testid={`move-date-${run.id}`}
                                        value={scheduleMoveDate}
                                         min={todayStr()}
                                        onChange={e => setScheduleMoveDate(e.target.value)}
                                        className="flex-1 h-7 px-2 rounded-md bg-muted/40 border border-border/60 text-xs outline-none focus:border-primary/60 transition-colors"
                                      />
                                      <button
                                        type="button"
                                        disabled={scheduleMoving || !scheduleMoveDate || scheduleMoveDate === day.date}
                                        onClick={async () => {
                                          setScheduleMoving(true);
                                           const moved = await performScheduleMove(day.date, { runId: run.id }, scheduleMoveDate);
                                           setScheduleMoving(false);
                                           if (moved) setScheduleMove(null);
                                        }}
                                        className="px-2.5 py-1 text-xs rounded-md bg-primary text-primary-foreground font-semibold hover:bg-primary/90 disabled:opacity-50 transition-colors"
                                      >
                                        {scheduleMoving ? "Moving…" : "Move"}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setScheduleMove(null)}
                                        className="px-2.5 py-1 text-xs rounded-md bg-muted text-muted-foreground hover:bg-muted/80 transition-colors"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="px-5 py-4 border-t border-border/40">
                    <button
                      type="button"
                      onClick={() => openScheduleEditor()}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
                    >
                      <Plus className="w-4 h-4" /> Schedule New Day
                    </button>
                  </div>
                </>
              ) : scheduleView === "editor" ? (
                <>
                  <div className="flex items-center gap-2 px-5 py-4 border-b border-border/40">
                    <button type="button" aria-label="Back to scheduled days" onClick={() => setScheduleView("list")} className="text-muted-foreground hover:text-foreground -ml-1 mr-0.5">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <CalendarPlus className="w-5 h-5 text-primary shrink-0" />
                    <h2 id="scheduled-days-dialog-title" className="text-base font-bold flex-1">
                      {scheduleEditorDate ? `Plan for ${new Date(scheduleEditorDate + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : "Plan Future Day"}
                    </h2>
                    <button type="button" aria-label="Close schedule editor" onClick={() => setShowScheduleDialog(false)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
                  </div>
                  <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-5 min-h-0">
                    {/* Date picker */}
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground block mb-1.5">Date</label>
                      <Popover open={scheduleCalendarOpen} onOpenChange={setScheduleCalendarOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={scheduleEditorIsLiveDay || scheduleEditorBaselineLoading || scheduleSaving}
                            aria-label="Choose production date"
                            data-testid="schedule-date-trigger"
                            data-date-value={scheduleEditorDate}
                            className="w-full h-9 justify-between bg-muted/40 px-3 text-sm font-normal outline-none focus:border-primary/60 disabled:opacity-60"
                          >
                            <span>
                              {scheduleEditorDate
                                ? new Date(`${scheduleEditorDate}T12:00:00`).toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "Select a date"}
                            </span>
                            <CalendarDays className="w-4 h-4 text-muted-foreground" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          align="start"
                          className="z-[71] max-h-[var(--radix-popover-content-available-height)] w-auto overflow-y-auto overscroll-contain p-0"
                        >
                          <Calendar
                            mode="single"
                            selected={scheduleEditorDate ? new Date(`${scheduleEditorDate}T12:00:00`) : undefined}
                            defaultMonth={scheduleEditorDate ? new Date(`${scheduleEditorDate}T12:00:00`) : new Date()}
                            disabled={{ before: new Date(`${todayStr()}T12:00:00`) }}
                            onSelect={date => {
                              if (!date) return;
                              const year = date.getFullYear();
                              const month = String(date.getMonth() + 1).padStart(2, "0");
                              const day = String(date.getDate()).padStart(2, "0");
                              void selectScheduleEditorDate(`${year}-${month}-${day}`);
                              setScheduleCalendarOpen(false);
                            }}
                          />
                        </PopoverContent>
                      </Popover>
                      {scheduleEditorIsLiveDay && (
                        <p className="text-[11px] text-muted-foreground mt-1">You're editing today's live plan — changes apply right away.</p>
                      )}
                    </div>
                    {/* Fixed standard breaks. Operators can see the saved plan,
                        while managers and authorized supervisors can edit it. */}
                    <div className="rounded-lg border border-border/50 bg-muted/20 p-3 space-y-3" data-testid="schedule-breaks">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Standard breaks</label>
                          <p className="text-[11px] text-muted-foreground mt-1">Each planned break is fixed at 30 minutes. A clock-time break never pauses production automatically.</p>
                          <p className="text-[11px] text-primary/90 mt-1" data-testid="schedule-break-summary">
                            {scheduleBreakSummary || "No breaks configured yet."}
                          </p>
                        </div>
                        {isSupervisor && (
                          <button
                            type="button"
                            aria-expanded={scheduleBreaksExpanded}
                            aria-controls="schedule-break-fields"
                            data-testid="schedule-break-toggle"
                            onClick={() => setScheduleBreaksExpanded(prev => !prev)}
                            className="shrink-0 rounded-md border border-primary/50 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors sm:hidden"
                          >
                            {scheduleBreaksExpanded ? "Hide breaks" : "Add breaks"}
                          </button>
                        )}
                      </div>
                      <div
                        id="schedule-break-fields"
                        className={`${scheduleBreaksExpanded ? "block" : "hidden"} sm:block space-y-3`}
                      >
                        {scheduleEditorBreaks.map((breakSlot, index) => (
                          <div key={breakSlot.slot} className="grid grid-cols-[auto_1fr] gap-2 items-center">
                            <span className="text-xs font-semibold text-muted-foreground">Break {breakSlot.slot}</span>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <TouchSelect
                                aria-label={`Break ${breakSlot.slot} placement`}
                                value={!breakSlot.enabled ? "off" : breakSlot.mode}
                                disabled={!isSupervisor}
                                onChange={e => setScheduleEditorBreaks(prev => prev.map((item, i) => i === index
                                  ? { ...item, enabled: e.target.value !== "off", mode: e.target.value === "at-time" ? "at-time" : "after-run" }
                                  : item) as DayBreaks)}
                                className="h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-xs outline-none disabled:opacity-60"
                              >
                                <option value="off">Not scheduled</option>
                                <option value="after-run">After a run</option>
                                <option value="at-time">At a clock time</option>
                              </TouchSelect>
                              {breakSlot.enabled && breakSlot.mode === "after-run" ? (
                                <TouchSelect
                                  aria-label={`Break ${breakSlot.slot} run`}
                                  value={breakSlot.runId ?? ""}
                                  disabled={!isSupervisor}
                                  onChange={e => setScheduleEditorBreaks(prev => prev.map((item, i) => i === index ? { ...item, runId: e.target.value || undefined } : item) as DayBreaks)}
                                  className="h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-xs outline-none disabled:opacity-60"
                                >
                                  <option value="">Select run…</option>
                                  {scheduleEditorRuns.map((run, runIndex) => {
                                    const flavor = run.flavor.trim();
                                    return (
                                      <option key={run.id} value={run.id}>
                                        Run {runIndex + 1} — {run.brand || "Unnamed"}{flavor ? ` — ${flavor}` : ""}
                                      </option>
                                    );
                                  })}
                                </TouchSelect>
                              ) : (
                                <input
                                  aria-label={`Break ${breakSlot.slot} time`}
                                  type="time"
                                  value={breakSlot.atTime ?? ""}
                                  disabled={!isSupervisor || !breakSlot.enabled}
                                  onChange={e => setScheduleEditorBreaks(prev => prev.map((item, i) => i === index ? { ...item, atTime: e.target.value || undefined } : item) as DayBreaks)}
                                  className="h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-xs outline-none disabled:opacity-60"
                                />
                              )}
                            </div>
                            {breakSlot.enabled && breakSlot.mode === "after-run" && !breakSlot.runId && (
                              <p className="col-start-2 text-[11px] text-amber-400">Choose a run so this break is not left unassigned.</p>
                            )}
                            {breakSlot.enabled && breakSlot.mode === "after-run" && breakSlot.runId
                              && !scheduleEditorRuns.some(run => run.id === breakSlot.runId) && (
                              <p className="col-start-2 text-[11px] text-amber-400">The selected run was deleted or is no longer assigned.</p>
                            )}
                            {breakSlot.enabled && breakSlot.mode === "at-time" && !isValidLocalTime(breakSlot.atTime) && (
                              <p className="col-start-2 text-[11px] text-amber-400">Enter a valid local time.</p>
                            )}
                          </div>
                        ))}
                        {(() => {
                          const nowMs = Date.now();
                          const preview = calculateDayTimeline({
                            date: scheduleEditorDate || todayStr(),
                            productionStartTime,
                            runs: buildProgressAwareTimelineRuns(scheduleEditorRuns.map(run => ({
                              subTab: scheduleEditorLoadedRunsRef.current.find(loaded => loaded.id === run.id)?.subTab,
                              ...(scheduleEditorDate === todayStr() ? dayState.runs.find(actual => actual.id === run.id) : {}),
                              id: run.id, brand: run.brand, flavor: run.flavor,
                            })), run => {
                              const progress = scheduleEditorDate === todayStr()
                                ? run.id === currentRunId ? form.getValues() : loadRunValues(run.id)
                                : undefined;
                              return {
                                ...scheduleEditorRunValues[run.id],
                                ...(progress ? { skidsCompleted: progress.skidsCompleted, casesOnCurrentSkid: progress.casesOnCurrentSkid } : {}),
                                casesNeeded: scheduleEditorRuns.find(draft => draft.id === run.id)?.casesNeeded,
                              };
                            }, nowMs, scheduleEditorDate === todayStr()),
                            breaks: scheduleEditorBreaks,
                            nowMs,
                            isToday: scheduleEditorDate === todayStr(),
                          });
                          return (
                            <div className="pt-2 border-t border-border/30 text-[11px] text-muted-foreground" data-testid="schedule-break-preview">
                              <span className="font-semibold">Preview:</span>{" "}
                              {preview.breaks.filter(item => item.break.enabled).map(item =>
                                item.status === "unassigned"
                                  ? `Break ${item.slot} unassigned`
                                  : item.startMs ? `Break ${item.slot} ${new Date(item.startMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                                  : `Break ${item.slot} pending`,
                              ).join(" · ") || "No breaks scheduled"}
                              {preview.projectedFinishMs && (
                                <span className="ml-2">· day finish {new Date(preview.projectedFinishMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                              )}
                              {preview.incomplete && <p className="text-amber-400">Incomplete projection — no dependable day finish. Resolve missing inputs or pending/unassigned breaks.</p>}
                              <p className="mt-1">Projected finish means packaging clear. Recorded run ends remain actual, even if product is still draining. Upcoming runs are sequential through freezer/line transit; actual overlapping runs keep their timestamps. Each placed break adds 30 min. Pending breaks add no time and never pause production automatically.</p>
                              {preview.runs.map((item, i) => (
                                <div key={item.runId} className="mt-2">
                                  <span>Run {i + 1}: {item.startMs ? fmtClock(item.startMs) : "unknown"} → {item.finishMs ? fmtClock(item.finishMs) : "unknown"}</span>
                                  <RunEstimateBasis estimate={item.estimate} />
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                    {/* Runs */}
                    <div>
                      <div className="flex items-center justify-between mb-2.5">
                        <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Runs</label>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => scheduleImportInputRef.current?.click()}
                            className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors"
                          >
                            <Upload className="w-3.5 h-3.5" /> Import Excel
                          </button>
                          <input
                            ref={scheduleImportInputRef}
                            type="file"
                            accept=".xlsx,.xls"
                            className="hidden"
                            onChange={handleScheduleImportFile}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const newId = genId();
                              setScheduleEditorRuns(prev => [...prev, { id: newId, brand: "", flavor: "", casesNeeded: 0 }]);
                              setScheduleEditorRunValues(prev => ({ ...prev, [newId]: { ...DEFAULT_VALUES } }));
                            }}
                            className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add Run
                          </button>
                        </div>
                      </div>
                      <div className="space-y-3">
                        {scheduleEditorRuns.map((run, idx) => (
                          <div key={run.id} className="rounded-lg border border-border/50 bg-muted/20 p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-muted-foreground">Run {idx + 1}</span>
                              {scheduleEditorRuns.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setScheduleEditorRuns(prev => prev.filter((_, i) => i !== idx))}
                                  className="text-muted-foreground/40 hover:text-destructive transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Brand</label>
                                <TouchSelect
                                  aria-label="Schedule brand"
                                  value={run.brand}
                                  onChange={e => {
                                    const brand = e.target.value;
                                    setScheduleEditorRuns(prev => prev.map((r, i) => i === idx ? { ...r, brand, flavor: "" } : r));
                                    const profile = brand ? loadProfile(brand, "") : null;
                                    setScheduleEditorRunValues(prev => ({
                                      ...prev,
                                      [run.id]: { ...(profile ?? DEFAULT_VALUES), casesNeeded: prev[run.id]?.casesNeeded ?? 0 },
                                    }));
                                  }}
                                  className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                                >
                                  <option value="">— Brand —</option>
                                  {brands.map(b => <option key={b} value={b}>{b}</option>)}
                                </TouchSelect>
                              </div>
                              <div>
                                <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Flavor</label>
                                <TouchSelect
                                  aria-label="Schedule flavor"
                                  value={run.flavor}
                                  onChange={e => {
                                    const flavor = e.target.value;
                                    setScheduleEditorRuns(prev => prev.map((r, i) => i === idx ? { ...r, flavor } : r));
                                    const profile = run.brand ? loadProfile(run.brand, flavor) : null;
                                    if (profile) setScheduleEditorRunValues(prev => ({
                                      ...prev,
                                      [run.id]: { ...profile, casesNeeded: prev[run.id]?.casesNeeded ?? 0 },
                                    }));
                                  }}
                                  disabled={!run.brand}
                                  className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors disabled:opacity-40"
                                >
                                  <option value="">— Flavor —</option>
                                  {(brandFlavors[run.brand] ?? []).map(f => <option key={f} value={f}>{f}</option>)}
                                </TouchSelect>
                              </div>
                            </div>
                            <div>
                              <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Cases Needed</label>
                              <input
                                type="number"
                                min="0"
                                value={run.casesNeeded || ""}
                                onChange={e => setScheduleEditorRuns(prev => prev.map((r, i) => i === idx ? { ...r, casesNeeded: Number(e.target.value) || 0 } : r))}
                                placeholder="0"
                                className="w-full h-8 px-3 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => { setScheduleAdvancedRunId(run.id); setScheduleView("advanced"); }}
                              className="flex items-center justify-between w-full pt-1 border-t border-border/30 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60 hover:text-primary transition-colors"
                            >
                              <span>Full Recipe &amp; Settings</span>
                              <ChevronLeft className="w-3 h-3 rotate-180" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="px-5 pt-3 pb-4 border-t border-border/40">
                    {scheduleError && (
                      <p className="text-xs text-destructive mb-3 text-center">{scheduleError}</p>
                    )}
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setScheduleView("list")}
                        className="flex-1 py-2 px-4 rounded-lg border border-border text-sm font-semibold text-muted-foreground hover:bg-muted/40 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!scheduleEditorDate || scheduleSaving || scheduleEditorBaselineLoading || scheduleEditorRuns.length === 0 || scheduleEditorRuns.some(r => !r.brand)}
                        onClick={saveScheduledDay}
                        className="flex-1 py-2 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {scheduleEditorBaselineLoading ? "Loading date…" : scheduleSaving ? "Saving…" : "Save Schedule"}
                      </button>
                    </div>
                  </div>
                </>
              ) : scheduleAdvancedRunId ? (
                <>
                  {/* ── Advanced Settings full-form view ──────────────────────── */}
                  <div className="flex items-center gap-2 px-5 py-4 border-b border-border/40">
                    <button type="button" aria-label="Back to schedule editor" onClick={() => setScheduleView("editor")} className="text-muted-foreground hover:text-foreground -ml-1 mr-0.5">
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <h2 id="scheduled-days-dialog-title" className="text-base font-bold flex-1 min-w-0 truncate">
                      {(() => { const r = scheduleEditorRuns.find(r => r.id === scheduleAdvancedRunId); return r?.brand ? `${r.brand}${r.flavor ? ` / ${r.flavor}` : ""} — Settings` : "Advanced Settings"; })()}
                    </h2>
                    <button type="button" aria-label="Close advanced schedule settings" onClick={() => setShowScheduleDialog(false)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
                  </div>
                  <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 min-h-0 space-y-6">
                    {/* ── Dough & Crust ──────────────────────────────────────── */}
                    <section>
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-3 pb-1 border-b border-border/30">Dough &amp; Crust</h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {([
                          ["targetDoughballWeight", "Target Ball Wt (oz)"],
                          ["casesPerSkid", "Cases / Skid"],
                          ["crustsPerCycle", "Crusts / Cycle"],
                          ["cycleSpeed", "Cycle Speed (rpm)"],
                          ["speedAdjustment", "Speed Adj"],
                          ["approxLineSpeed", "Line Speed"],
                          ["freezerTime", "Freeze tunnel time (min)"],
                          ["pizzasPerCase", "Pizzas / Case"],
                          ["casesPerLayer", "Cases / Layer"],
                          ["doughballsPerTray", "Doughballs / Tray"],
                          ["crustsPerStack", "Crusts / Stack"],
                          ["crustsPerCase", "Crusts / Case"],
                          ["doughBatchYield", "Dough Batch Yield"],
                        ] as [keyof FormValues, string][]).map(([field, label]) => (
                          <div key={field}>
                            <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">{label}</label>
                            <input
                              id={field === "pizzasPerCase" ? "schedule-pizzas-per-case" : undefined}
                              data-testid={field === "pizzasPerCase" ? "schedule-pizzas-per-case" : undefined}
                              autoFocus={field === "pizzasPerCase" && Boolean(scheduleError)}
                              type="number" min="0"
                              value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[field] as number) || ""}
                              onChange={e => updateAdvancedField(scheduleAdvancedRunId!, field, Number(e.target.value) || 0)}
                              placeholder="0"
                              className="w-full h-8 px-3 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="mt-3">
                        <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Die Type</label>
                        <TouchSelect
                          aria-label="Die type"
                          value={scheduleEditorRunValues[scheduleAdvancedRunId]?.dieType ?? ""}
                          onChange={e => updateAdvancedField(scheduleAdvancedRunId!, "dieType", e.target.value)}
                          className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                        >
                          <option value="">— Select —</option>
                          {dieTypes.map(d => <option key={d} value={d}>{d}</option>)}
                        </TouchSelect>
                      </div>
                    </section>
                    {/* ── Dough Recipe ───────────────────────────────────────── */}
                    <section>
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-3 pb-1 border-b border-border/30">Dough Recipe</h3>
                      <div className="mb-2">
                        <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Recipe Name</label>
                        <TouchSelect
                          aria-label="Dough recipe name"
                          value={scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipeName ?? ""}
                          onChange={e => updateAdvancedField(scheduleAdvancedRunId!, "doughRecipeName", e.target.value)}
                          className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                        >
                          <option value="">— Select —</option>
                          {doughRecipeNames.map(n => <option key={n} value={n}>{n}</option>)}
                        </TouchSelect>
                      </div>
                      <div className="space-y-1.5">
                        {(scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipe ?? []).map((row, ri) => (
                          <div key={ri} className="flex gap-2 items-center">
                            <TouchSelect aria-label="Dough ingredient" value={row.ingredient}
                              onChange={e => { const rows = [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipe ?? [])]; rows[ri] = { ...rows[ri], ingredient: e.target.value }; updateAdvancedArray(scheduleAdvancedRunId!, "doughRecipe", rows); }}
                              className="flex-1 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                            >
                              <option value="">— Ingredient —</option>
                              {doughIngredients.map(i => <option key={i} value={i}>{i}</option>)}
                            </TouchSelect>
                            <input type="number" min="0" step="0.1" value={row.lbs || ""}
                              onChange={e => { const rows = [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipe ?? [])]; rows[ri] = { ...rows[ri], lbs: Number(e.target.value) || 0 }; updateAdvancedArray(scheduleAdvancedRunId!, "doughRecipe", rows); }}
                              placeholder="lbs" className="w-20 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                            />
                            <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, "doughRecipe", (scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipe ?? []).filter((_, i) => i !== ri))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        ))}
                        <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, "doughRecipe", [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.doughRecipe ?? []), { ingredient: "", lbs: 0 }])} className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors mt-1"><Plus className="w-3 h-3" /> Add Ingredient</button>
                      </div>
                    </section>
                    {/* ── Applicators & Sauce ────────────────────────────────── */}
                    <section>
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-3 pb-1 border-b border-border/30">Applicators &amp; Sauce</h3>
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Sauce Oz / Pizza</label>
                            <input type="number" min="0" step="0.1" value={scheduleEditorRunValues[scheduleAdvancedRunId]?.sauceOzPerPizza || ""} onChange={e => updateAdvancedField(scheduleAdvancedRunId!, "sauceOzPerPizza", Number(e.target.value) || 0)} placeholder="0" className="w-full h-8 px-3 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors" />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase tracking-widest text-muted-foreground mb-1 block">Sauce Barrel (lbs)</label>
                            <input type="number" min="0" value={scheduleEditorRunValues[scheduleAdvancedRunId]?.sauceBarrelLbs || ""} onChange={e => updateAdvancedField(scheduleAdvancedRunId!, "sauceBarrelLbs", Number(e.target.value) || 0)} placeholder="0" className="w-full h-8 px-3 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors" />
                          </div>
                        </div>
                        {([1, 2, 3, 4] as const).map(n => (
                          <div key={n} className="rounded-md bg-muted/20 p-2.5 space-y-2">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Applicator {n}</p>
                            <TouchSelect aria-label={`Applicator ${n} type`} value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`app${n}Type` as keyof FormValues] as string) ?? ""}
                              onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `app${n}Type` as keyof FormValues, e.target.value)}
                              className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                            >
                              <option value="">— Type —</option>
                              {ingredientTypeOptions.map(t => <option key={t} value={t}>{t}</option>)}
                            </TouchSelect>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block">Oz / Pizza</label>
                                <input type="number" min="0" step="0.1" value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`app${n}OzPerPizza` as keyof FormValues] as number) || ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `app${n}OzPerPizza` as keyof FormValues, Number(e.target.value) || 0)}
                                  placeholder="0" className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block">Batch (lbs)</label>
                                <input type="number" min="0" value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`app${n}BatchLbs` as keyof FormValues] as number) || ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `app${n}BatchLbs` as keyof FormValues, Number(e.target.value) || 0)}
                                  placeholder="0" className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                        {([1, 2] as const).map(n => (
                          <div key={n} className="rounded-md bg-muted/20 p-2.5 space-y-2">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Pepperoni {n}</p>
                            <TouchSelect aria-label={`Pepperoni ${n} type`} value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`pep${n}Type` as keyof FormValues] as string) ?? ""}
                              onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `pep${n}Type` as keyof FormValues, e.target.value)}
                              className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                            >
                              <option value="">— Type —</option>
                              {pepTypes.map(p => <option key={p} value={p}>{p}</option>)}
                            </TouchSelect>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block">Sticks</label>
                                <input type="number" min="0" value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`pep${n}Sticks` as keyof FormValues] as number) || ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `pep${n}Sticks` as keyof FormValues, Number(e.target.value) || 0)}
                                  placeholder="0" className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block">Oz / Pizza</label>
                                <input type="number" min="0" step="0.1" value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`pep${n}OzPerPizza` as keyof FormValues] as number) || ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `pep${n}OzPerPizza` as keyof FormValues, Number(e.target.value) || 0)}
                                  placeholder="0" className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] text-muted-foreground mb-0.5 block">Batch (lbs)</label>
                                <input type="number" min="0" value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[`pep${n}BatchLbs` as keyof FormValues] as number) || ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, `pep${n}BatchLbs` as keyof FormValues, Number(e.target.value) || 0)}
                                  placeholder="0" className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                    {/* ── Cheese / Mix Recipes (App 1–4) ─────────────────────── */}
                    <section>
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-3 pb-1 border-b border-border/30">Cheese / Mix Recipes</h3>
                      <div className="space-y-4">
                        {([1, 2, 3, 4] as const).map(n => {
                          const recipeField = `app${n}CheeseRecipe` as keyof FormValues;
                          const nameField = `app${n}CheeseRecipeName` as keyof FormValues;
                          const rows = (scheduleEditorRunValues[scheduleAdvancedRunId]?.[recipeField] ?? []) as {ingredient: string; lbs: number}[];
                          return (
                            <div key={n}>
                              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2">App {n} Recipe</p>
                              <div className="mb-2">
                                <TouchSelect aria-label={`App ${n} recipe name`} value={(scheduleEditorRunValues[scheduleAdvancedRunId]?.[nameField] as string) ?? ""}
                                  onChange={e => updateAdvancedField(scheduleAdvancedRunId!, nameField, e.target.value)}
                                  className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                                >
                                  <option value="">— Recipe Name —</option>
                                  {cheeseRecipeNames.map(r => <option key={r} value={r}>{r}</option>)}
                                </TouchSelect>
                              </div>
                              <div className="space-y-1.5">
                                {rows.map((row, ri) => (
                                  <div key={ri} className="flex gap-2 items-center">
                                    <TouchSelect aria-label={`App ${n} ingredient`} value={row.ingredient}
                                      onChange={e => { const next = [...rows]; next[ri] = { ...next[ri], ingredient: e.target.value }; updateAdvancedArray(scheduleAdvancedRunId!, recipeField, next); }}
                                      className="flex-1 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                                    >
                                      <option value="">— Ingredient —</option>
                                      {cheeseIngredients.map(i => <option key={i} value={i}>{i}</option>)}
                                    </TouchSelect>
                                    <input type="number" min="0" step="0.1" value={row.lbs || ""}
                                      onChange={e => { const next = [...rows]; next[ri] = { ...next[ri], lbs: Number(e.target.value) || 0 }; updateAdvancedArray(scheduleAdvancedRunId!, recipeField, next); }}
                                      placeholder="lbs" className="w-20 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                                    />
                                    <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, recipeField, rows.filter((_, i) => i !== ri))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><X className="w-3.5 h-3.5" /></button>
                                  </div>
                                ))}
                                <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, recipeField, [...rows, { ingredient: "", lbs: 0 }])} className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors mt-1"><Plus className="w-3 h-3" /> Add Ingredient</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                    {/* ── Frontline Recipe ───────────────────────────────────── */}
                    <section>
                      <h3 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-3 pb-1 border-b border-border/30">Frontline Recipe</h3>
                      <div className="mb-2">
                        <TouchSelect aria-label="Frontline recipe name" value={scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipeName ?? ""}
                          onChange={e => updateAdvancedField(scheduleAdvancedRunId!, "frontlineRecipeName", e.target.value)}
                          className="w-full h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                        >
                          <option value="">— Select —</option>
                          {frontlineRecipeNames.map(r => <option key={r} value={r}>{r}</option>)}
                        </TouchSelect>
                      </div>
                      <div className="space-y-1.5">
                        {(scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipe ?? []).map((row, ri) => (
                          <div key={ri} className="flex gap-2 items-center">
                            <TouchSelect aria-label="Frontline ingredient" value={row.ingredient}
                              onChange={e => { const rows = [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipe ?? [])]; rows[ri] = { ...rows[ri], ingredient: e.target.value }; updateAdvancedArray(scheduleAdvancedRunId!, "frontlineRecipe", rows); }}
                              className="flex-1 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm outline-none focus:border-primary/60 transition-colors"
                            >
                              <option value="">— Ingredient —</option>
                              {frontlineIngredients.map(i => <option key={i} value={i}>{i}</option>)}
                            </TouchSelect>
                            <input type="number" min="0" step="0.1" value={row.lbs || ""}
                              onChange={e => { const rows = [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipe ?? [])]; rows[ri] = { ...rows[ri], lbs: Number(e.target.value) || 0 }; updateAdvancedArray(scheduleAdvancedRunId!, "frontlineRecipe", rows); }}
                              placeholder="lbs" className="w-20 h-8 px-2 rounded-md bg-muted/40 border border-border/60 text-sm font-mono outline-none focus:border-primary/60 transition-colors"
                            />
                            <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, "frontlineRecipe", (scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipe ?? []).filter((_, i) => i !== ri))} className="text-muted-foreground/40 hover:text-destructive transition-colors"><X className="w-3.5 h-3.5" /></button>
                          </div>
                        ))}
                        <button type="button" onClick={() => updateAdvancedArray(scheduleAdvancedRunId!, "frontlineRecipe", [...(scheduleEditorRunValues[scheduleAdvancedRunId]?.frontlineRecipe ?? []), { ingredient: "", lbs: 0 }])} className="flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors mt-1"><Plus className="w-3 h-3" /> Add Ingredient</button>
                      </div>
                    </section>
                  </div>
                  <div className="px-5 py-4 border-t border-border/40">
                    {scheduleError && (
                      <p className="text-xs text-destructive mb-3 text-center" role="alert">
                        {scheduleError}
                      </p>
                    )}
                    <button type="button" onClick={() => setScheduleView("editor")} className="w-full py-2 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors">
                      Done — Back to Run List
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
          </DialogLayerProvider>
  );
}
