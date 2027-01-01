import type { FormValues, RunMeta } from "./types";
import { buildShapedRun } from "./runShaping";
import type { ScheduleRunInput } from "./inventoryShared";
import { toppingsFromValues } from "./scheduleBoard/changeoverSamples";
import { normalizeAllergen } from "@workspace/allergen";

// Operations Insights schedule-order client builder. Maps the day's planned
// runs to the compact shape the stable schedule-order endpoint expects, reusing
// the shared buildShapedRun mapping (id/label/brand/flavor/dieType) so run
// identity stays consistent with the optimize/summary features, and pulling the
// allergen, sauce, and toppings (the changeover inputs) straight off the run's
// form values. Kept in lockstep with the mobile context/aiSchedule.ts so both platforms send identically-shaped data
// (replit.md parity rule).

// Build the schedule-order input from the day's runs (in their current
// order). Every run with form values contributes; ordering is advisory only.
export function buildScheduleInput(args: {
  nowMs: number;
  runs: RunMeta[];
  runValues: (run: RunMeta) => FormValues | undefined;
}): ScheduleRunInput[] {
  const out: ScheduleRunInput[] = [];
  for (const run of args.runs) {
    const vals = args.runValues(run);
    if (!vals) continue;
    const o = buildShapedRun(run, vals, args.nowMs);
    out.push({
      id: o.id,
      label: o.label,
      brand: o.brand,
      flavor: o.flavor,
      allergen: normalizeAllergen(vals.allergen),
      dieType: o.dieType,
      sauce: (vals.frontlineRecipeName ?? "").trim(),
      toppings: toppingsFromValues(vals),
    });
  }
  return out;
}

/**
 * The run on the line ahead of the first pending run. Its changeover into the
 * suggested order is real line time, so the suggestion has to count it.
 */
export function precedingScheduleRun(runs: RunMeta[]): RunMeta | undefined {
  const firstPending = runs.findIndex((run) => !run.startedAt && !run.endedAt);
  return firstPending > 0 ? runs[firstPending - 1] : undefined;
}
