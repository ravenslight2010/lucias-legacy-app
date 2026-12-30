import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const calculatorRoot = path.join(repositoryRoot, "artifacts/run-calculator");
const evidencePath = path.join(
  repositoryRoot,
  "generated-artifacts/browser/native-safari-runtime.json",
);
const appUrl = "http://127.0.0.1:4180/sign-in";
const webdriverUrl = "http://127.0.0.1:4444";
const sessionIdPattern = /^[\w-]+$/;
const operatingSystem =
  process.env.RUNNER_OS ?? (process.platform === "darwin" ? "macOS" : process.platform);
const runnerImage = process.env.NATIVE_SAFARI_RUNNER_IMAGE ?? "unknown";

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForService(url, child, label, timeoutMs = 60_000) {
  const endAt = Date.now() + timeoutMs;
  let lastError = "not responding";
  while (Date.now() < endAt) {
    if (child.exitCode !== null) {
      throw new Error(`${label} exited early with status ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "request failed";
    }
    await delay(500);
  }
  throw new Error(`${label} did not become available (${lastError}).`);
}

async function webdriver(method, route, body) {
  let response;
  try {
    response = await fetch(`${webdriverUrl}${route}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "request failed";
    throw new Error(`Safari WebDriver ${method} ${route} request failed: ${message}`, {
      cause: error,
    });
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Safari WebDriver returned non-JSON data for ${method} ${route}.`);
  }
  if (!response.ok || result.value?.error) {
    const message = result.value?.message ?? `HTTP ${response.status}`;
    throw new Error(`Safari WebDriver ${method} ${route} failed: ${message}`);
  }
  return result.value;
}

async function waitForApplicationPage(sessionId, timeoutMs = 15_000) {
  const endAt = Date.now() + timeoutMs;
  let pageEvidence;
  while (Date.now() < endAt) {
    pageEvidence = await webdriver("POST", `/session/${sessionId}/execute/sync`, {
      script: `return {
        readyState: document.readyState,
        title: document.title,
        userAgent: navigator.userAgent,
        vendor: navigator.vendor,
        platform: navigator.platform,
        appRootRendered: Boolean(document.querySelector("#root")?.childElementCount),
        bodyText: document.body.innerText
      };`,
      args: [],
    });
    if (
      pageEvidence.appRootRendered &&
      /Sign in to Run Calculator/i.test(pageEvidence.bodyText)
    ) {
      return pageEvidence;
    }
    const remaining = endAt - Date.now();
    if (remaining > 0) await delay(Math.min(250, remaining));
  }
  return pageEvidence;
}

function stopChild(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  child.kill("SIGTERM");
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill("SIGKILL");
      resolve();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function main() {
  if (process.platform !== "darwin" || process.env.RUNNER_OS !== "macOS") {
    throw new Error("Native Safari verification is restricted to a macOS GitHub runner.");
  }

  const preview = spawn(
    "pnpm",
    ["run", "serve", "--port", "4180", "--strictPort"],
    { cwd: calculatorRoot, stdio: "ignore" },
  );
  const driver = spawn("safaridriver", ["--port", "4444"], { stdio: "ignore" });
  let sessionId;
  let evidence;

  try {
    await waitForService("http://127.0.0.1:4180/", preview, "The built application preview");
    await waitForService(`${webdriverUrl}/status`, driver, "Safari WebDriver");

    const session = await webdriver("POST", "/session", {
      capabilities: {
        alwaysMatch: {
          browserName: "safari",
        },
      },
    });
    sessionId = session.sessionId;
    if (typeof sessionId !== "string" || !sessionIdPattern.test(sessionId)) {
      throw new Error("Safari WebDriver did not return a valid session identifier.");
    }

    const capabilities = session.capabilities ?? {};
    if (String(capabilities.browserName ?? "").toLowerCase() !== "safari") {
      throw new Error("The macOS WebDriver session did not identify Safari.");
    }
    await webdriver("POST", `/session/${sessionId}/url`, { url: appUrl });
    const pageEvidence = await waitForApplicationPage(sessionId);
    const versionFromUserAgent = /Version\/([\d.]+)/.exec(pageEvidence.userAgent)?.[1];
    const versionText = String(capabilities.browserVersion ?? versionFromUserAgent ?? "");
    const versionParts = versionText.split(".");
    if (
      versionParts.length < 2 ||
      versionParts.length > 4 ||
      versionParts.some((part) => !/^\d{1,3}$/.test(part))
    ) {
      throw new Error("Native Safari did not report a valid browser version.");
    }
    // Persist only a canonical numeric version, never WebDriver-controlled text.
    const browserVersion = versionParts.map((part) => String(Number(part))).join(".");
    if (!/Safari\//.test(pageEvidence.userAgent) || !/Apple/i.test(pageEvidence.vendor)) {
      throw new Error("The browser runtime did not identify native Safari.");
    }
    if (!/Sign in to Run Calculator/i.test(pageEvidence.bodyText)) {
      throw new Error("Native Safari did not render the calculator's sign-in screen.");
    }
    if (!pageEvidence.appRootRendered) {
      throw new Error("Native Safari loaded the document but did not render the React application.");
    }

    evidence = {
      browser: "Safari",
      browserVersion,
      operatingSystem,
      runnerImage,
      webdriver: "Apple safaridriver",
      appUrl,
      browserIdentityVerified: true,
      applicationRendered: true,
      signInScreenVisible: true,
    };
    mkdirSync(path.dirname(evidencePath), { recursive: true });
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(JSON.stringify(evidence, null, 2));
    if (process.env.GITHUB_STEP_SUMMARY) {
      const summary = [
        "## Native Safari browser smoke: PASS",
        "",
        `- Browser: Safari ${evidence.browserVersion} (native WebDriver)`,
        `- Operating system: ${evidence.operatingSystem} (${evidence.runnerImage})`,
        "- Automation: Apple safaridriver (native Safari, not Playwright WebKit)",
        "- Evidence: calculator sign-in page rendered in the React app",
      ].join("\n");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${summary}\n`);
    }
  } finally {
    if (sessionId) {
      await webdriver("DELETE", `/session/${sessionId}`).catch(() => {});
    }
    await Promise.all([stopChild(driver), stopChild(preview)]);
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? error.message : "Native Safari smoke failed.";
  console.error(`Native Safari browser smoke: FAIL — ${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const fs = await import("node:fs/promises");
    await fs.appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `\n## Native Safari browser smoke: FAIL\n\n- Operating system: ${operatingSystem} (${runnerImage})\n- Diagnostic: See the step log for the specific failure.\n`,
    );
  }
  process.exitCode = 1;
}
