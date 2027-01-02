import {
  normalizeAllergen,
  isAllergen,
  allergenSequenceWarnings,
  type Allergen,
  type AllergenSequenceItem,
} from "@workspace/allergen";
import {
  changeoverGap,
  evaluateRules,
  type ChangeoverMinutes,
  type ProductionRule,
  type RuleSequenceItem,
} from "@workspace/production-rules";

// Pure schedule-ordering logic for a single production day (web + mobile parity).
//
// Given the runs planned for a day, this proposes an ordering that:
//   1. Schedules allergen runs at the END of the day (so the line can be cleaned
//      before a non-allergen product runs again) — the factory's allergen rule,
//      shared via @workspace/allergen.
//   2. Honors factory-wide sequence PRODUCTION RULES (shared
//      @workspace/production-rules).
//   3. Minimizes real changeover MINUTES: toppings, sauce, die, and allergen
//      cleaning, with the factory's own minutes. The calculation is the one the
//      week board uses.
//   4. Groups same brand + same die together when minutes are otherwise equal.
//
// It is purely advisory: it returns a SUGGESTED order plus before/after metrics
// so a human can review and apply it through the normal schedule-move path.
// Nothing here mutates input or writes data. The AI layer only narrates the
// result; all ordering and scoring is deterministic and lives here so web and
// mobile cannot drift.

export interface ScheduleRun {
  id: string;
  /** Human label for messaging, e.g. "Run 2 · Margherita". */
  label: string;
  brand: string;
  flavor: string;
  allergen: Allergen;
  /** Die/crust type; a change between adjacent runs is a changeover. */
  dieType?: string;
  /** Sauce recipe name; a change adds changeover time. */
  sauce?: string;
  /** Lower-cased topping names. Missing or empty means unknown. */
  toppings?: string[];
}

export interface ScheduleOptions {
  /** The factory's changeover minutes; defaults apply when omitted. */
  minutes?: ChangeoverMinutes;
  /** The run already on the line ahead of these runs. It is scored, never moved. */
  precedingRun?: ScheduleRun;
}

export interface ScheduleMetrics {
  /** Allergen-sequence advisories across consecutive runs. */
  allergenViolations: number;
  /** Factory sequence-rule violations across consecutive runs. */
  ruleViolations: number;
  /** Adjacent runs needing a brand/die changeover. */
  changeovers: number;
  /** Total line time lost between consecutive runs. */
  changeoverMinutes: number;
}

export interface ScheduleOptimizeResult {
  /** Suggested run order (run ids), best-first. */
  order: string[];
  /** The same runs in suggested order, for convenience. */
  ordered: ScheduleRun[];
  /** True when the suggested order differs from the input order. */
  changed: boolean;
  /** True when the suggested order is strictly better than the input. */
  improved: boolean;
  before: ScheduleMetrics;
  after: ScheduleMetrics;
}

/** Allergen ordering rank: non-allergen first (0), allergen runs last. */
function allergenRank(a: Allergen): number {
  return isAllergen(normalizeAllergen(a)) ? 1 : 0;
}

/** Changeover key — a change in brand OR die between adjacent runs is a setup. */
function changeoverKey(r: ScheduleRun): string {
  return `${r.brand.trim().toLowerCase()}|||${(r.dieType ?? "").trim().toLowerCase()}`;
}

function toAllergenItems(runs: ScheduleRun[]): AllergenSequenceItem[] {
  return runs.map((r) => ({
    id: r.id,
    label: r.label,
    allergen: normalizeAllergen(r.allergen),
  }));
}

function toRuleSequence(runs: ScheduleRun[]): RuleSequenceItem[] {
  return runs.map((r) => ({
    id: r.id,
    label: r.label,
    attributes: { allergen: normalizeAllergen(r.allergen) },
  }));
}

/** Count adjacent brand/die changeovers in the given order. */
export function countChangeovers(runs: ScheduleRun[]): number {
  let n = 0;
  for (let i = 1; i < runs.length; i++) {
    if (changeoverKey(runs[i]) !== changeoverKey(runs[i - 1])) n++;
  }
  return n;
}

/** Deterministic metrics for one ordering — what the UI compares. */
export function scheduleMetrics(
  runs: ScheduleRun[],
  rules: ProductionRule[] = [],
  options: ScheduleOptions = {},
): ScheduleMetrics {
  const line = options.precedingRun ? [options.precedingRun, ...runs] : runs;
  const allergenViolations = allergenSequenceWarnings(toAllergenItems(line)).length;
  // Only sequence-type rules apply to ordering; field/range rules need per-run
  // form values we don't model here. evaluateRules ignores non-matching rules.
  const sequenceRules = rules.filter((r) => r.type === "sequence");
  const ruleViolations =
    sequenceRules.length === 0
      ? 0
      : evaluateRules(sequenceRules, {
          fields: {},
          sequence: toRuleSequence(line),
        }).length;
  let changeoverMinutes = 0;
  for (let i = 1; i < line.length; i++) {
    changeoverMinutes += changeoverGap(line[i - 1], line[i], options.minutes).minutes;
  }
  return {
    allergenViolations,
    ruleViolations,
    changeovers: countChangeovers(line),
    changeoverMinutes,
  };
}

/** Negative when `a` is better: fewer violations, then fewer minutes, then fewer brand/die changes. */
function compareMetrics(a: ScheduleMetrics, b: ScheduleMetrics): number {
  return (
    a.allergenViolations + a.ruleViolations - (b.allergenViolations + b.ruleViolations) ||
    a.changeoverMinutes - b.changeoverMinutes ||
    a.changeovers - b.changeovers
  );
}

// One number per transition, so an order's cost is a plain sum. Each weight is
// larger than everything below it can add up to across the API's 500-run limit,
// and the totals stay inside exact integer range.
const MINUTE_COST = 1e3;
const VIOLATION_COST = 1e9;
const ALLERGEN_NOT_LAST_COST = 1e12;

// Exact search is quick up to this size; longer days use local search.
const EXACT_LIMIT = 12;
const MAX_LOCAL_PASSES = 30;

/** Cost of going from node `from` to node `to`; `from` is -1 for the first node. */
type StepCost = (from: number, to: number) => number;

/** Cheapest order of nodes 0..n-1 (n <= EXACT_LIMIT). Ties keep the lower index. */
function exactOrder(n: number, cost: StepCost): number[] {
  const size = 1 << n;
  const best = new Float64Array(size * n).fill(Infinity);
  const next = new Int8Array(size * n).fill(-1);
  const full = size - 1;
  // best[mask * n + last] = cheapest way to place everything not yet in mask.
  for (let last = 0; last < n; last++) best[full * n + last] = 0;
  for (let mask = full - 1; mask > 0; mask--) {
    for (let last = 0; last < n; last++) {
      if (!(mask & (1 << last))) continue;
      for (let to = 0; to < n; to++) {
        if (mask & (1 << to)) continue;
        const total = cost(last, to) + best[(mask | (1 << to)) * n + to];
        if (total < best[mask * n + last]) {
          best[mask * n + last] = total;
          next[mask * n + last] = to;
        }
      }
    }
  }
  let at = 0;
  let lowest = Infinity;
  for (let first = 0; first < n; first++) {
    const total = cost(-1, first) + best[(1 << first) * n + first];
    if (total < lowest) { lowest = total; at = first; }
  }
  const order: number[] = [];
  for (let mask = 1 << at; at >= 0; mask |= 1 << at) {
    order.push(at);
    at = next[mask * n + at];
    if (at < 0) break;
  }
  return order;
}

/** Improve an order by moving stretches of one to three runs until nothing helps. */
function improveOrder(start: number[], cost: StepCost): number[] {
  const order = [...start];
  const step = (from: number | undefined, to: number | undefined): number =>
    to === undefined ? 0 : cost(from ?? -1, to);
  for (let pass = 0; pass < MAX_LOCAL_PASSES; pass++) {
    let moved = false;
    for (let length = 1; length <= 3; length++) {
      for (let i = 0; i + length <= order.length; i++) {
        const head = order[i];
        const tail = order[i + length - 1];
        const before = order[i - 1];
        const after = order[i + length];
        const saved = step(before, head) + step(tail, after) - step(before, after);
        let bestGain = 0;
        let bestSlot = -1;
        // `slot` is the position the stretch would be inserted in front of.
        for (let slot = 0; slot <= order.length; slot++) {
          if (slot >= i && slot <= i + length) continue;
          const left = slot > 0 ? order[slot - 1] : undefined;
          const right = slot < order.length ? order[slot] : undefined;
          const gain = saved - (step(left, head) + step(tail, right) - step(left, right));
          if (gain > bestGain) { bestGain = gain; bestSlot = slot; }
        }
        if (bestSlot < 0) continue;
        const stretch = order.splice(i, length);
        order.splice(bestSlot > i ? bestSlot - length : bestSlot, 0, ...stretch);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return order;
}

/** Starting orders for local search: allergen groups in their best order, then runs grouped inside each. */
function groupedSeeds(runs: ScheduleRun[], cost: StepCost): number[][] {
  const groups = new Map<string, number[]>();
  runs.forEach((run, i) => {
    const key = normalizeAllergen(run.allergen);
    const group = groups.get(key);
    if (group) group.push(i);
    else groups.set(key, [i]);
  });
  const blocks = [...groups.values()];
  const blockCost: StepCost = (from, to) => cost(from < 0 ? -1 : blocks[from][0], blocks[to][0]);
  const indexes = blocks.map((_, i) => i);
  const blockOrder = blocks.length <= EXACT_LIMIT
    ? exactOrder(blocks.length, blockCost)
    : improveOrder(indexes.sort((a, b) =>
        allergenRank(runs[blocks[a][0]].allergen) - allergenRank(runs[blocks[b][0]].allergen)), blockCost);
  const key = (i: number) =>
    [changeoverKey(runs[i]), (runs[i].sauce ?? "").trim().toLowerCase(), runs[i].flavor.trim().toLowerCase()].join("|||");
  return [
    blockOrder.flatMap((b) => blocks[b]),
    blockOrder.flatMap((b) => [...blocks[b]].sort((x, y) => key(x).localeCompare(key(y)) || x - y)),
  ];
}

/**
 * Propose an ordering. Deterministic: allergen runs stay at the end of the day,
 * then sequence rules, then changeover minutes, then brand/die grouping. When
 * nothing beats the current order, the current order is returned unchanged.
 */
export function optimizeSchedule(
  runs: ScheduleRun[],
  rules: ProductionRule[] = [],
  options: ScheduleOptions = {},
): ScheduleOptimizeResult {
  const before = scheduleMetrics(runs, rules, options);
  let ordered = runs;
  let after = before;

  if (runs.length > 1) {
    // Sequence rules only look at the allergen, so each allergen pair is checked once.
    const rulePairs = new Map<string, number>();
    const ruleViolationsBetween = (a: ScheduleRun, b: ScheduleRun): number => {
      const key = JSON.stringify([normalizeAllergen(a.allergen), normalizeAllergen(b.allergen)]);
      let count = rulePairs.get(key);
      if (count === undefined) {
        count = scheduleMetrics([a, b], rules).ruleViolations;
        rulePairs.set(key, count);
      }
      return count;
    };
    const transition = (a: ScheduleRun, b: ScheduleRun): number => {
      const violations =
        allergenSequenceWarnings(toAllergenItems([a, b])).length + ruleViolationsBetween(a, b);
      return violations * VIOLATION_COST +
        changeoverGap(a, b, options.minutes).minutes * MINUTE_COST +
        countChangeovers([a, b]);
    };
    const n = runs.length;
    const first = runs.map((r) => (options.precedingRun ? transition(options.precedingRun, r) : 0));
    const between = new Float64Array(n * n);
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        if (a === b) continue;
        between[a * n + b] = transition(runs[a], runs[b]) +
          (allergenRank(runs[a].allergen) > allergenRank(runs[b].allergen) ? ALLERGEN_NOT_LAST_COST : 0);
      }
    }
    const cost: StepCost = (from, to) => (from < 0 ? first[to] : between[from * n + to]);
    const candidates = n <= EXACT_LIMIT
      ? [exactOrder(n, cost)]
      : groupedSeeds(runs, cost).map((seed) => improveOrder(seed, cost));
    for (const candidate of candidates) {
      const next = candidate.map((i) => runs[i]);
      const metrics = scheduleMetrics(next, rules, options);
      if (compareMetrics(metrics, after) < 0) {
        ordered = next;
        after = metrics;
      }
    }
  }

  const improved = ordered !== runs;
  return {
    order: ordered.map((r) => r.id),
    ordered: [...ordered],
    changed: improved,
    improved,
    before,
    after,
  };
}

/** Build the deterministic FACTS block the AI narrates (never raw run data). */
export function buildSchedulePromptBlock(result: ScheduleOptimizeResult): string {
  const lines: string[] = [];
  lines.push(`Runs to schedule: ${result.ordered.length}`);
  lines.push(
    `Current order issues — allergen-sequence: ${result.before.allergenViolations}, ` +
      `rule violations: ${result.before.ruleViolations}, brand/die changes: ${result.before.changeovers}, ` +
      `changeover minutes: ${result.before.changeoverMinutes}`,
  );
  lines.push(
    `Suggested order issues — allergen-sequence: ${result.after.allergenViolations}, ` +
      `rule violations: ${result.after.ruleViolations}, brand/die changes: ${result.after.changeovers}, ` +
      `changeover minutes: ${result.after.changeoverMinutes}`,
  );
  lines.push("Suggested run order:");
  result.ordered.forEach((r, i) => {
    const allergen = normalizeAllergen(r.allergen);
    lines.push(
      `  ${i + 1}. ${r.label} [brand: ${r.brand}, die: ${r.dieType || "—"}, allergen: ${allergen}]`,
    );
  });
  return lines.join("\n");
}
