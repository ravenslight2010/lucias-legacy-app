import type { ReactElement } from "react";
import { useDraggable } from "@dnd-kit/core";
import { runLabel, type BoardRun, type MissingRun } from "./dayClocks";
import { dayOfMonth, weekdayShort } from "./weekDates";

export interface RunCardProps {
  run: BoardRun;
  date: string;
  index: number;
  count: number;
  canEdit: boolean;
  missing: MissingRun | undefined;
  allergenFlag: boolean;
  /** Other dates this run can move to. */
  moveTargets: string[];
  onShift: (delta: -1 | 1) => void;
  onMoveTo: (toDate: string) => void;
}

export default function RunCard(props: RunCardProps): ReactElement {
  const { run, date, index, count, canEdit, missing, allergenFlag, moveTargets, onShift, onMoveTo } = props;
  const locked = run.started === true;
  const editable = canEdit && !locked;
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `${date}::${run.id}`,
    data: { date, runId: run.id },
    disabled: !editable,
  });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  const hasAllergen = run.allergen && run.allergen !== "none";

  return (
    <li
      ref={setNodeRef}
      style={style}
      data-testid={`board-run-${run.id}`}
      className={`rounded-lg border bg-card p-2 text-sm shadow-sm ${isDragging ? "z-20 opacity-80 ring-2 ring-primary" : "border-border/60"} ${allergenFlag ? "border-amber-500/70" : ""}`}
    >
      <div className="flex items-start gap-2">
        {editable ? (
          <button
            type="button"
            aria-label={`Drag ${runLabel(run)} to another day`}
            className="mt-0.5 cursor-grab touch-none rounded px-2 py-1 md:px-1 md:py-0 text-muted-foreground hover:bg-muted"
            {...listeners}
            {...attributes}
          >
            ⋮⋮
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="text-xs text-muted-foreground">#{index + 1}</span>
            <span className="truncate font-semibold">{runLabel(run)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
            <span className="rounded bg-muted px-1.5 py-0.5 font-medium">{run.mode === "crusts" ? "Crust" : "Dough"}</span>
            <span className="text-muted-foreground">{run.casesNeeded} cases</span>
            {run.dieType ? <span className="text-muted-foreground">{run.dieType}</span> : null}
            {hasAllergen ? (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-700 dark:text-amber-400">{run.allergen}</span>
            ) : null}
            {locked ? <span className="rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary">Started</span> : null}
            {missing ? (
              <span
                className="rounded bg-destructive/15 px-1.5 py-0.5 font-medium text-destructive"
                title={`Not counted: missing ${missing.missing.join(", ")}`}
              >
                Missing {missing.missing.join(", ")}
              </span>
            ) : null}
          </div>
        </div>
        {editable ? (
          <div className="flex shrink-0 flex-col">
            <button type="button" aria-label={`Move ${runLabel(run)} up`} disabled={index === 0} onClick={() => onShift(-1)} className="h-8 w-8 md:h-6 md:w-6 rounded text-muted-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-20">↑</button>
            <button type="button" aria-label={`Move ${runLabel(run)} down`} disabled={index === count - 1} onClick={() => onShift(1)} className="h-8 w-8 md:h-6 md:w-6 rounded text-muted-foreground hover:bg-muted disabled:pointer-events-none disabled:opacity-20">↓</button>
          </div>
        ) : null}
      </div>
      {editable && moveTargets.length > 0 ? (
        <label className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground print:hidden">
          Move to
          <select
            aria-label={`Move ${runLabel(run)} to another day`}
            className="min-w-0 flex-1 rounded border border-input bg-background px-1 py-0.5 text-[11px]"
            value=""
            onChange={(e) => { if (e.target.value) onMoveTo(e.target.value); }}
          >
            <option value="">Choose a day</option>
            {moveTargets.map((d) => (
              <option key={d} value={d}>{weekdayShort(d)} {dayOfMonth(d)}</option>
            ))}
          </select>
        </label>
      ) : null}
    </li>
  );
}

