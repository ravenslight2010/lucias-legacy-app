// @vitest-environment node
import { readFileSync } from "node:fs";
import * as ts from "typescript/unstable/ast";
import { transformWithEsbuild } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isStagedItemVersion } from "@workspace/sync-contract";
import { parseTypeScriptSource } from "../scripts/typescript7-source.mjs";

// Execute the production handlers and queue, not a copied implementation.
// React's eventual ref effect is deliberately absent: an event must publish
// its new snapshot before schedulePush performs the synchronous no-op check.
const { sourceFile: source } = parseTypeScriptSource(
  readFileSync(new URL("./pages/home.tsx", import.meta.url), "utf8"),
  "home.tsx",
);

// The source file is immutable for this test process. Cache compilation only,
// never bound functions: each scenario must keep its own refs, mocks and timers.
const compiledExpressions = new Map<string, string>();

async function precompileFunction(name: string): Promise<void> {
  const cached = compiledExpressions.get(name);
  if (cached !== undefined) return;
  let implementation: ts.Node | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      implementation = node;
    }
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === name
      && node.initializer
      && ts.isCallExpression(node.initializer)
      && ts.isIdentifier(node.initializer.expression)
      && node.initializer.expression.text === "useEvent"
    ) {
      implementation = node.initializer.arguments[0];
    }
    node.forEachChild(visit);
  };
  visit(source);
  if (!implementation) throw new Error(`Missing production handler: ${name}`);
  const javascript = (await transformWithEsbuild(
    implementation.getText(source),
    "home-handler.tsx",
    { target: "es2022" },
  )).code;
  // Compiler directives/module markers are statements, not part of the
  // function expression. Select the emitted implementation structurally.
  const { sourceFile: emitted } = parseTypeScriptSource(javascript, "handler.js");
  const statement = emitted.statements.find((node) =>
    ts.isFunctionDeclaration(node)
    || (ts.isExpressionStatement(node) && ts.isArrowFunction(node.expression)),
  );
  if (!statement) throw new Error(`Missing emitted handler: ${name}`);
  const expression = ts.isExpressionStatement(statement)
    ? statement.expression.getText(emitted)
    : statement.getText(emitted);
  compiledExpressions.set(name, expression);
}

await Promise.all([
  "schedulePush",
  "toggleStagedItem",
  "persistSubstitutions",
  "moveRun",
  "LiveRunHandoffGuard",
].map((name) => precompileFunction(name)));

function loadFunction(name: string, bindings: Record<string, unknown>): Function {
  const expression = compiledExpressions.get(name);
  if (expression === undefined) throw new Error(`Function was not precompiled: ${name}`);
  return new Function(...Object.keys(bindings), `return (${expression});`)(
    ...Object.values(bindings),
  );
}

function harness() {
  vi.useFakeTimers();
  const initial = {
    date: "2026-11-01",
    currentIndex: 0,
    runs: [
      { id: "run-a", brand: "Synthetic", casesDone: 0 },
      { id: "run-b", brand: "Peer", casesDone: 0 },
    ],
    stagedItems: { "run-b::Other__lbs": true } as Record<string, boolean>,
    substitutions: [] as unknown[],
    substitutionLog: [{ id: "prior", kind: "added" }],
    resetAt: 123,
  };
  const dayStateRef = { current: structuredClone(initial) };
  const setDayState = vi.fn();
  const saveDayState = vi.fn();
  const setActiveSubstitutions = vi.fn();
  const doFetch = vi.fn();
  const pending = vi.fn();
  let operationSequence = 0;
  const bindings: Record<string, unknown> = {
    dayStateRef,
    adoptedCanonicalSnapshotRef: { current: null },
    setDayState,
    saveDayState,
    setActiveSubstitutions,
    hasCapability: () => bindings.canSubstitute !== false,
    setWriteError: vi.fn(),
    lastLocalEditRef: { current: 0 },
    screenMode: null,
    document: { hidden: false },
    foregroundPushPendingRef: { current: false },
    foregroundSyncBarrierRef: { current: false },
    operationalAdoptionInFlightRef: { current: 0 },
    isSyncApplyingRef: { current: false },
    syncApplyPushPendingRef: { current: false },
    formHandoffRef: { current: false },
    requestBaselinePush: () => true,
    isStagedItemVersion,
    genId: () => `stage-operation-${++operationSequence}`,
    // Payload construction is a separate boundary; preserve the complete day
    // here so the real queue compares and dispatches the selected snapshot.
    buildSyncPayload: (day: typeof initial) => structuredClone(day),
    pushAcknowledgedRef: { current: true },
    lastSyncSigRef: { current: JSON.stringify(initial) },
    pushTimerRef: { current: null },
    syncPushTimingRef: { current: null },
    syncPushTriggerRef: { current: "edit" },
    syncPushGenerationRef: { current: 1 },
    setSyncPendingCount: pending,
    recordSyncEvent: vi.fn(),
    getStoredResetEpoch: () => initial.resetAt,
    synchronizationStateMachineRef: { current: { phase: "idle" } },
    SYNC_EDIT_DEBOUNCE_MS: 120,
    todayStr: () => initial.date,
    doFetch,
  };
  bindings.schedulePush = loadFunction("schedulePush", bindings);
  return {
    initial,
    dayStateRef,
    setDayState,
    saveDayState,
    setActiveSubstitutions,
    doFetch,
    pending,
    bindings,
    toggle: loadFunction("toggleStagedItem", bindings) as (
      runId: string, rowKey: string, desiredChecked: boolean,
    ) => void,
    substitute: loadFunction("persistSubstitutions", bindings) as (
      substitutions: unknown[], log?: unknown[],
    ) => void,
  };
}

afterEach(() => vi.useRealTimers());

function orderHarness() {
  const h = harness();
  const toast = vi.fn();
  h.bindings.dayState = h.dayStateRef.current;
  h.bindings.toast = toast;
  h.bindings.operationalRevisionScopeRef = { current: "live:fixture:2026-11-01:123" };
  return {
    ...h,
    toast,
    move: loadFunction("moveRun", h.bindings) as (from: number, to: number) => void,
  };
}

describe("Home day-overlay edits reach the real sync queue before React effects", () => {
  it("dispatches a Warehouse edit even when the previous snapshot was acknowledged", () => {
    const h = harness();
    h.toggle("run-a", "Material__lbs", true);
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].stagedItems).toEqual({
      "run-b::Other__lbs": true,
      "run-a::Material__lbs": true,
    });
    expect(h.pending).toHaveBeenCalledWith(1);
    expect(h.saveDayState).toHaveBeenCalledWith(h.dayStateRef.current);
    expect(h.dayStateRef.current.runs).toEqual(h.initial.runs);
    expect(h.initial.stagedItems).toEqual({ "run-b::Other__lbs": true });
  });

  it("does not re-check a rendered peer item when its ref lags", () => {
    const h = harness();
    // The rendered peer snapshot says checked; the event's explicit desired
    // state must win over this lagging ref instead of toggling it back on.
    h.dayStateRef.current.stagedItems["run-b::Other__lbs"] = false;
    h.toggle("run-b", "Other__lbs", false);
    vi.runAllTimers();

    expect(h.dayStateRef.current.stagedItems["run-b::Other__lbs"]).toBe(false);
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].stagedItems["run-b::Other__lbs"]).toBe(false);
  });

  it("preserves two rapid row checks in one queued snapshot", () => {
    const h = harness();
    h.toggle("run-a", "First__lbs", true);
    h.toggle("run-a", "Second__cases", true);
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].stagedItems).toEqual({
      "run-b::Other__lbs": true,
      "run-a::First__lbs": true,
      "run-a::Second__cases": true,
    });
  });

describe("Run-order edits use the current snapshot", () => {
  it("manual ordering retains the latest rows and selected run before React catches up", () => {
    const h = orderHarness();
    const latest = structuredClone(h.dayStateRef.current);
    latest.runs[0].brand = "Latest";
    latest.runs[0].casesDone = 4;
    latest.currentIndex = 1;
    h.dayStateRef.current = latest;
    h.move(0, 1);
    vi.runAllTimers();
    expect(h.dayStateRef.current.runs[1]).toMatchObject({
      id: "run-a", brand: "Latest", casesDone: 4,
    });
    expect(h.dayStateRef.current.currentIndex).toBe(0);
    expect(h.doFetch.mock.calls[0][0]).toEqual(h.dayStateRef.current);
  });

  it("refuses stale positional moves rather than moving a different run", () => {
    const h = orderHarness();
    const latest = structuredClone(h.dayStateRef.current);
    latest.runs.reverse();
    h.dayStateRef.current = latest;
    h.move(0, 1);
    vi.runAllTimers();
    expect(h.dayStateRef.current).toEqual(latest);
    expect(h.setDayState).not.toHaveBeenCalled();
    expect(h.saveDayState).not.toHaveBeenCalled();
    expect(h.doFetch).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it.each(["date", "reset"] as const)(
    "forward ordering cannot restore an older %s boundary",
    (boundary) => {
      const h = orderHarness();
      const latest = structuredClone(h.dayStateRef.current);
      if (boundary === "date") latest.date = "2026-11-02";
      if (boundary === "reset") latest.resetAt = 456;
      h.dayStateRef.current = latest;
      h.move(0, 1);
      vi.runAllTimers();
      expect(h.dayStateRef.current).toEqual(latest);
      expect(h.saveDayState).not.toHaveBeenCalled();
      expect(h.doFetch).not.toHaveBeenCalled();
    },
  );

  it("dispatches a manual move while preserving the selected run", () => {
    const h = orderHarness();
    h.move(0, 1);
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].runs.map((run: { id: string }) => run.id))
      .toEqual(["run-b", "run-a"]);
    expect(h.dayStateRef.current.currentIndex).toBe(1);
    expect(h.dayStateRef.current.runs[1].id).toBe("run-a");
    expect(h.initial.runs.map((run) => run.id)).toEqual(["run-a", "run-b"]);
  });

  it("does not publish an out-of-bounds move", () => {
    const h = orderHarness();
    h.move(0, -1);
    h.move(0, 2);
    vi.runAllTimers();
    expect(h.setDayState).not.toHaveBeenCalled();
    expect(h.doFetch).not.toHaveBeenCalled();
  });

});

  it("publishes an explicit unchecked tombstone after a rapid local check/uncheck", () => {
    const h = harness();
    h.toggle("run-a", "Material__lbs", true);
    h.toggle("run-a", "Material__lbs", false);
    vi.runAllTimers();
    expect(h.setDayState.mock.lastCall?.[0].stagedItems).toEqual({
      ...h.initial.stagedItems,
      "run-a::Material__lbs": false,
    });
    expect(h.dayStateRef.current.stagedItemVersions["run-a::Material__lbs"]).toMatchObject({
      revision: 2,
      baseRevision: 1,
      rootRevision: 0,
      chainId: "stage-operation-1",
      operationId: "stage-operation-2",
    });
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].stagedItems["run-a::Material__lbs"]).toBe(false);
  });

  it("dispatches a substitution and its activity evidence without another edit", () => {
    const h = harness();
    const substitutions = [{ id: "swap-one", runId: "run-a" }];
    h.substitute(substitutions, [{ id: "new", kind: "added" }]);
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].substitutions).toEqual(substitutions);
    expect(h.doFetch.mock.calls[0][0].substitutionLog).toEqual([
      { id: "prior", kind: "added" },
      { id: "new", kind: "added" },
    ]);
    expect(h.setActiveSubstitutions).toHaveBeenCalledWith(substitutions);
    expect(h.dayStateRef.current.resetAt).toBe(h.initial.resetAt);
    expect(h.initial.substitutionLog).toEqual([{ id: "prior", kind: "added" }]);
  });

  it("rapid substitution writes retain both activity entries and the latest choice", () => {
    const h = harness();
    h.substitute([{ id: "first" }], [{ id: "entry-one", kind: "added" }]);
    h.substitute([{ id: "second" }], [{ id: "entry-two", kind: "changed" }]);
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].substitutions).toEqual([{ id: "second" }]);
    expect(h.doFetch.mock.calls[0][0].substitutionLog.map((entry: { id: string }) => entry.id))
      .toEqual(["prior", "entry-one", "entry-two"]);
  });

  it("does not change substitutions for a role without review-incidents", () => {
    const h = harness();
    h.bindings.canSubstitute = false;
    h.substitute([{ id: "swap-one" }], [{ id: "new", kind: "added" }]);
    vi.runAllTimers();
    expect(h.doFetch).not.toHaveBeenCalled();
    expect(h.setActiveSubstitutions).not.toHaveBeenCalled();
  });

  it("dispatches the prep handoff effect before React adopts its new phase", () => {
    const h = harness();
    h.bindings.useLiveRun = () => ({ nextRunPrepActive: true });
    h.bindings.useHomeTabCtx = () => ({
      ...h.bindings,
      currentRunId: "run-a",
      dayState: h.dayStateRef.current,
    });
    h.bindings.useEffect = (effect: () => void) => effect();
    loadFunction("LiveRunHandoffGuard", h.bindings)();
    vi.runAllTimers();
    expect(h.doFetch).toHaveBeenCalledTimes(1);
    expect(h.doFetch.mock.calls[0][0].prepPhase).toMatchObject({
      prepHandoffFromRunId: "run-a",
      prepBatchesDough: 0,
      prepBatchesSauce: 0,
      prepCarriedOver: false,
    });
    expect(h.saveDayState).toHaveBeenCalledWith(
      h.dayStateRef.current, { stampMeta: false },
    );
    expect(h.dayStateRef.current.runs).toEqual(h.initial.runs);
  });

  it.each(["hidden", "foreground", "adopting"] as const)(
    "retains an edit behind the %s fence without publishing",
    (fence) => {
      const h = harness();
      if (fence === "hidden") {
        (h.bindings.document as { hidden: boolean }).hidden = true;
      } else if (fence === "foreground") {
        (h.bindings.foregroundSyncBarrierRef as { current: boolean }).current = true;
      } else {
        (h.bindings.operationalAdoptionInFlightRef as { current: number }).current = 1;
      }
      h.toggle("run-a", "Material__lbs", true);
      vi.runAllTimers();
      expect(h.dayStateRef.current.stagedItems["run-a::Material__lbs"]).toBe(true);
      expect(h.bindings.foregroundPushPendingRef).toEqual({ current: true });
      expect(h.doFetch).not.toHaveBeenCalled();
    },
  );
});
