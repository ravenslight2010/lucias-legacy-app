import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_VALUES } from "../src/types";
import {
  AuthorizedBrowserFixtures,
  DEFAULT_MANAGER_CAPABILITIES,
  requireIsolatedTestDatabase,
} from "./isolation";

const API_BASE = process.env.PLAYWRIGHT_API_BASE_URL ?? "http://127.0.0.1:18083";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const PASSWORD = "TestPass123!";

type CommitSample = { name: string; durationMs: number; kind: string; atMs: number };
type IntervalSample = { delayMs: number; calls: number; stack: string };
declare global {
  interface Window {
    __homeCommitSamples?: CommitSample[];
    __intervalSamples?: IntervalSample[];
    __oneSecondIntervalCount?: number;
    __clearOneSecondIntervals?: () => number;
  }
}

function summarize(samples: CommitSample[]) {
  const updates = samples.filter((sample) => sample.name === "home-commit:update");
  const sorted = updates.map((sample) => sample.durationMs).sort((a, b) => a - b);
  const percentile = (fraction: number) =>
    sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] : 0;
  const gaps = updates.slice(1).map((sample, index) =>
    sample.atMs - updates[index]!.atMs,
  ).sort((a, b) => a - b);
  const gapP50 = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  return {
    commits: updates.length,
    commitsPerSecond: Number((updates.length / 10).toFixed(1)),
    medianGapMs: Number(gapP50.toFixed(1)),
    p50Ms: Number(percentile(0.5).toFixed(2)),
    p95Ms: Number(percentile(0.95).toFixed(2)),
    maxMs: Number((sorted.at(-1) ?? 0).toFixed(2)),
    over16Ms: updates.filter((sample) => sample.durationMs > 16).length,
    over50Ms: updates.filter((sample) => sample.durationMs > 50).length,
  };
}

function summarizeSubtrees(samples: CommitSample[]) {
  const ids = ["live-run-descendants", "main-content", "active-run-tab", "batch-due-dock"];
  return Object.fromEntries(ids.map((id) => {
    const commits = samples.filter((sample) => sample.name.startsWith(`home-subtree:${id}:`));
    const durations = commits.map((sample) => sample.durationMs).sort((a, b) => a - b);
    return [id, {
      commits: commits.length,
      medianMs: Number((durations[Math.floor(durations.length / 2)] ?? 0).toFixed(2)),
      p95Ms: Number((durations[Math.floor(durations.length * 0.95)] ?? 0).toFixed(2)),
    }];
  }));
}

async function captureCommits(page: Page, seconds: number) {
  await page.evaluate(() => { window.__homeCommitSamples = []; });
  await page.waitForTimeout(seconds * 1_000);
  return page.evaluate(() => window.__homeCommitSamples ?? []);
}

test("profiles Home commits with the local live clock enabled versus paused", async ({ page, playwright }) => {
  test.setTimeout(120_000);
  requireIsolatedTestDatabase("Live-run clock profiling");
  if (!SIGNUP_CODE) throw new Error("STAFF_SIGNUP_CODE is required for the isolated profile.");

  const fixtures = await AuthorizedBrowserFixtures.create(
    playwright,
    API_BASE,
    SIGNUP_CODE,
  );
  const date = await page.evaluate(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  try {
    const account = await fixtures.createAccount({
      password: PASSWORD,
      capabilities: DEFAULT_MANAGER_CAPABILITIES,
    });
    const now = Date.now();
    const runId = `clock-profile-${now}`;
    await fixtures.seedCanonicalTodaySnapshot({
      token: account.token,
      senderId: runId,
      date,
      payload: {
        dayState: {
          date,
          runs: [{
            id: runId,
            brand: "Clock profile",
            flavor: "Live test",
            startedAt: now - 10 * 60_000,
            metaUpdatedAt: now,
            autoTrackDisabled: true,
            seeded: false,
          }],
          currentIndex: 0,
          resetAt: 0,
          substitutions: [],
          substitutionLog: [],
          stagedItems: {},
        },
        runValues: { [runId]: { ...DEFAULT_VALUES } },
        runValuesUpdatedAt: { [runId]: now },
        packagingProgress: {},
      },
    });

    await page.addInitScript(() => {
      window.__homeCommitSamples = [];
      const nativeSetInterval = window.setInterval.bind(window);
      const oneSecondIntervals: number[] = [];
      const intervalSamples: IntervalSample[] = [];
      window.setInterval = ((...args: Parameters<typeof window.setInterval>) => {
        const delayMs = Number(args[1] ?? 0);
        const sample: IntervalSample = {
          delayMs,
          calls: 0,
          stack: new Error().stack?.split("\n").slice(2, 7).join(" | ") ?? "",
        };
        intervalSamples.push(sample);
        const callback = args[0];
        const id = nativeSetInterval(() => {
          sample.calls++;
          if (typeof callback === "function") callback();
        }, delayMs);
        if (args[1] === 1_000) oneSecondIntervals.push(id as number);
        return id;
      }) as typeof window.setInterval;
      window.__intervalSamples = intervalSamples;
      window.__clearOneSecondIntervals = () => {
        for (const id of oneSecondIntervals) window.clearInterval(id);
        const count = oneSecondIntervals.length;
        oneSecondIntervals.length = 0;
        window.__oneSecondIntervalCount = count;
        return count;
      };
      window.addEventListener("calculator-performance", (event) => {
        const detail = (event as CustomEvent<CommitSample>).detail;
        if (detail?.name?.startsWith("home-commit:") || detail?.name?.startsWith("home-subtree:")) {
          window.__homeCommitSamples!.push({ ...detail, atMs: performance.now() });
        }
      });
    });
    await page.context().addCookies([{
      name: "rc_auth",
      value: account.token,
      url: API_BASE,
    }]);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("tab-run")).toHaveAttribute("data-state", "active", { timeout: 30_000 });
    await expect(page.locator(".station-nav")).toBeVisible();
    await page.waitForTimeout(3_000);

    const clockEnabledSamples = await captureCommits(page, 10);
    const clockEnabled = summarize(clockEnabledSamples);
    const stoppedIntervals = await page.evaluate(() => window.__clearOneSecondIntervals?.() ?? 0);
    expect(stoppedIntervals).toBeGreaterThan(0);
    const clockPausedSamples = await captureCommits(page, 10);
    const clockPaused = summarize(clockPausedSamples);
    const intervals = await page.evaluate(() => window.__intervalSamples ?? []);

    console.log("LIVE_RUN_CLOCK_PROFILE", JSON.stringify({
      clockEnabled,
      clockPaused,
      stoppedIntervals,
      subtrees: {
        clockEnabled: summarizeSubtrees(clockEnabledSamples),
        clockPaused: summarizeSubtrees(clockPausedSamples),
      },
      intervals,
      interpretation: "Same active run and visible Run tab; one-second browser intervals were stopped for the second sample while server sync stayed connected.",
      evidence: "phone-sized Chromium emulation; not a physical device",
    }));
  } finally {
    await fixtures.cleanup({ syncDates: [date] });
  }
});
