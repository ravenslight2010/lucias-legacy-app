import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { execFile, inserted } = vi.hoisted(() => ({ execFile: vi.fn(), inserted: [] as unknown[] }));
vi.mock("node:child_process", () => ({ execFile }));
vi.mock("@workspace/db", () => ({
  auditLogsTable: {},
  dailySyncTable: { data: {}, date: {}, scope: {} },
  db: {
    insert: () => ({ values: async (row: unknown) => { inserted.push(row); } }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
  },
}));
// The capability and scope gates are covered by the route inventory tests.
vi.mock("../middlewares/requireCapability", () => ({
  requireCapability: () => (_req: Request, _res: Response, next: NextFunction) => next(),
  requireLiveScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

const { default: hostUpdateRouter } = await import("./hostUpdate");
const { checkResult, hasRunningRun, readUpdateStatus, resetRemoteVersionCache, writeRunState } =
  await import("../lib/hostUpdate");

const INSTALLED = "a".repeat(40);
const LATEST = "b".repeat(40);
let root: string;
let base: string;
let role = "manager";
let conclusion = "success";
let close: () => void;
const realFetch = globalThis.fetch;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { role, userId: "user-1", log: { error: vi.fn() } });
    next();
  });
  app.use(hostUpdateRouter);
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  close = () => server.close();
});

afterAll(() => close());

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "host-update-"));
  await mkdir(path.join(root, "config"));
  await writeFile(path.join(root, "config", "source-sha.txt"), INSTALLED);
  process.env.LUCIA_HOST_INSTALL_ROOT = root;
  role = "manager";
  conclusion = "success";
  inserted.length = 0;
  resetRemoteVersionCache();
  execFile.mockReset().mockImplementation((_file, _args, _options, done) => done(null));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://api.github.com/")) return realFetch(input, init);
    return Response_(url.includes("check-runs")
      ? { check_runs: [{ id: 1, status: "completed", conclusion }] }
      : { sha: LATEST });
  });
});

function Response_(body: unknown): globalThis.Response {
  return new globalThis.Response(JSON.stringify(body), { status: 200 });
}

afterEach(async () => {
  vi.restoreAllMocks();
  delete process.env.LUCIA_HOST_INSTALL_ROOT;
  await rm(root, { recursive: true, force: true });
});

const start = (body: object = {}) => realFetch(`${base}/host-update/start`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const readConfig = async (name: string) => JSON.parse(await readFile(path.join(root, "config", name), "utf8"));

describe("in-app server update", () => {
  it.each(["manager", "supervisor"])("lets a %s start the Windows updater", async (allowed) => {
    role = allowed;
    expect((await start()).status).toBe(202);
    expect(execFile.mock.calls[0].slice(0, 2)).toEqual(["schtasks.exe", ["/Run", "/TN", "LuciaLegacyHostUpdate"]]);
    expect(await readConfig("update-request.json")).toMatchObject({ requestedBy: "user-1", approvedSha: null });
    expect(await readConfig("update-status.json")).toMatchObject({ state: "requested" });
    expect(inserted).toHaveLength(1);
  });

  it.each(["qc-manager", "operator"])("refuses a %s, even with a PIN unlock", async (refused) => {
    role = refused;
    expect((await start()).status).toBe(403);
    expect((await realFetch(`${base}/host-update`)).status).toBe(403);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("needs approval of the exact version when checks have not passed", async () => {
    conclusion = "failure";
    const refused = await start();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ needsApproval: true, checks: "failed", latestSha: LATEST });
    expect((await start({ approvedSha: "c".repeat(40) })).status).toBe(409);
    expect(execFile).not.toHaveBeenCalled();

    expect((await start({ approvedSha: LATEST })).status).toBe(202);
    expect(await readConfig("update-request.json")).toMatchObject({ approvedSha: LATEST });
  });

  it("does nothing when already current", async () => {
    await writeFile(path.join(root, "config", "source-sha.txt"), LATEST);
    expect((await start()).status).toBe(409);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("records a failure when Windows cannot start the updater", async () => {
    execFile.mockImplementation((_file, _args, _options, done) => done(new Error("denied")));
    expect((await start()).status).toBe(500);
    expect(await readUpdateStatus(root)).toMatchObject({ state: "failed" });
  });

  it("reports itself unsupported outside a self-hosted install", async () => {
    delete process.env.LUCIA_HOST_INSTALL_ROOT;
    expect(await (await realFetch(`${base}/host-update/state`)).json()).toMatchObject({ supported: false });
    expect((await start()).status).toBe(404);
  });

  it("treats only a started, unpaused, unended run as running", () => {
    const day = (run: object) => ({ dayState: { runs: [run] } });
    expect(hasRunningRun(day({ startedAt: 1 }))).toBe(true);
    expect(hasRunningRun(day({ startedAt: 1, pausedAt: 2 }))).toBe(false);
    expect(hasRunningRun(day({ startedAt: 1, endedAt: 2 }))).toBe(false);
    expect(hasRunningRun(day({}))).toBe(false);
    expect(hasRunningRun(undefined)).toBe(false);
  });

  it("publishes unknown run state when it cannot be read", async () => {
    await writeRunState(root, async () => { throw new Error("database down"); });
    expect((await readConfig("run-state.json")).running).toBeNull();
  });

  it("does not trust a progress report that stopped being refreshed", async () => {
    await writeFile(path.join(root, "config", "update-status.json"),
      JSON.stringify({ state: "waiting", at: new Date(Date.now() - 600_000).toISOString() }));
    expect((await readUpdateStatus(root)).state).toBe("failed");
  });

  it("reads the newest readiness result", () => {
    expect(checkResult([])).toBe("unknown");
    expect(checkResult([{ id: 2, status: "in_progress" }])).toBe("pending");
    expect(checkResult([
      { id: 1, status: "completed", conclusion: "failure" },
      { id: 2, status: "completed", conclusion: "success" },
    ])).toBe("passed");
    expect(checkResult([{ id: 3, status: "completed", conclusion: "cancelled" }])).toBe("failed");
  });
});
