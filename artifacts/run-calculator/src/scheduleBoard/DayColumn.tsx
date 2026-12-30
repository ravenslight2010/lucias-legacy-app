import { Fragment, type ReactElement } from "react";
import type { Changeover } from "./changeover";
import { useDroppable } from "@dnd-kit/core";
import RunCard from "./RunCard";
import { formatClock, type DayClocks, type DayStatus } from "./dayClocks";
import type { BoardDay } from "./boardData";
import { dayOfMonth, weekdayShort } from "./weekDates";

const STATUS_STYLE: Record<DayStatus, string> = {
  empty: "bg-muted text-muted-foreground",
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  amber: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
  red: "bg-destructive/15 text-destructive",
};

const STATUS_WORD: Record<DayStatus, string> = {
  empty: "Nothing planned",
  green: "On target",
  amber: "Slightly late",
  red: "Late",
};

function slackText(slack: number | null): string {
  if (slack === null) return "";
  const abs = Math.abs(Math.round(slack));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const span = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return slack >= 0 ? `${span} ahead` : `${span} late`;
}

export interface DayColumnProps {
  day: BoardDay | undefined;
  date: string;
  today: string;
  clocks: DayClocks;
  canEdit: boolean;
  allDates: string[];
  flaggedRunIds: ReadonlySet<string>;
  onShift: (date: string, runId: string, delta: -1 | 1) => void;
  onMoveTo: (fromDate: string, runId: string, toDate: string) => void;
  onOpenDay?: (date: string) => void;
  /** Phone shows one day at a time; larger screens show every column. */
  mobileVisible?: boolean;
}

function ChangeoverMarker({ change }: { change: Changeover }): ReactElement {
  const deep = change.reasons.includes("allergen deep clean");
  return (
    <li
      aria-label={`Changeover ${change.minutes} minutes: ${change.reasons.join(", ")}`}
      className={`flex items-center gap-2 px-1 text-[11px] ${deep ? "font-semibold text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}
    >
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      <span>{change.minutes} min · {change.reasons.join(", ")}</span>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
    </li>
  );
}

export default function DayColumn(props: DayColumnProps): ReactElement {
  const { day, date, today, clocks, canEdit, allDates, flaggedRunIds, onShift, onMoveTo, onOpenDay, mobileVisible = true } = props;
  const droppable = canEdit && date >= today;
  const { setNodeRef, isOver } = useDroppable({ id: date, data: { date }, disabled: !droppable });
  const runs = day?.runs ?? [];
  const missingById = new Map(clocks.missingRuns.map((m) => [m.id, m]));
  const changeoverByToId = new Map(clocks.changeovers.map((c) => [c.toId, c]));
  const targets = allDates.filter((d) => d !== date && d >= today);
  const isToday = date === today;

  return (
    <section
      ref={setNodeRef}
      aria-label={`${weekdayShort(date)} ${dayOfMonth(date)}`}
      data-testid={`board-day-${date}`}
      className={`${mobileVisible ? "flex" : "hidden md:flex print:flex"} min-w-0 flex-col rounded-xl border bg-muted/20 ${isOver ? "border-primary ring-2 ring-primary/40" : "border-border/60"} ${date < today ? "opacity-60" : ""}`}
    >
      <header className="space-y-1 border-b border-border/50 p-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold">
            {weekdayShort(date)} {dayOfMonth(date)}
            {isToday ? <span className="ml-1 rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">Today</span> : null}
          </h3>
          {canEdit && onOpenDay && date > today ? (
            <button type="button" onClick={() => onOpenDay(date)} className="text-[11px] font-medium text-primary hover:underline print:hidden">Edit day</button>
          ) : null}
        </div>
        <div className={`rounded px-1.5 py-1 text-[11px] font-medium ${STATUS_STYLE[clocks.status]}`}>
          {clocks.lineStopMin === null ? (
            runs.length === 0 ? STATUS_WORD.empty : "Timing unavailable"
          ) : (
            <>
              <div>Line stop {formatClock(clocks.lineStopMin)} · {STATUS_WORD[clocks.status]}</div>
              <div className="font-normal opacity-80">
                {slackText(clocks.slackMin)}
                {clocks.changeoverMin > 0 ? ` · changeovers ${clocks.changeoverMin}m` : ""}
                {clocks.lineClearMin !== null ? ` · line clear ${formatClock(clocks.lineClearMin)}` : ""}
              </div>
            </>
          )}
          {clocks.lineStopMin === null && clocks.changeoverMin > 0 ? (
            <div className="font-normal opacity-80">Changeovers {clocks.changeoverMin}m</div>
          ) : null}
        </div>
        {clocks.allergenWarnings.length > 0 ? (
          <p className="text-[11px] text-amber-700 dark:text-amber-400">
            Allergen order: {clocks.allergenWarnings.map((w) => w.message).join(" ")}
          </p>
        ) : null}
      </header>
      <ol className="min-h-16 flex-1 space-y-2 p-2">
        {runs.length === 0 ? (
          <li className="py-4 text-center text-xs text-muted-foreground">No runs</li>
        ) : (
          runs.map((run, i) => (
            <Fragment key={run.id}>
            {i > 0 && changeoverByToId.get(run.id) ? <ChangeoverMarker change={changeoverByToId.get(run.id)!} /> : null}
            <RunCard
              run={run}
              date={date}
              index={i}
              count={runs.length}
              canEdit={canEdit && date >= today}
              missing={missingById.get(run.id)}
              allergenFlag={flaggedRunIds.has(run.id)}
              moveTargets={targets}
              onShift={(delta) => onShift(date, run.id, delta)}
              onMoveTo={(to) => onMoveTo(date, run.id, to)}
            />
            </Fragment>
          ))
        )}
      </ol>
    </section>
  );
}
