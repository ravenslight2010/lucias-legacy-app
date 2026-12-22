import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import DayColumn from "./DayColumn";
import {
  computeDayClocks,
  DEFAULT_LINE_STOP_TARGET_MIN,
  DEFAULT_PRODUCTION_START_MIN,
  parseClock,
} from "./dayClocks";
import { getChangeoverMinutes } from "../factoryDataSync";
import { orderAfterShift, postFutureReorder, type BoardDay } from "./boardData";
import { useWeekSchedule } from "./useWeekSchedule";
import { addDays, boardDates, dayOfMonth, weekLabel, weekdayShort } from "./weekDates";

export interface WeekBoardProps {
  today: string;
  /** Only schedule managers can change anything; everyone else gets a read-only board. */
  canEdit: boolean;
  /** "HH:MM" factory production start and line stop target. */
  productionStart: string;
  lineStopTarget: string;
  senderId: string;
  /** Moves one run between days (existing validated move path). Resolves true when saved. */
  onMoveRun: (fromDate: string, runId: string, toDate: string) => Promise<boolean>;
  /** Live reorder for today's runs (the Run tab path). */
  onReorderToday?: (runId: string, delta: -1 | 1) => void;
  /** Today's run ids in the live local order, so a just-made reorder shows before it syncs. */
  todayLiveOrder?: string[];
  onOpenDay?: (date: string) => void;
  onShowList?: () => void;
  onClose: () => void;
  /** Error text owned by the surrounding dialog (for example from a rejected move). */
  externalError?: string | null;
  /** Bump to force a reload after changes made outside the board. */
  refreshKey?: number | string;
}

function applyLiveOrder(day: BoardDay | undefined, order: string[] | undefined): BoardDay | undefined {
  if (!day || !order || order.length !== day.runs.length) return day;
  const byId = new Map(day.runs.map((r) => [r.id, r]));
  if (!order.every((id) => byId.has(id))) return day;
  return { ...day, runs: order.map((id) => byId.get(id)!) };
}

export default function WeekBoard(props: WeekBoardProps): ReactElement {
  const { today, canEdit, productionStart, lineStopTarget, senderId, onMoveRun, onReorderToday, todayLiveOrder, onOpenDay, onShowList, onClose, externalError } = props;
  const { monday, days, loading, error, reload, goToWeek } = useWeekSchedule(today);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phoneDay, setPhoneDay] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lastRefreshKey = useRef(props.refreshKey);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  useEffect(() => {
    if (lastRefreshKey.current === props.refreshKey) return;
    lastRefreshKey.current = props.refreshKey;
    void reload();
  }, [props.refreshKey, reload]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const withRuns = useMemo(
    () => new Set([...days.values()].filter((d) => d.runs.length > 0).map((d) => d.date)),
    [days],
  );
  const dates = boardDates(monday, withRuns);
  const options = {
    productionStartMin: parseClock(productionStart) ?? DEFAULT_PRODUCTION_START_MIN,
    lineStopTargetMin: parseClock(lineStopTarget) ?? DEFAULT_LINE_STOP_TARGET_MIN,
    changeover: getChangeoverMinutes(),
  };

  const shown = useMemo(() => {
    const out = new Map<string, BoardDay | undefined>();
    for (const date of dates) {
      const day = days.get(date);
      out.set(date, date === today ? applyLiveOrder(day, todayLiveOrder) : day);
    }
    return out;
  }, [dates, days, today, todayLiveOrder]);

  const activePhoneDay = phoneDay && dates.includes(phoneDay)
    ? phoneDay
    : dates.includes(today) ? today : dates[0];

  async function runMove(from: string, runId: string, to: string): Promise<void> {
    if (!canEdit || busy || from === to) return;
    setBusy(true);
    setNotice(null);
    try {
      const ok = await onMoveRun(from, runId, to);
      if (!ok) setNotice("The run was not moved.");
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function shift(date: string, runId: string, delta: -1 | 1): Promise<void> {
    if (!canEdit || busy) return;
    const day = shown.get(date);
    if (!day) return;
    const index = day.runs.findIndex((r) => r.id === runId);
    if (index < 0) return;
    if (date === today) {
      onReorderToday?.(runId, delta);
      return;
    }
    if (date < today) return;
    setBusy(true);
    setNotice(null);
    try {
      const message = await postFutureReorder(day, orderAfterShift(day.runs, index, delta), senderId);
      if (message) setNotice(message);
      await reload();
    } finally {
      setBusy(false);
    }
  }

  function onDragEnd(event: DragEndEvent): void {
    const from = event.active.data.current as { date?: string; runId?: string } | undefined;
    const to = event.over?.id;
    if (from?.date && from.runId && typeof to === "string") void runMove(from.date, from.runId, to);
  }

  const shownError = externalError || notice || error;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="week-board">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/40 px-4 py-3">
        <h2 ref={headingRef} tabIndex={-1} id="scheduled-days-dialog-title" className="mr-auto text-base font-bold">Week schedule</h2>
        {onShowList ? (
          <button type="button" onClick={onShowList} className="rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted print:hidden">List view</button>
        ) : null}
        <button type="button" onClick={() => window.print()} className="rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted print:hidden">Print</button>
        <button type="button" aria-label="Close schedule" onClick={onClose} className="rounded px-2 py-1 text-sm text-muted-foreground hover:text-foreground print:hidden">✕</button>
      </div>
      <div className="flex items-center gap-2 px-4 py-2">
        <button type="button" onClick={() => goToWeek(addDays(monday, -7))} className="rounded border border-border px-2 py-1 text-xs hover:bg-muted print:hidden" aria-label="Previous week">←</button>
        <span className="text-sm font-semibold">{weekLabel(monday)}</span>
        <button type="button" onClick={() => goToWeek(addDays(monday, 7))} className="rounded border border-border px-2 py-1 text-xs hover:bg-muted print:hidden" aria-label="Next week">→</button>
        <button type="button" onClick={() => goToWeek(addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)))} className="rounded border border-border px-2 py-1 text-xs hover:bg-muted print:hidden">This week</button>
        {loading ? <span className="text-xs text-muted-foreground" role="status">Loading…</span> : null}
        {!canEdit ? <span className="ml-auto text-xs text-muted-foreground">View only</span> : null}
      </div>
      {shownError ? (
        <p role="alert" className="mx-4 mb-2 rounded bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">{shownError}</p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div role="tablist" aria-label="Day" className="mb-3 flex gap-1 md:hidden print:hidden">
          {dates.map((date) => {
            const c = computeDayClocks(shown.get(date)?.runs ?? [], shown.get(date)?.breaks, options);
            const dot = { empty: "bg-muted-foreground/30", green: "bg-emerald-500", amber: "bg-amber-500", red: "bg-destructive" }[c.status];
            const selected = date === activePhoneDay;
            return (
              <button
                key={date}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setPhoneDay(date)}
                className={`flex min-w-0 flex-1 flex-col items-center rounded-lg border px-1 py-1.5 text-xs font-semibold ${selected ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
              >
                <span>{weekdayShort(date)}</span>
                <span className="text-[11px] font-normal">{dayOfMonth(date)}</span>
                <span className={`mt-1 h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {dates.map((date) => {
              const day = shown.get(date);
              const clocks = computeDayClocks(day?.runs ?? [], day?.breaks, options);
              const flagged = new Set(clocks.allergenWarnings.map((w) => w.toId));
              return (
                <DayColumn
                  key={date}
                  day={day}
                  date={date}
                  today={today}
                  clocks={clocks}
                  canEdit={canEdit && !busy}
                  allDates={dates}
                  flaggedRunIds={flagged}
                  onShift={(d, id, delta) => void shift(d, id, delta)}
                  onMoveTo={(from, id, to) => void runMove(from, id, to)}
                  onOpenDay={onOpenDay}
                  mobileVisible={date === activePhoneDay}
                />
              );
            })}
          </div>
        </DndContext>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Line stop is the production start plus each run's production time, breaks, and the changeover between runs. Line clear adds the last run's time through the freeze tunnel and packaging.
        </p>
      </div>
    </div>
  );
}
