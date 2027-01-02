import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { reducedMotionHarness } from "../../artifacts/run-calculator/e2e/reduced-motion-harness.mjs";
import {
  MIX_PLAN_SPEC,
  planChromiumShardTests,
} from "../../artifacts/run-calculator/scripts/chromium-shard-selection.mjs";
import { REQUIRED_GATES } from "./automated-readiness.mjs";
import {
  BROWSER_CI_LANES,
  browserCiMatrix,
  browserCiWindowsMatrix,
} from "./browser-ci-matrix.mjs";
import { POSTGRES_CI_IMAGE } from "./postgres-ci-image.mjs";
import {
  BranchDriftCheckError,
  checkBranchDrift,
  formatCountSummary,
  parseRevListCounts,
} from "./check-branch-drift.mjs";
import { renderBrandedChromeSummary } from "./report-branded-chrome.mjs";
import {
  renderLowDependencyRiskSummary,
  runDependencyAudit,
} from "./report-low-dependency-risks.mjs";
import { renderPlaywrightMobileSummary } from "./report-playwright-mobile.mjs";
import { startWindowsBrowserPostgresCluster } from "./start-windows-browser-postgres.mjs";
import "./sync-main-to-replit.test.mjs";

const workflowDirectory = new URL("../../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, workflowDirectory), "utf8");

function actionInputValues(source, actionName, inputName) {
  const lines = source.split(/\r?\n/);
  const values = [];

  for (let index = 0; index < lines.length; index += 1) {
    const action = lines[index].match(/^(\s*)-\s*uses:\s*([^\s#]+)/);
    if (!action || !action[2].startsWith(`${actionName}@`)) continue;

    const stepIndent = action[1];
    let inputCount = 0;
    for (let next = index + 1; next < lines.length; next += 1) {
      const nextStep = lines[next].match(/^(\s*)-\s*(?:uses|name|run):/);
      if (nextStep?.[1] === stepIndent) break;

      const input = lines[next].match(
        new RegExp(`^\\s+${inputName}:\\s*["']?([^"'#\\s]+)`),
      );
      if (input) {
        values.push(input[1]);
        inputCount += 1;
      }
    }
    assert.equal(inputCount, 1, `${actionName}: expected one ${inputName} input`);
  }

  return values;
}

function assertWorkflowToolVersions(name, source, expectedNodeMajor, expectedPnpmVersion) {
  for (const version of actionInputValues(source, "actions/setup-node", "node-version")) {
    assert.match(
      version,
      new RegExp(`^${expectedNodeMajor}(?:\\.|$)`),
      `${name}: Node.js ${version} does not match .nvmrc major ${expectedNodeMajor}`,
    );
  }

  for (const version of actionInputValues(source, "pnpm/action-setup", "version")) {
    assert.equal(
      version,
      expectedPnpmVersion,
      `${name}: pnpm ${version} does not match package.json pin ${expectedPnpmVersion}`,
    );
  }
}

test("branch drift formatting reports local ahead and behind counts", () => {
  assert.deepEqual(parseRevListCounts("3\t7\n"), { leftOnly: 3, rightOnly: 7 });
  assert.equal(
    formatCountSummary({
      leftName: "local main",
      rightName: "origin/main",
      leftOnly: 3,
      rightOnly: 7,
    }),
    "local main ahead: 3; behind: 7 (origin/main)",
  );
});

test("low dependency risk summary reports only low advisories and affected paths", () => {
  const summary = renderLowDependencyRiskSummary({
    advisories: {
      "101": {
        severity: "low",
        module_name: "low-package",
        findings: [{ paths: ["app>low-package", "worker>low-package"] }],
        fixAvailable: { name: "low-package", version: "1.2.3" },
        title: "Unrelated advisory details",
        url: "https://example.test/advisory",
      },
      "202": {
        severity: "moderate",
        module_name: "moderate-package",
        findings: [{ paths: ["app>moderate-package"] }],
      },
    },
    vulnerabilities: {
      "new-format-package": {
        severity: "low",
        nodes: ["node_modules/workspace/node_modules/new-format-package"],
      },
    },
    metadata: { registry: "private-registry.example", token: "must-not-appear" },
  });

  assert.match(summary, /`low-package` — `app>low-package`/);
  assert.match(summary, /`low-package` — `worker>low-package`/);
  assert.match(summary, /`app>low-package` \(fixed in `1\.2\.3`\)/);
  assert.match(summary, /`new-format-package` — `node_modules\/workspace\/node_modules\/new-format-package`/);
  assert.doesNotMatch(summary, /moderate-package|Unrelated advisory|example\.test|private-registry|must-not-appear/);
});

test("low dependency risk summary omits missing, ranged, or conflicting fixed versions", () => {
  const summary = renderLowDependencyRiskSummary({
    advisories: {
      missing: {
        severity: "low",
        module_name: "missing-fix",
        paths: ["app>missing-fix"],
      },
      ranged: {
        severity: "low",
        module_name: "ranged-fix",
        paths: ["app>ranged-fix"],
        fixAvailable: { version: ">=2.0.0" },
        patched_versions: ">=2.0.0",
      },
      first: {
        severity: "low",
        module_name: "conflicting-fix",
        paths: ["app>conflicting-fix"],
        fixAvailable: { version: "1.2.3" },
      },
      second: {
        severity: "low",
        module_name: "conflicting-fix",
        paths: ["app>conflicting-fix"],
        fixAvailable: { version: "2.0.0" },
      },
    },
  });

  assert.match(summary, /`missing-fix` — `app>missing-fix`/);
  assert.match(summary, /`ranged-fix` — `app>ranged-fix`/);
  assert.match(summary, /`conflicting-fix` — `app>conflicting-fix`/);
  assert.doesNotMatch(summary, /fixed in|>=2\.0\.0|patched_versions/);
});

test("low dependency risk summary clearly reports an empty advisory list", () => {
  assert.equal(
    renderLowDependencyRiskSummary({ advisories: {}, vulnerabilities: {} }),
    "## Low-severity dependency advisories\n\nNo low-severity dependency advisories found.\n",
  );
});

test("dependency audit appends its filtered summary and preserves the audit exit status", () => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "low-dependency-risk-summary-"));
  const summaryPath = join(temporaryDirectory, "summary.md");
  const output = [];
  const calls = [];

  try {
    const exitCode = runDependencyAudit({
      env: { GITHUB_STEP_SUMMARY: summaryPath },
      spawn(command, args, options) {
        calls.push({ command, args, options });
        return {
          status: 1,
          stdout: JSON.stringify({
            advisories: {
              "303": {
                severity: "low",
                module_name: "sample-package",
                findings: [{ paths: ["app>sample-package"] }],
              },
            },
          }),
        };
      },
      write: (text) => output.push(text),
    });

    assert.equal(exitCode, 1);
    assert.deepEqual(calls[0].args, ["audit", "--json", "--audit-level=moderate"]);
    assert.equal(calls[0].options.encoding, "utf8");
    assert.match(output.join(""), /`sample-package` — `app>sample-package`/);
    assert.equal(
      readFileSync(summaryPath, "utf8"),
      "## Low-severity dependency advisories\n\n- `sample-package` — `app>sample-package`\n\n",
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("security workflow writes the low dependency summary while retaining its moderate threshold", () => {
  const source = read("security.yml");
  const reporter = readFileSync(
    new URL("./report-low-dependency-risks.mjs", import.meta.url),
    "utf8",
  );
  assert.match(source, /node scripts\/src\/report-low-dependency-risks\.mjs/);
  assert.match(reporter, /audit", "--json", "--audit-level=moderate/);
  assert.match(reporter, /GITHUB_STEP_SUMMARY/);
});

test("branch drift check fails clearly when a required ref is missing", () => {
  const git = (args) => {
    if (args[0] === "fetch") return "";
    if (
      args[0] === "rev-parse" &&
      args[2] === "refs/remotes/origin/Replit^{commit}"
    ) {
      throw new Error("unknown revision");
    }
    if (args[0] === "rev-parse") return "a".repeat(40);
    if (args[0] === "rev-list") return "0\t0";
    throw new Error(`Unexpected git command: ${args.join(" ")}`);
  };

  assert.throws(
    () => checkBranchDrift({ mode: "remote", git }),
    (error) =>
      error instanceof BranchDriftCheckError &&
      /Required branch ref is missing or invalid: refs\/remotes\/origin\/Replit/.test(
        error.message,
      ),
  );
});

test("remote branch drift report includes both SHAs and left-right counts", () => {
  const calls = [];
  const shas = new Map([
    ["refs/remotes/origin/main", "a".repeat(40)],
    ["refs/remotes/origin/Replit", "b".repeat(40)],
  ]);
  const git = (args) => {
    calls.push(args);
    if (args[0] === "fetch") return "";
    if (args[0] === "rev-parse")
      return shas.get(args[2].replace(/\^\{commit\}$/, ""));
    if (args[0] === "rev-list") return "4\t9";
    throw new Error(`Unexpected git command: ${args.join(" ")}`);
  };
  const report = checkBranchDrift({ mode: "remote", git });

  assert.match(report, new RegExp(`origin/main: ${"a".repeat(40)}`));
  assert.match(report, new RegExp(`origin/Replit: ${"b".repeat(40)}`));
  assert.match(report, /main-only \(ahead of Replit\): 4/);
  assert.match(report, /Replit-only \(ahead of main\): 9/);
  assert.deepEqual(calls[0], [
    "fetch",
    "--no-tags",
    "origin",
    "refs/heads/main:refs/remotes/origin/main",
    "refs/heads/Replit:refs/remotes/origin/Replit",
  ]);
});

test("local pre-sync report includes both local tips and their fetched remotes", () => {
  const shas = new Map([
    ["refs/remotes/origin/main", "a".repeat(40)],
    ["refs/remotes/origin/Replit", "b".repeat(40)],
    ["refs/heads/main", "c".repeat(40)],
    ["refs/heads/Replit", "d".repeat(40)],
  ]);
  const git = (args) => {
    if (args[0] === "fetch") return "";
    if (args[0] === "rev-parse")
      return shas.get(args[2].replace(/\^\{commit\}$/, ""));
    if (args[0] === "rev-list")
      return args[3].startsWith("refs/heads/") ? "2\t1" : "5\t3";
    throw new Error(`Unexpected git command: ${args.join(" ")}`);
  };
  const report = checkBranchDrift({ mode: "local", git });

  assert.match(report, new RegExp(`local main: ${"c".repeat(40)}`));
  assert.match(report, new RegExp(`origin/main: ${"a".repeat(40)}`));
  assert.match(report, /local main ahead: 2; behind: 1/);
  assert.match(report, new RegExp(`local Replit: ${"d".repeat(40)}`));
  assert.match(report, new RegExp(`origin/Replit: ${"b".repeat(40)}`));
  assert.match(report, /local Replit ahead: 2; behind: 1/);
  assert.match(report, /remote main-only \(ahead of Replit\): 5/);
  assert.match(report, /remote Replit-only \(ahead of main\): 3/);
});

test("branch drift check fails closed when fetching remote refs fails", () => {
  assert.throws(
    () =>
      checkBranchDrift({
        mode: "remote",
        git(args) {
          if (args[0] === "fetch") throw new Error("synthetic network failure");
          throw new Error(`Unexpected git command: ${args.join(" ")}`);
        },
      }),
    (error) =>
      error instanceof BranchDriftCheckError &&
      /Could not fetch origin\/main and origin\/Replit/.test(error.message),
  );
});

test("branch drift workflow is read-only and checks daily, manually, and on branch pushes", () => {
  const source = read("branch-drift.yml");
  assert.match(source, /workflow_dispatch:/);
  assert.match(source, /schedule:\s*\n\s+- cron:/);
  assert.match(source, /push:\s*\n\s+branches:\s*\n\s+- main\s*\n\s+- Replit/);
  assert.match(source, /permissions:\s*\n\s+contents: read/);
  assert.match(source, /check-branch-drift\.mjs --remote/);
  assert.doesNotMatch(source, /\bgit push\b/);
});

test("database CI services pull the explicit official Docker Hub PostgreSQL image", () => {
  const databaseWorkflows = new Set([
    "ci.yml",
    "playwright.yml",
    "api-load-workload.yml",
    "api-coverage.yml",
    "schema-drift.yml",
  ]);
  const workflowNames = readdirSync(workflowDirectory).filter((name) => name.endsWith(".yml"));
  const officialImage = "docker.io/library/postgres:16";
  let databaseImageCount = 0;

  for (const name of workflowNames) {
    const source = read(name);
    const postgresImageReferences = [
      ...source.matchAll(/^\s+image:\s*(\S*postgres\S*)\s*$/gm),
    ].map((match) => match[1]);

    if (databaseWorkflows.has(name)) {
      assert.equal(postgresImageReferences.length, 1, `${name}: expected exactly one PostgreSQL service image`);
      assert.equal(postgresImageReferences[0], officialImage, `${name}: use the explicit Docker Hub image`);
      assert.match(source, /--health-cmd "pg_isready -U postgres -d /, `${name}: retain PostgreSQL readiness checks`);
      assert.match(source, /--health-retries \d+/, `${name}: retain bounded health retries`);
      assert.doesNotMatch(source, /^\s+image:\s*postgres:16\s*$/m, `${name}: avoid implicit registry routing`);
      databaseImageCount += postgresImageReferences.length;
    } else {
      assert.deepEqual(postgresImageReferences, [], `${name}: unexpected PostgreSQL service image`);
    }
  }

  assert.equal(databaseImageCount, databaseWorkflows.size);
});

test("the PostgreSQL image sync verifies and records the upstream official-image digest", () => {
  const source = read("sync-postgres-ci-image.yml");
  assert.ok(source.includes(`SOURCE_IMAGE: ${POSTGRES_CI_IMAGE}`));
  assert.match(source, /docker buildx imagetools inspect --raw/);
  assert.match(source, /--prefer-index=false/);
  assert.match(source, /sha256sum/);
  assert.match(source, /observed_digest.*source_digest/);
  assert.match(source, /upstream-sha256-\$\{source_digest#sha256:\}/);
  assert.match(source, /managed_digest.*source_digest/);
  assert.match(source, /GITHUB_STEP_SUMMARY/);
  assert.match(source, /packages:\s+write/);
  assert.match(source, /workflow_dispatch:/);
  assert.match(source, /schedule:/);
});

test("main-to-Replit sync serializes safe merges and explicitly runs CI after GITHUB_TOKEN pushes", () => {
  const workflow = read("sync-main-to-replit.yml");
  const script = readFileSync(new URL("./sync-main-to-replit.mjs", import.meta.url), "utf8");
  const documentation = readFileSync(new URL("../../docs/main-replit-sync.md", import.meta.url), "utf8");

  assert.match(workflow, /push:\s*\n\s+branches: \["main"\]/);
  assert.match(workflow, /schedule:\s*\n\s+- cron: "17 \*\/6 \* \* \*"/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /concurrency:[\s\S]*?group: sync-main-to-replit[\s\S]*?cancel-in-progress: false/);
  assert.match(workflow, /permissions:\s*\n\s+actions: write\s*\n\s+contents: write/);
  assert.match(workflow, /persist-credentials: true/);
  assert.match(workflow, /GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(workflow, /gh workflow run readiness\.yml --repo "\$GH_REPO" --ref Replit/);
  assert.match(workflow, /does not start ordinary push workflows for a push made with \\`GITHUB_TOKEN\\`/);
  assert.ok(script.includes('git([\n    "fetch",\n    "--no-tags",'));
  assert.match(script, /merge\", \"--no-ff\", \"--no-edit\"/);
  assert.ok(script.includes('git(["ls-remote", "--heads", "origin", mainRef, replitRef])'));
  assert.match(script, /currentMainTip !== mainTip \|\| currentReplitTip !== replitTip/);
  assert.match(script, /git\", \[\"push\", \"origin\", `HEAD:\$\{replitRef\}`\]/);
  assert.doesNotMatch(script, /git\", \[\"push\"[^\n]*--force/);
  assert.match(script, /Replit sync stopped: merge conflict/);
  assert.match(script, /Replit sync stopped: a remote branch moved/);
  assert.match(script, /GITHUB_STEP_SUMMARY/);
  assert.match(documentation, /through a pull request/);
  assert.match(documentation, /one approving review/);
  assert.match(documentation, /enforces those rules for administrators/);
});

test("workflow actions are pinned and pull requests cannot use trusted-target execution", () => {
  for (const name of readdirSync(workflowDirectory).filter((name) => name.endsWith(".yml"))) {
    const source = read(name);
    assert.doesNotMatch(source, /pull_request_target/);
    if (name === "auto-merge.yml") {
      assert.match(
        source,
        /permissions:\s*\n\s+contents: write\s*\n\s+pull-requests: write\s*\n\s+actions: read\s*\n\s+checks: read/,
        "Auto-merge needs write access only for contents and pull requests",
      );
    } else if (name === "codeql.yml") {
      assert.match(
        source,
        /analyze:[\s\S]*?permissions:\s*\n\s+security-events: write[\s\S]*?contents: read/,
        "CodeQL write access stays scoped to its analysis job",
      );
      assert.match(source, /security-events: write[\s\S]*?packages: read[\s\S]*?actions: read[\s\S]*?contents: read/);
    } else if (name === "sync-main-to-replit.yml") {
      assert.match(
        source,
        /permissions:\s*\n\s+actions: write\s*\n\s+contents: write/,
        "The bridge sync needs Actions write to dispatch readiness and Contents write to update Replit",
      );
    } else {
      assert.match(source, /permissions:\s*\n\s+contents: read/);
    }
    for (const match of source.matchAll(/uses:\s+([^\s#]+)/g)) {
      if (/^\.\/\.github\/workflows\/[a-z-]+\.yml$/.test(match[1])) {
        assert.equal(name, "readiness.yml", "Only the readiness orchestrator may call local workflows");
        assert.ok(readdirSync(workflowDirectory).includes(match[1].split("/").at(-1)));
        continue;
      }
      assert.match(match[1], /@[a-f0-9]{40}$/, `${name}: unpinned action`);
    }
    assert.doesNotMatch(source, /continue-on-error:\s*true/);
  }
});

test("focused browser scripts use the disposable local browser runner", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../../artifacts/run-calculator/package.json", import.meta.url), "utf8"),
  );
  const runnerUrl = new URL("./run-isolated-browser-suite.sh", import.meta.url);
  const accessibilityWrapperUrl = new URL("./run-isolated-accessibility-smoke.sh", import.meta.url);
  const runner = readFileSync(runnerUrl, "utf8");
  const accessibilityWrapper = readFileSync(accessibilityWrapperUrl, "utf8");
  const browserScripts = Object.entries(packageJson.scripts)
    .filter(([name, command]) => name.startsWith("test:e2e:") && command.includes("run-isolated-browser-suite.sh"));

  assert.ok(browserScripts.length > 0, "focused browser scripts must use the shared runner");
  assert.doesNotMatch(Object.values(packageJson.scripts).join("\n"), /run-release-node\.sh/);
  for (const [name, command] of browserScripts) {
    const config = command.match(/--playwright-config=([A-Za-z0-9._-]+\.config\.ts)/)?.[1];
    assert.ok(config, `${name}: must declare a Playwright config`);
    assert.ok(
      existsSync(new URL(`../../artifacts/run-calculator/${config}`, import.meta.url)),
      `${name}: Playwright config must exist`,
    );
  }
  assert.match(runner, /mktemp -d .*run-calc-browser-suite/);
  assert.match(runner, /--auth-local=trust --auth-host=trust/);
  assert.match(runner, /postgresql:\/\/postgres@127\.0\.0\.1:/);
  assert.match(runner, /database="run_calc_browser_e2e_\$\$"/);
  assert.match(runner, /trap cleanup EXIT/);
  assert.match(runner, /E2E_APPROVED_DESTRUCTIVE_MODE=1/);
  assert.match(runner, /--filter @workspace\/db run push/);
  assert.match(runner, /exec playwright test/);
  assert.match(accessibilityWrapper, /playwright\.a11y\.config\.ts/);
  assert.match(accessibilityWrapper, /A11Y_SMOKE_GREP/);
  assert.match(accessibilityWrapper, /A11Y_SMOKE_PROJECT/);
  assert.match(accessibilityWrapper, /run-isolated-browser-suite\.sh/);
});

test("Windows installer CI installs the checked revision and starts PostgreSQL before provisioning", () => {
  const workflow = read("windows-installer.yml");
  const installer = readFileSync(new URL("../../Get-Legacy.cmd", import.meta.url), "utf8");
  const setup = readFileSync(new URL("../../scripts/legacy/setup.ps1", import.meta.url), "utf8");
  const installerCheck = read("installer-check.yml");
  const serviceSetup = setup.slice(
    setup.indexOf("function Ensure-PostgresService"),
    setup.indexOf("function Ensure-Pnpm"),
  );
  const serviceSelection = setup.slice(
    setup.indexOf("function Select-PostgresServiceConfig"),
    setup.indexOf("function Ensure-PostgresService"),
  );

  assert.match(workflow, /LEGACY_INSTALLER_REF: "\$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}"/);
  assert.match(workflow, /LEGACY_INSTALLER_REPOSITORY: "\$\{\{ github\.event\.pull_request\.head\.repo\.full_name \|\| github\.repository \}\}"/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(installer, /LEGACY_INSTALLER_REF/);
  assert.match(installer, /LEGACY_INSTALLER_REPOSITORY/);
  assert.match(installer, /LEGACY_INSTALLER_REPOSITORY -notmatch/);
  assert.match(installer, /\[0-9a-fA-F\]\{40\}/);
  assert.match(setup, /function Ensure-PostgresService/);
  assert.match(setup, /StartMode -eq "Disabled"/);
  assert.match(setup, /Set-Service -Name \$serviceName -StartupType Manual/);
  assert.match(setup, /Start-Service -Name \$serviceName/);
  assert.match(setup, /pg_isready\.exe/);
  assert.ok(serviceSetup.indexOf("& $readyProbe") < serviceSetup.indexOf("Get-CimInstance"));
  assert.match(serviceSetup, /Select-PostgresServiceConfig/);
  assert.match(serviceSelection, /\.PathName\.IndexOf\(\$PgCtlPath/);
  assert.match(serviceSelection, /\$serviceConfig = \$serviceCandidates \| Select-Object -First 1/);
  assert.match(serviceSetup, /No PostgreSQL service for executable/);
  assert.match(installerCheck, /test-postgres-service-selection\.ps1/);
  assert.match(setup, /WaitForStatus/);
  assert.ok(setup.includes("SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'legacy')"));
  assert.ok(setup.indexOf('if ($LASTEXITCODE -ne 0) { Fail "Could not check whether database legacy exists" }') <
    setup.indexOf('if ($exists.Trim() -ne "t") {'));
  assert.ok(setup.includes('if ($env:CI -eq "1" -and $dataMatch.Success) {'));
  assert.ok(setup.indexOf("Ensure-PostgresService -Bin $bin") < setup.indexOf("$pwFile"));
});

test("Windows setup reapplies secret ACLs after retained uninstall markers", () => {
  const setup = readFileSync(new URL("../../scripts/legacy/setup.ps1", import.meta.url), "utf8");
  const protection = setup.slice(
    setup.indexOf("function Protect-InstallFiles"),
    setup.indexOf("function New-AppShortcuts"),
  );

  assert.match(protection, /permissions-secured\.txt/);
  assert.ok(!protection.includes("if (Test-Path -LiteralPath $markerPath -PathType Leaf) { return }"));
  assert.match(protection, /icacls\.exe \$secretFile \/inheritance:r \/grant:r/);
  const protectionCall = setup.indexOf("\nProtect-InstallFiles\n");
  const startupCall = setup.indexOf('Start-ScheduledTask -TaskName "LuciaLegacyApp"');
  assert.ok(
    protectionCall >= 0 && protectionCall < startupCall,
    "the SYSTEM app task must not start before protected config receives explicit file ACLs",
  );
});

test("Windows installer detects calculator responses over plaintext HTTP without treating HTTP.sys as the app", () => {
  const workflow = read("windows-installer.yml");
  assert.match(workflow, /Get-NetTCPConnection -LocalPort 5173 -State Listen/);
  assert.match(workflow, /\$httpHandler\.AllowAutoRedirect = \$false/);
  assert.match(workflow, /\$httpHandler\.UseProxy = \$false/);
  assert.match(workflow, /\$httpHandler\.AutomaticDecompression = \[System\.Net\.DecompressionMethods\]::All/);
  assert.match(workflow, /foreach \(\$hostName in @\("localhost", \$httpsUri\.Host\)\)/);
  assert.match(workflow, /http:\/\/\$hostName\$path/);
  assert.match(workflow, /foreach \(\$path in @\("\/", "\/api\/livez"\)\)/);
  assert.match(workflow, /'<title>\\s\*Production Run Calculator\\s\*<\/title>'/);
  assert.match(workflow, /'"probe"\\s\*:\\s\*"liveness"'/);
  assert.match(workflow, /The calculator application returned an unexpected plaintext HTTP response/);
  assert.match(workflow, /\$redirect\.Scheme -eq "https"/);
  assert.match(workflow, /catch \[System\.Net\.Http\.HttpRequestException\]/);
  assert.match(workflow, /catch \[System\.Threading\.Tasks\.TaskCanceledException\]/);
});

test("Windows installer extracts full SHA-512 checksums before SHA-256 prefixes", () => {
  const source = readFileSync(
    new URL("../../scripts/legacy/configure-host-https.ps1", import.meta.url),
    "utf8",
  );
  const extractionPattern = source.match(
    /\[regex\]::Match\(\$line,\s*"([^"]+)"\)/,
  )?.[1];
  assert.ok(extractionPattern, "the installer must extract the checksum from the official file");
  const checksum = new RegExp(extractionPattern);
  const sha512 = "a".repeat(128);
  const sha256 = "b".repeat(64);
  assert.equal(checksum.exec(`${sha512} caddy.zip`)?.[1], sha512);
  assert.equal(checksum.exec(`${sha256} caddy.zip`)?.[1], sha256);
  assert.equal(
    source.split("[0-9a-fA-F]{128}|[0-9a-fA-F]{64}").length - 1,
    2,
    "both the checksum-file filter and extraction regex must prefer the full SHA-512 value",
  );
  assert.match(source, /if \(\$expected\.Length -eq 128\) \{ "SHA512" \} else \{ "SHA256" \}/);
});

test("Windows installer formats the Caddyfile before adapting it", () => {
  const source = readFileSync(
    new URL("../../scripts/legacy/configure-host-https.ps1", import.meta.url),
    "utf8",
  );
  const formatIndex = source.indexOf("& $caddyPath fmt --overwrite $caddyFile 2>$null");
  const adaptIndex = source.indexOf(
    "$validationOutput = & $caddyPath adapt --config $caddyFile --adapter caddyfile 2>&1",
  );
  assert.ok(formatIndex >= 0 && formatIndex < adaptIndex);
  assert.match(
    source,
    /if \(\$LASTEXITCODE -ne 0\) \{\s*throw "Caddy could not format the saved HTTPS configuration\."/,
  );
});

test("local HTTPS setup probes loopback before waiting for Caddy's local root", () => {
  const probe = readFileSync(
    new URL("../../scripts/legacy/local-https-probe.ps1", import.meta.url),
    "utf8",
  );
  const setup = readFileSync(
    new URL("../../scripts/legacy/setup.ps1", import.meta.url),
    "utf8",
  );
  const startup = readFileSync(
    new URL("../../scripts/legacy/test-startup-recovery.ps1", import.meta.url),
    "utf8",
  );

  assert.match(probe, /ServerCertificateValidationCallback/);
  assert.match(probe, /RequestUri\.IsLoopback/);
  assert.match(probe, /\$request\.Proxy = \$null/);
  assert.match(setup, /\$null = Invoke-LegacyLocalHttpsProbe/);
  assert.match(startup, /\$null = Invoke-LegacyLocalHttpsProbe/);
  assert.match(startup, /\$startupEnvironmentFile = Join-Path \$installRoot "config\\\.env"/);
  assert.match(startup, /\*S-1-5-18:F/);
  assert.match(startup, /icacls\.exe \$startupEnvironmentFile \/inheritance:r \/grant:r \$environmentRules/);
  assert.match(startup, /Write-StartupFailureDiagnostics/);
  assert.match(startup, /proxy\.err\.log/);
});

test("HTTPS setup preserves installer access to required protected files", () => {
  const configure = readFileSync(
    new URL("../../scripts/legacy/configure-host-https.ps1", import.meta.url),
    "utf8",
  );
  const setup = readFileSync(
    new URL("../../scripts/legacy/setup.ps1", import.meta.url),
    "utf8",
  );

  assert.match(configure, /WindowsIdentity\]::GetCurrent\(\)\.User\.Value/);
  assert.match(configure, /\$rules \+= "\*\$\{currentSid\}:\(OI\)\(CI\)F"/);
  assert.match(configure, /Protect-Path \$configRoot \$false \$true \$true/);
  assert.match(configure, /Protect-Path -Path \$statePath -IncludeCurrentUser \$true/);
  assert.match(configure, /Protect-Path \$privateRoot \$false \$true/);
  assert.doesNotMatch(configure, /Protect-Path \$privateRoot \$false \$true \$true/);
  assert.match(configure, /icacls\.exe \$Path \/grant "\*\$\{currentSid\}:F"/);
  assert.match(configure, /"\*\$\{currentSid\}:F"/);
  assert.match(configure, /icacls\.exe \$entry\.FullName \/grant:r \$currentUserRule/);
  for (const publicFile of ["host-address.txt", "host-addresses.json", "certificate-mode.txt"]) {
    assert.ok(
      configure.includes(
        `Protect-Path -Path (Join-Path $publicDirectory "${publicFile}") -IncludeUsers $true -IncludeCurrentUser $true`,
      ),
      `${publicFile}: the installer and standard users need the public configuration`,
    );
  }
  assert.match(setup, /WindowsIdentity\]::GetCurrent\(\)\.User\.Value/);
  assert.match(setup, /\$configRules \+= "\*\$\{currentSid\}:\(OI\)\(CI\)F"/);
  assert.match(setup, /\$rules \+= "\*\$\{currentSid\}:F"/);
  assert.match(setup, /icacls\.exe \$entry\.FullName \/inheritance:r \/grant:r \$entryRules/);
  assert.match(setup, /foreach \(\$secretFile in \$secretFiles\)/);
  assert.match(setup, /Get-ChildItem -LiteralPath \$LogDir -Force -Recurse/);
  assert.match(setup, /\$protectedEntries = @\(\$configEntries \+ \$logEntries\)/);
  assert.match(setup, /icacls\.exe \$entry\.FullName \/grant:r \$currentUserRule/);
  assert.doesNotMatch(setup, /icacls\.exe \$InstallRoot .*\/T/);
  assert.doesNotMatch(
    setup,
    /if \(Test-Path -LiteralPath \$markerPath -PathType Leaf\) \{ return \}/,
  );
  assert.match(
    setup,
    /Server secrets restricted to SYSTEM, Administrators, and the installing account\./,
  );
  const protection = setup.slice(
    setup.indexOf("function Protect-InstallFiles"),
    setup.indexOf("function New-AppShortcuts"),
  );
  assert.ok(!protection.includes("if (Test-Path -LiteralPath $markerPath -PathType Leaf) { return }"),
    "Reinstall must reapply secret ACLs even when uninstall retained the marker");
});

test("Windows installer checks cancel stale runs for the same workflow ref", () => {
  const workflow = read("windows-installer.yml");
  assert.match(
    workflow,
    /^concurrency:\s*\n\s+group: windows-installer-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\s*\n\s+cancel-in-progress: true$/m,
  );
});

test("pull requests automatically review dependencies and run Windows installer acceptance", () => {
  const dependencyReview = read("dependency-review.yml");
  const installerAcceptance = read("windows-installer-acceptance.yml");
  const reusableCi = read("ci.yml");
  const reusableSecurity = read("security.yml");
  const autoMerge = read("auto-merge.yml");
  const acceptanceScript = readFileSync(
    new URL("../../scripts/legacy/test-real-installer.ps1", import.meta.url),
    "utf8",
  );

  assert.match(dependencyReview, /pull_request:\s*\n\s+branches: \["main"\]/);
  assert.match(dependencyReview, /permissions:\s*\n\s+contents: read\s*\n\s+pull-requests: read/);
  assert.match(dependencyReview, /actions\/dependency-review-action@[a-f0-9]{40}/);
  assert.match(dependencyReview, /fail-on-severity: moderate/);
  assert.match(dependencyReview, /cancel-in-progress: true/);

  assert.match(installerAcceptance, /pull_request:\s*\n\s+branches: \["main"\]/);
  assert.match(installerAcceptance, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(installerAcceptance, /timeout-minutes: 180/);
  assert.match(installerAcceptance, /scripts\/legacy\/test-real-installer\.ps1/);
  assert.match(installerAcceptance, /cancel-in-progress: true/);
  assert.match(autoMerge, /timeout-minutes: 210/);
  assert.match(autoMerge, /for _ in \{1\.\.800\}; do/);
  assert.equal(
    (acceptanceScript.match(/Join-Path \$workspace "scripts\\legacy\\commit-source-revision\.ps1"/g) ?? []).length,
    2,
    "Baseline and reinstall revisions must use the current revision-commit helper",
  );
  assert.doesNotMatch(
    acceptanceScript,
    /Join-Path \$sourcePath "scripts\\legacy\\commit-source-revision\.ps1"/,
    "The previous app archive may predate the revision-commit helper",
  );
  assert.match(acceptanceScript, /controlled-schema-push-unreachable-database/);
  assert.match(
    acceptanceScript,
    /schemaPushOutput -match "Pulling schema from database"/,
    "Drizzle Kit reports progress but may not print its low-level connection error",
  );
  assert.doesNotMatch(acceptanceScript, /schemaPushOutput -match "ECONNREFUSED\|connect"/);

  assert.doesNotMatch(reusableCi, /run_windows_installer_acceptance/);
  assert.doesNotMatch(reusableCi, /Real Windows installer rollback, reinstall, and uninstall/);
  assert.doesNotMatch(reusableSecurity, /Review pull request dependencies/);
});

test("security dependency audit blocks moderate advisories and summarizes low risks", () => {
  const source = read("security.yml");
  const auditJob = source.slice(source.indexOf("  dependency-audit:"));
  const reporter = readFileSync(
    new URL("./report-low-dependency-risks.mjs", import.meta.url),
    "utf8",
  );

  assert.match(auditJob, /run: node scripts\/src\/report-low-dependency-risks\.mjs/);
  assert.match(reporter, /audit", "--json", "--audit-level=moderate/);
  assert.match(reporter, /GITHUB_STEP_SUMMARY/);
  assert.doesNotMatch(reporter, /write\(result\.stdout/);
});

test("security dependency audit includes development and transitive packages", () => {
  const source = read("security.yml");
  const auditJob = source.slice(source.indexOf("  dependency-audit:"));
  const auditRunner = readFileSync(
    new URL("./report-low-dependency-risks.mjs", import.meta.url),
    "utf8",
  );
  const installCommand = auditJob.match(/^\s+run: pnpm install[^\n]*$/m)?.[0].trim();

  assert.equal(installCommand, "run: pnpm install --frozen-lockfile",
    "install the complete locked dependency tree, including development dependencies");
  assert.match(auditJob, /run: node scripts\/src\/report-low-dependency-risks\.mjs/,
    "run the full dependency audit through its summary reporter");
  assert.match(
    auditRunner,
    /spawn\("pnpm", \["audit", "--json", "--audit-level=moderate"\]/,
    "audit the complete dependency tree without production-only or development-only filtering",
  );
});

test("security workflow reports vulnerable pinned actions by workflow", () => {
  const source = read("security.yml");
  const auditJob = source.slice(
    source.indexOf("  action-vulnerability-audit:"),
    source.indexOf("  dependency-audit:"),
  );
  const config = readFileSync(new URL("../zizmor.yml", workflowDirectory), "utf8");

  assert.match(auditJob, /name: GitHub Actions vulnerability audit/);
  assert.match(
    auditJob,
    /uses: zizmorcore\/zizmor-action@[a-f0-9]{40} # v0\.10\.0/,
    "the vulnerability scanner itself must remain SHA-pinned",
  );
  assert.match(auditJob, /inputs: \.github\/workflows/);
  assert.match(auditJob, /collect: workflows/);
  assert.match(auditJob, /strict-collection: true/);
  assert.match(auditJob, /online-audits: true/);
  assert.match(auditJob, /version: 1\.34\.0/);
  assert.match(auditJob, /advanced-security: false/);
  assert.match(auditJob, /annotations: true/,
    "findings must identify their workflow and pinned action in CI");
  assert.match(auditJob, /config: \.github\/zizmor\.yml/);
  assert.match(config, /known-vulnerable-actions/);
  assert.doesNotMatch(
    config,
    /^\s+known-vulnerable-actions:\s*\n\s+disable:\s*true/m,
    "the advisory audit must remain enabled",
  );
});

test("workflow tool version guard rejects Node.js and pnpm drift", () => {
  assert.throws(
    () =>
      assertWorkflowToolVersions(
        "fixture.yml",
        "steps:\n  - uses: actions/setup-node@sha\n    with:\n      node-version: 24",
        "26",
        "10.34.10",
      ),
    /Node\.js 24 does not match \.nvmrc major 26/,
  );
  assert.throws(
    () =>
      assertWorkflowToolVersions(
        "fixture.yml",
        "steps:\n  - uses: pnpm/action-setup@sha\n    with:\n      version: 10.34.9",
        "26",
        "10.34.10",
      ),
    /pnpm 10\.34\.9 does not match package\.json pin 10\.34\.10/,
  );
});

test("the app runtime and workflow tool versions stay aligned", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const workspace = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
  const repl = readFileSync(new URL("../../.replit", import.meta.url), "utf8");
  const nvmrc = readFileSync(new URL("../../.nvmrc", import.meta.url), "utf8").trim();
  const runtimeGuide = readFileSync(new URL("../../replit.md", import.meta.url), "utf8");
  const nodeMajor = /^\d+/.exec(nvmrc)?.[0];
  const pnpmVersion = /^pnpm@(.+)$/.exec(packageJson.packageManager)?.[1];

  assert.ok(nodeMajor, ".nvmrc must contain a Node.js version");
  assert.ok(pnpmVersion, "package.json must pin pnpm in packageManager");
  assert.equal(
    /^>=?(\d+)/.exec(packageJson.engines.node)?.[1],
    nodeMajor,
    "package.json Node.js engine must agree with the .nvmrc major",
  );
  assert.match(workspace, new RegExp(`^  '@types/node': \\^${nodeMajor}\\.`, "m"));
  assert.match(repl, new RegExp(`nodejs-${nodeMajor}`));
  assert.match(
    runtimeGuide,
    /runs whichever pnpm\s+Replit provides, which can be an older patch than the pin/s,
  );

  for (const name of readdirSync(workflowDirectory).filter((entry) => entry.endsWith(".yml"))) {
    const source = read(name);
    assertWorkflowToolVersions(name, source, nodeMajor, pnpmVersion);
  }
  assert.match(read("playwright.yml"), new RegExp(`ubuntu24\\.04-node${nodeMajor}-`));
});

test("one automatic orchestrator runs all gates on pull requests and main pushes", () => {
  const source = read("readiness.yml");
  assert.match(source, /push:\s*\n\s+branches: \["main"\]/);
  assert.doesNotMatch(source, /branches: \["\*\*"\]/,
    "feature-branch pushes must not duplicate a pull request's full readiness matrix");
  assert.match(source, /^  pull_request:\s*$/m);
  assert.match(source, /workflow_dispatch:/);
  assert.match(source, /schedule:/);
  assert.match(source, /needs: \[workspace, security, browser, api-load, lockfile, codegen, pwa, mobile, codeql, installer, actionlint, schema, api-coverage\]/);
  const autoMerge = read("auto-merge.yml");
  assert.match(autoMerge, /workflows:\s*\["Legacy automated readiness"\]/);
  assert.match(autoMerge, /workflow_run\.event == 'pull_request'/);
  assert.match(autoMerge, /gate_changes=\$\(gh api --paginate/);
  assert.match(autoMerge, /startswith\("\.github\/workflows\/"\)/);
  assert.match(autoMerge, /CI, readiness, or test-launcher changes require a human merge/);
  assert.match(autoMerge, /headRefOid == \$sha/);
  assert.match(autoMerge, /isDraft/);
  assert.match(autoMerge, /Draft pull requests are not auto-merged/);
  assert.match(autoMerge, /gh pr checks/);
  assert.match(autoMerge, /select\(\.state != "SUCCESS"\)/,
    "auto-merge must reject skipped, cancelled, failed, and unavailable checks");
  assert.doesNotMatch(autoMerge, /state != "SUCCESS" and \.state != "SKIPPED"/,
    "a skipped check is not green");
  assert.match(autoMerge, /gh pr merge "\$pr_url" --squash --auto/);
  assert.doesNotMatch(autoMerge, /--auto\s*\|\|/);
  assert.match(source, /uses: \.\/\.github\/workflows\/api-load-workload\.yml/);
  assert.match(read("api-load-workload.yml"), /workflow_call:/);
  const summaryJob = source.slice(source.indexOf("  summary:"));
  const needs = /needs: \[([^\]]+)\]/.exec(summaryJob)?.[1].split(",").map(name => name.trim());
  assert.deepEqual(needs?.sort(), [...REQUIRED_GATES].sort(),
    "The summary evaluator must require every workflow dependency");
  assert.match(source, /  security:\n    uses: \.\/\.github\/workflows\/security\.yml\n    permissions:\n      contents: read/);
  assert.match(source, /  codeql:\n    uses: \.\/\.github\/workflows\/codeql\.yml\n    permissions:\n      security-events: write\n      packages: read/);
  assert.doesNotMatch(source.split("jobs:")[0], /security-events: write/,
    "CodeQL write permission must not be granted to every readiness job");
  const categoryCheck = source.slice(
    source.indexOf("  codeql-category-drift:"),
    source.indexOf("  installer:"),
  );
  assert.match(categoryCheck, /if: github\.event_name == 'pull_request'/);
  assert.match(categoryCheck, /security-events: read/);
  assert.match(categoryCheck, /GITHUB_BASE_SHA:/);
  assert.match(categoryCheck, /GITHUB_HEAD_SHA:/);
  assert.match(categoryCheck, /run: node scripts\/src\/check-codeql-categories\.mjs/);
  assert.doesNotMatch(categoryCheck, /security-events: write/);
  const categoryAudit = source.slice(
    source.indexOf("  codeql-category-audit:"),
    source.indexOf("  installer:"),
  );
  assert.match(categoryAudit, /needs: \[codeql\]/);
  assert.match(categoryAudit, /if: always\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'\)/);
  assert.match(categoryAudit, /security-events: read/);
  assert.match(categoryAudit, /fetch-depth: 0/);
  assert.match(categoryAudit, /GITHUB_CODEQL_CATEGORY_MODE: default-branch/);
  assert.match(categoryAudit, /run: node scripts\/src\/check-codeql-categories\.mjs/);
  assert.doesNotMatch(categoryAudit, /security-events: write/);
  assert.match(source, /if: always\(\)/);
  assert.match(source, /READINESS_RESULTS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(source, /run: node scripts\/src\/automated-readiness\.mjs/);
  for (const name of [
    "ci.yml",
    "security.yml",
    "playwright.yml",
    "api-load-workload.yml",
    "lockfile.yml",
    "codegen.yml",
    "pwa-checks.yml",
    "mobile-platforms.yml",
    "codeql.yml",
    "installer-check.yml",
    "actionlint.yml",
    "schema-drift.yml",
    "api-coverage.yml",
  ]) {
    assert.ok(source.includes(`uses: ./.github/workflows/${name}`));
    assert.match(read(name), /workflow_call:/);
    assert.doesNotMatch(read(name), /^  (?:pull_request|push):/m, "Do not duplicate automatic runs");
    assert.doesNotMatch(read(name), /^  schedule:/m, "Only the readiness orchestrator owns scheduled runs");
  }
});

test("advanced CodeQL scans preserve their configured categories and custom query config", () => {
  const expectedCategories = new Map([
    ["codeql.yml", ".github/workflows/readiness.yml:analyze"],
  ]);

  for (const [name, category] of expectedCategories) {
    const source = read(name);
    assert.match(source, /languages:\s*javascript-typescript,\s*actions/);
    assert.match(source, /config-file:\s*\.\/\.github\/codeql\/codeql-config\.yml/);
    assert.match(
      source,
      new RegExp(`category:\\s*["']?${category.replaceAll(".", "\\.")}["']?`),
      `${name}: preserve the CodeQL analysis category GitHub expects`,
    );
  }
  assert.doesNotMatch(read("security.yml"), /^\s+codeql:\s*$/m,
    "security workflow must not publish a duplicate CodeQL analysis");
});

test("Firefox runs the isolated authenticated lifecycle and reconnect scenarios", () => {
  const source = read("playwright.yml");
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "firefox"), {
    lane: "firefox", config: "firefox", browsers: "firefox", browser_cache: "firefox",
  });
  assert.match(source, /playwright install --with-deps \$\{\{ matrix\.browsers \}\}/);
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.firefox.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /releaseBrowserWebServers\(\)/);
  assert.match(config, /Desktop Firefox/);
  assert.match(config, /width: 390/);
  assert.match(config, /retries: 0/);
});

test("cold browser setup is scoped to toolchain changes and reports intentional omissions", () => {
  const source = read("playwright.yml");
  const detection = source.slice(
    source.indexOf("Detect browser toolchain or runner changes"),
    source.indexOf("Check browser orchestration and streaming throttle"),
  );
  assert.match(detection, /git diff --name-only/);
  assert.match(detection, /EVENT_NAME" == "schedule"/);
  assert.match(detection, /EVENT_NAME" == "workflow_dispatch"/);
  for (const input of [
    "pnpm-lock\\.yaml",
    "package\\.json",
    "pnpm-workspace\\.yaml",
    "\\.nvmrc",
    "\\.github/workflows/playwright\\.yml",
    "artifacts/run-calculator/package\\.json",
    "artifacts/run-calculator/playwright",
  ]) assert.ok(detection.includes(input), `missing cold-smoke trigger path ${input}`);
  assert.match(detection, /reason="browser toolchain files changed"/);
  assert.match(detection, /reason="no browser toolchain files changed"/);
  assert.match(detection, /Cold browser setup smoke: \$result/);
  assert.match(detection, /Full Chromium\/WebKit regression matrix: still required/);

  const smoke = source.slice(
    source.indexOf("  cold-browser-setup:"),
    source.indexOf("  browser-regressions:"),
  );
  assert.match(smoke, /needs: browser-matrix/);
  assert.match(smoke, /cold-browser-smoke == 'true'/);
  assert.match(smoke, /runs-on: ubuntu-24\.04/);
  assert.match(smoke, /timeout-minutes: 60/);
  assert.match(smoke, /PLAYWRIGHT_BROWSERS_PATH=\$RUNNER_TEMP\/playwright-cold-browsers.*\$GITHUB_ENV/s);
  assert.match(smoke, /rm -rf "\$PLAYWRIGHT_BROWSERS_PATH"/);
  assert.match(smoke, /playwright install --with-deps chromium webkit/);
  assert.match(smoke, /pnpm run check:e2e:browser-install/);
  assert.match(smoke, /Cold browser setup: \$result/);
  assert.doesNotMatch(smoke, /actions\/cache\/restore/);
  assert.doesNotMatch(smoke, /actions\/cache\/save/);

  const browserMatrix = source.slice(
    source.indexOf("  browser-regressions:"),
    source.indexOf("  windows-browser-regressions:"),
  );
  assert.match(browserMatrix, /matrix: \$\{\{ fromJSON\(needs\.browser-matrix\.outputs\.matrix\) \}\}/);
  assert.doesNotMatch(browserMatrix, /cold-browser-smoke/);
  assert.match(source, /windows-browser-regressions:[\s\S]*?matrix: \$\{\{ fromJSON\(needs\.browser-matrix\.outputs\.windows_matrix\) \}\}/);

  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  assert.equal(packageJson.scripts["check:e2e:browser-install"], "node scripts/check-browser-install.mjs");
  const launcher = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/check-browser-install.mjs", import.meta.url,
  ), "utf8");
  assert.match(launcher, /\["Chromium", chromium\]/);
  assert.match(launcher, /\["WebKit", webkit\]/);
  assert.match(launcher, /engine\.launch\(\{ headless: true \}\)/);
  assert.match(launcher, /browser\.version\(\)/);
});

test("earlier responsive, focus, peer-recovery and runtime-error ports run automatically", () => {
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "legacy-transfer"), {
    lane: "legacy-transfer", config: "legacy-transfer", browsers: "chromium", browser_cache: "chromium",
  });
  assert.match(read("playwright.yml"), /legacy-ci-guards\.mjs --\s+pnpm exec playwright test/);
  assert.match(read("security.yml"), /node scripts\/src\/legacy-ci-guards\.mjs/);
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.legacy-transfer.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /grep: \/earlier transfer:\//);
  const source = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/release-webkit-smoke.spec.ts", import.meta.url,
  ), "utf8");
  assert.match(source, /page\.on\("pageerror"/);
  assert.match(source, /"Uncaught browser exceptions"/);
  for (const title of [
    "station workspaces fit six widths and expose named controls",
    "settings keyboard containment restores focus after Escape",
    "reconnect adopts peer values without stale autosave overwrite",
  ]) assert.ok(source.includes(`test("earlier transfer: ${title}"`));
});

test("mixed-engine configs cannot apply the Chromium executable to WebKit", () => {
  for (const name of ["phone", "reduced-motion"]) {
    const config = readFileSync(new URL(
      `../../artifacts/run-calculator/playwright.${name}.config.ts`, import.meta.url,
    ), "utf8");
    const globalUse = config.slice(config.indexOf("  use: {"), config.indexOf("  projects: ["));
    assert.doesNotMatch(globalUse, /executablePath/, `${name}: global binary overrides every engine`);
    assert.match(config.slice(config.indexOf("  projects: [")), /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH/);
    assert.match(config, /webkitLaunchOptions\(\)/);
  }
});

test("WebKit-only lanes do not resolve Chromium during config loading", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.live-authority-continuation.config.ts",
    import.meta.url,
  ), "utf8");
  assert.match(config, /const selectedBrowser = casePlan\.project\.startsWith\("webkit-"\)/);
  assert.match(config, /const selectedViewport = viewports\.find/);
  assert.match(config, /selectedBrowser === "chromium"\s*\?\s*\{\s*executablePath: resolveChromiumExecutable\(\)/);
  assert.doesNotMatch(config, /const allProjects =/,
    "Do not construct unselected Chromium projects for WebKit-only jobs");

  const startupConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.run-startup.config.ts",
    import.meta.url,
  ), "utf8");
  assert.match(startupConfig, /LANE_TEST_PROJECTS\?\.split\(","\)/);
  assert.match(startupConfig, /const chromiumRequested = requestedProjectNames\.length === 0/);
  assert.doesNotMatch(
    startupConfig.slice(startupConfig.indexOf("  use: {"), startupConfig.indexOf("  projects: [")),
    /resolveChromiumExecutable/,
    "A selected WebKit project must not inherit a Chromium executable lookup",
  );
});

test("Windows browser web servers receive environment values without POSIX shell syntax", () => {
  const calendar = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.calendar.config.ts",
    import.meta.url,
  ), "utf8");
  const homeOpening = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.home-opening-measurement.config.ts",
    import.meta.url,
  ), "utf8");

  assert.match(calendar, /command: "node \.\/node_modules\/vite\/bin\/vite\.js/);
  assert.match(calendar, /env: \{ PORT: String\(port\) \}/);
  assert.doesNotMatch(calendar, /PORT=\$\{port\} exec/);
  assert.match(homeOpening, /cwd: apiRoot/);
  assert.match(homeOpening, /NODE_ENV: "development"/);
  assert.match(homeOpening, /VITE_API_PROXY_TARGET: apiUrl/);
  assert.doesNotMatch(homeOpening, /NODE_ENV=development PORT=|VITE_API_PROXY_TARGET=\$\{/);
});

test("WebKit CI loads without Chromium while Chromium accepts an optional path", () => {
  const calculatorRoot = new URL("../../artifacts/run-calculator/", import.meta.url);
  const ciConfig = readFileSync(new URL("playwright.ci.config.ts", calculatorRoot), "utf8");
  const webkitConfig = readFileSync(
    new URL("playwright.webkit-ci.config.ts", calculatorRoot),
    "utf8",
  );
  const sharedConfig = readFileSync(new URL("playwright.base.config.ts", calculatorRoot), "utf8");
  const inventoryScript = readFileSync(
    new URL("scripts/check-ci-shards.mjs", calculatorRoot),
    "utf8",
  );
  assert.match(ciConfig, /playwrightBaseConfig/);
  assert.match(ciConfig, /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH/);
  assert.doesNotMatch(ciConfig, /resolveChromiumExecutable/);
  assert.doesNotMatch(webkitConfig, /resolveChromiumExecutable|from "\.\/playwright\.config"/);
  assert.match(sharedConfig, /validateBrowserSpecSyntaxDirectory/);
  const releaseInventoryCheck = inventoryScript.slice(
    inventoryScript.indexOf('if (engine === "chromium") {'),
    inventoryScript.indexOf("const selections ="),
  );
  assert.ok(releaseInventoryCheck.includes("playwright.config.ts"));
  assert.doesNotMatch(
    inventoryScript.slice(0, inventoryScript.indexOf('if (engine === "chromium") {')),
    /playwright\.config\.ts/,
    "WebKit inventory must not resolve the release Chromium config",
  );
});

test("Playwright local server commands remain portable across operating systems", () => {
  const source = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.release-servers.ts", import.meta.url,
  ), "utf8");
  assert.match(source, /command: "pnpm run build && node --enable-source-maps \.\/dist\/index\.mjs"/);
  assert.match(source, /const calculatorRoot = process\.cwd\(\)/);
  assert.match(source, /cwd: apiRoot/);
  assert.match(source, /NODE_ENV: "development"/);
  assert.match(source, /PORT: releaseApiPort/);
  assert.match(source, /command: webCommand/);
  assert.match(source, /pnpm exec vite preview/);
  assert.match(source, /VITE_API_PROXY_TARGET: RELEASE_BROWSER_API_URL/);
  assert.doesNotMatch(source, /\bexport\s+NODE_ENV|\bexec\s+\.\/node_modules\/\.bin\/vite/);
});

test("bounded workload coverage owns an isolated database and retains only synthetic metrics", () => {
  const source = read("ci.yml");
  assert.match(source, /pg_config --bindir/);
  assert.match(source, /run: node scripts\/src\/run-api-load-workload\.mjs/);
  assert.match(source, /path: generated-artifacts\/api-load-workload\/metrics\.json/);
  const runner = readFileSync(new URL("./run-api-load-workload.mjs", import.meta.url), "utf8");
  assert.match(runner, /Refusing to run the API workload test in a production environment/);
  assert.match(runner, /API_LOAD_TEST_DISPOSABLE_DB: "1"/);
  assert.match(runner, /await stopPostgres\(\)/);
});

test("CSP tests trust their disposable CA without disabling TLS validation", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.csp-production.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /process\.env\.NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.CSP_TRUST_DISPOSABLE_CA === "1"/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(config, /NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']0/);
  assert.match(read("playwright.yml"), /matrix\.config == 'csp-production' && '1' \|\| '0'/);
});

test("browser shards retain isolated data and safe failure evidence", () => {
  const source = read("playwright.yml");
  assert.match(source, /fromJSON\(needs\.browser-matrix\.outputs\.matrix\)/);
  for (let n = 1; n <= 4; n++) {
    assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === `chromium-${n}`), {
      lane: `chromium-${n}`, config: "ci", shard: `${n}/4`, browsers: "chromium", browser_cache: "chromium",
    });
    assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === `webkit-full-${n}`), {
      lane: `webkit-full-${n}`, config: "webkit-ci", shard: `${n}/4`, browsers: "webkit",
      browser_cache: "webkit", shard_strategy: "measured",
    });
  }
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "compatibility"), {
    lane: "compatibility", config: "compatibility",
    browsers: "chromium webkit", browser_cache: "chromium-webkit",
  });
  assert.match(source, /fail-fast: false/);
  assert.match(source, /image: docker\.io\/library\/postgres:16/);
  assert.match(source, /POSTGRES_DB: run_calc_e2e/);
  assert.match(source, /E2E_APPROVED_DESTRUCTIVE_MODE: "1"/);
  assert.match(source, /if: always\(\)/);
  assert.match(source, /trace_policy=off/);
  assert.doesNotMatch(source, /--trace=retain-on-failure/);
  assert.match(source, /--trace=\$trace_policy/);
  assert.match(source, /artifacts\/run-calculator\/test-results\//);
  assert.match(source, /artifacts\/run-calculator\/playwright-report\//);
  assert.match(source, /name: playwright-\$\{\{ matrix\.lane \}\}-evidence/);
  assert.match(source, /Restore versioned Playwright browser cache/);
  assert.match(source, /actions\/cache\/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/);
  assert.match(source, /actions\/cache\/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/);
  assert.match(source, /Use Ubuntu feeds for browser dependency setup/);
  assert.match(source, /^\s+if sudo grep -q "packages\.microsoft\.com" "\$source"; then$/m);
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  assert.match(source, /Build publish assets required by full-browser startup coverage/);
  assert.match(source, /if: matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci' \|\| matrix\.config == 'chrome-ci'/);
  assert.match(source, /PLAYWRIGHT_HTML_OUTPUT_DIR: \$\{\{ matrix\.config == 'webkit-ci' && 'playwright-report\/ci-webkit'/);
  assert.match(source, /Install lane browser engines and verify cached revisions/);
  assert.match(source, /matrix\.browsers/);
  assert.match(source, /Verify complete Chromium shard inventory/);
  assert.match(source, /Verify complete Playwright WebKit shard inventory/);
  assert.match(source, /CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'measured' \}\}/);
  assert.match(source, /matrix\.lane == 'chromium-1'/);
  assert.match(source, /Select complete lanes for this run/);
  assert.match(source, /browser-ci-matrix\.mjs/);
  assert.equal(BROWSER_CI_LANES.length, 43);
  assert.equal(new Set(BROWSER_CI_LANES.map((lane) => lane.lane)).size, 43);
  const windowsLanes = browserCiWindowsMatrix("all").include;
  assert.equal(windowsLanes.length, 36);
  assert.ok(windowsLanes.some((lane) => lane.config === "ci"));
  assert.ok(windowsLanes.some((lane) => lane.config === "webkit-ci"));
  assert.ok(windowsLanes.some((lane) => lane.config === "firefox"));
  assert.ok(!windowsLanes.some((lane) => lane.config === "chrome-ci"));
  assert.ok(!windowsLanes.some((lane) => lane.config === "csp-production"));
  assert.ok(!windowsLanes.some((lane) => lane.config.startsWith("import-gold")));
  assert.ok(!windowsLanes.some((lane) => lane.config === "feature-review"));
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "import-gold-apply"), {
    lane: "import-gold-apply", config: "import-gold", browsers: "chromium", browser_cache: "chromium",
  });
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "import-gold-ordinary"), {
    lane: "import-gold-ordinary", config: "import-gold-ordinary",
    browsers: "chromium", browser_cache: "chromium",
  });
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "import-gold-approvals"), {
    lane: "import-gold-approvals", config: "import-gold-approvals",
    browsers: "chromium webkit", browser_cache: "chromium-webkit",
  });
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "import-gold-lab"), {
    lane: "import-gold-lab", config: "import-gold-lab",
    browsers: "chromium webkit", browser_cache: "chromium-webkit",
  });
  assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === "feature-review"), {
    lane: "feature-review", config: "feature-review",
    browsers: "chromium webkit", browser_cache: "chromium-webkit",
  });
  assert.deepEqual(
    windowsLanes.find((lane) => lane.lane === "home-opening")?.projects,
    ["desktop-chromium", "phone-chromium"],
    "Windows must retain every selected Home-opening browser project",
  );
  const browserGuide = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/README.md", import.meta.url,
  ), "utf8");
  assert.match(browserGuide, /current 243-case CI inventory/);
  assert.match(browserGuide, /Routine CI retains\s+all 43 lanes/);
  assert.match(browserGuide, /full four-shard Playwright Chromium and WebKit suites cover Linux and\s+Windows/);
  assert.match(browserGuide, /Focused Firefox desktop and narrow-screen lifecycle\/reconnect lanes run on both\s+operating systems/);
  assert.match(browserGuide, /no physical Android\/iOS device endpoint/);
  assert.doesNotMatch(browserGuide, /same 241-case CI inventory|all 37 lanes|all 38 lanes|all 42 lanes/);
  assert.match(source, /windows_matrix: \$\{\{ steps\.lanes\.outputs\.windows_matrix \}\}/);
  assert.match(source, /runs-on: windows-latest/);
  assert.match(source, /matrix: \$\{\{ fromJSON\(needs\.browser-matrix\.outputs\.windows_matrix\) \}\}/);
  assert.match(source, /Start isolated Windows PostgreSQL cluster/);
  assert.match(source, /Summarize Windows full-browser coverage/);
  assert.match(
    source,
    /if: always\(\) && !matrix\.baseline_capture && !matrix\.diagnostic_spec && !matrix\.diagnostic_specs && \(matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'\)/,
  );
  assert.match(source, /Stop isolated Windows PostgreSQL cluster/);
  assert.match(source, /Summarize branded Chrome browser and operating system/);
  for (const lane of BROWSER_CI_LANES) {
    assert.ok(lane.browsers, `${lane.lane}: required engines must be explicit`);
    assert.ok(lane.browser_cache, `${lane.lane}: cache grouping must be explicit`);
  }
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /workers: 1/);
  assert.match(config, /Keep the CI runner concurrency unchanged/);
  const baseConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.base.config.ts", import.meta.url,
  ), "utf8");
  assert.match(baseConfig, /screenshot: "only-on-failure"/);
  assert.match(baseConfig, /trace: "retain-on-failure"/);
  const calculatorFiles = readdirSync(new URL("../../artifacts/run-calculator/", import.meta.url));
  const browserSpecs = readdirSync(new URL("../../artifacts/run-calculator/e2e/", import.meta.url));
  for (const name of [
    "playwright.android-chrome-device.config.ts",
    "playwright.ios-safari-pwa.config.ts",
  ]) assert.ok(!calculatorFiles.includes(name));
  for (const name of [
    "android-chrome-device.spec.ts",
    "ios-safari-pwa-device.spec.ts",
  ]) assert.ok(!browserSpecs.includes(name));
  const mixPlan = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/mix-plan.spec.ts", import.meta.url,
  ), "utf8");
  assert.match(mixPlan, /test\.describe\.parallel\("Mix Plan/);
  assert.match(mixPlan, /async function browserTodayStr\(page: Page\)/);
  assert.match(
    mixPlan,
    /test\.beforeEach\(async \(\{ page \}\) => \{[\s\S]*?DELETE FROM daily_sync[\s\S]*?browserTodayStr\(page\)/,
  );
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  assert.equal(packageJson.scripts["check:e2e:ci-shards"], "node scripts/check-ci-shards.mjs");
  assert.equal(
    packageJson.scripts["check:e2e:ci-webkit-shards"],
    "node scripts/check-ci-shards.mjs --engine=webkit",
  );
  const inventoryScript = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/check-ci-shards.mjs", import.meta.url,
  ), "utf8");
  assert.match(inventoryScript, /--engine=chromium/u);
  assert.match(inventoryScript, /--engine=webkit/u);
  assert.match(inventoryScript, /--list/);
  assert.match(inventoryScript, /ciShardArguments/);
  assert.match(inventoryScript, /buildChromiumShardLists/);
  assert.match(inventoryScript, /isBuiltinWebkitCalibration/);
  assert.match(source, /selection="\$\(node scripts\/webkit-shard-selection\.mjs/);
  assert.match(source, /selection="\$\(node scripts\/chromium-shard-selection\.mjs/);
  assert.match(source, /CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'measured' \}\}/);
  assert.match(inventoryScript, /playwright\.config\.ts/);
  assert.match(inventoryScript, /playwright\.webkit-ci\.config\.ts/);
  assert.match(inventoryScript, /exactly once/);
  assert.match(inventoryScript, /FULL_BROWSER_CI_ONLY_CASE_IDENTITIES/);
  const webkitConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.webkit-ci.config.ts", import.meta.url,
  ), "utf8");
  const chromiumCiConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(webkitConfig, /playwright\.ci\.config/);
  assert.match(webkitConfig, /webkitLaunchOptions/);
  assert.match(webkitConfig, /Desktop Safari/);
  assert.match(chromiumCiConfig, /ci-results\.json/);
  assert.match(webkitConfig, /ci-webkit-results\.json/);
  assert.match(webkitConfig, /PLAYWRIGHT_WEBKIT_FOCUSED_LOCAL === "1"/);
  assert.match(webkitConfig, /test-results\/local-webkit-focused/);
  assert.match(webkitConfig, /playwright-report\/local-webkit-focused/);
  assert.match(webkitConfig, /test-results\/ci-webkit/);
  assert.match(webkitConfig, /playwright-report\/ci-webkit/);
  const focusedWebkitRunner = readFileSync(new URL(
    "./run-local-webkit-ci.sh", import.meta.url,
  ), "utf8");
  assert.match(focusedWebkitRunner, /PLAYWRIGHT_WEBKIT_FOCUSED_LOCAL=1/);
  assert.match(source, /id: browser-cache/);
  assert.match(source, /PLAYWRIGHT_CACHE_MATCHED_KEY/);
  assert.match(source, /Summarize browser coverage, reliability, and timing/);
  assert.match(source, /name: Summarize browser coverage, reliability, and timing[\s\S]*?CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'measured' \}\}/);
  assert.match(source, /actions\/cache\/restore@[a-f0-9]{40}/);
  assert.match(source, /actions\/cache\/save@[a-f0-9]{40}/);
  assert.match(source, /runs-on: ubuntu-24\.04/);
  assert.match(source, /cold_browser_cache/);
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  const browserCacheBlock = source.slice(
    source.indexOf("Restore versioned Playwright browser cache"),
    source.indexOf("Install lane browser engines and verify cached revisions"),
  );
  assert.match(browserCacheBlock, /matrix\.browser_cache \}\}-v1/);
  assert.match(browserCacheBlock, /restore-keys:[\s\S]*matrix\.browser_cache \}\}-/);
  assert.match(browserCacheBlock, /same lockfile, runner, and browser group/);
  const resultReporter = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/report-ci-browser-results.mjs", import.meta.url,
  ), "utf8");
  assert.match(resultReporter, /Shard wall time/);
  assert.match(resultReporter, /Sum of test-attempt time/);
  assert.match(resultReporter, /Browser setup cache/);
  assert.match(resultReporter, /summary\.skipped > 0/);
  assert.match(resultReporter, /"--reporter=list"/);
});

test("Chromium shard selection spreads Mix Plan cases without changing other assignments", () => {
  const mixPlan = Array.from({ length: 8 }, (_, index) =>
    `${MIX_PLAN_SPEC} :: Mix Plan case ${index + 1}`,
  );
  const others = [
    "artifacts/run-calculator/e2e/alpha.spec.ts :: alpha",
    "artifacts/run-calculator/e2e/beta.spec.ts :: beta",
    "artifacts/run-calculator/e2e/gamma.spec.ts :: gamma",
    "artifacts/run-calculator/e2e/delta.spec.ts :: delta",
  ];
  const allTests = [...mixPlan, ...others];
  const baseShards = [
    [...mixPlan, others[0]],
    [others[1]],
    [others[2]],
    [others[3]],
  ];

  const planned = planChromiumShardTests({ allTests, baseShards });
  const mixPlanCounts = planned.map((shard) => shard.filter((identity) =>
    identity.startsWith(`${MIX_PLAN_SPEC} :: `)).length);
  assert.equal(mixPlanCounts.filter((count) => count > 0).length, 3);
  assert.equal(mixPlanCounts.reduce((sum, count) => sum + count, 0), mixPlan.length);
  for (let index = 0; index < baseShards.length; index += 1) {
    assert.deepEqual(
      planned[index].filter((identity) => !identity.startsWith(`${MIX_PLAN_SPEC} :: `)),
      baseShards[index].filter((identity) => !identity.startsWith(`${MIX_PLAN_SPEC} :: `)),
    );
  }
  assert.equal(planned.flat().length, allTests.length);
  assert.deepEqual([...planned.flat()].sort(), [...allTests].sort());
});

test("bounded manual calibration retains every full-engine shard and routine CI retains all lanes", () => {
  assert.deepEqual(browserCiMatrix().include, BROWSER_CI_LANES);
  assert.deepEqual(browserCiMatrix("all").include, BROWSER_CI_LANES);
  assert.deepEqual(browserCiMatrix("full-browsers").include,
    BROWSER_CI_LANES.filter((lane) => ["ci", "webkit-ci"].includes(lane.config)));
  assert.equal(browserCiMatrix("full-browsers").include.length, 8);
  assert.deepEqual(browserCiMatrix("full-browsers").include.map((lane) => lane.config), [
    "ci", "webkit-ci", "ci", "webkit-ci", "ci", "webkit-ci", "ci", "webkit-ci",
  ]);
  assert.deepEqual(
    browserCiMatrix("full-browsers").include.slice(0, 4).map((lane) => lane.lane),
    ["chromium-1", "webkit-full-1", "chromium-2", "webkit-full-2"],
    "the first runner wave should include both engines to limit added wall time",
  );
  assert.deepEqual(browserCiMatrix("webkit").include,
    BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci"));
  assert.equal(browserCiMatrix("webkit").include.length, 4);
  const webkitCalibration = browserCiMatrix("webkit-calibration").include;
  assert.equal(webkitCalibration.length, 4);
  assert.ok(webkitCalibration.every((lane) => lane.shard_strategy === "builtin"));
  assert.deepEqual(browserCiMatrix("pwa-diagnostic").include, [{
    ...BROWSER_CI_LANES.find((lane) => lane.config === "pwa"),
    lane: "pwa-worker-lifecycle-diagnostic",
    grep: "confirmed manual two-build handoff",
    projects: ["chromium", "phone-chromium", "tablet-portrait-chromium"],
    worker_diagnostics: true,
  }]);
  assert.match(read("playwright.yml"), /PWA_WORKER_DIAGNOSTICS: \$\{\{ inputs\.suite == 'pwa-diagnostic'/);
  assert.doesNotMatch(read("playwright.yml"), /PWA_WORKER_DIAGNOSTICS:.*baseline-repairs/);
  assert.match(read("playwright.yml"), /args\+=\(--grep "\$LANE_TEST_GREP"\)/);
  assert.deepEqual(browserCiMatrix("manager-diagnostic").include.map((lane) => lane.config),
    ["ci", "webkit-ci"]);
  assert.ok(browserCiMatrix("manager-diagnostic").include.every((lane) =>
    lane.diagnostic_spec === "e2e/manager-action-queue-stale.spec.ts"));
  const failureDiagnostics = browserCiMatrix("full-browser-diagnostics").include;
  assert.deepEqual(failureDiagnostics.map((lane) => lane.lane), [
    "webkit-full-inventory-failure-diagnostics",
    "chromium-baseline-failure-diagnostics",
  ]);
  assert.ok(failureDiagnostics.every((lane) => lane.diagnostic_specs.length > 0));
  assert.ok(failureDiagnostics[0].diagnostic_specs.includes("e2e/screen-off-wake.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/recipe-refresh-start-freeze.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/home-deferred-panels.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/sync-convergence.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/visual-regression.spec.ts"));
  assert.match(failureDiagnostics[0].grep, /cheese recipe edits refresh pending runs/);
  assert.match(failureDiagnostics[0].grep, /sauce recipe refresh stays with its original run/);
  assert.match(failureDiagnostics[0].grep, /wake enforces reset epoch and client-date scope/);
  assert.match(failureDiagnostics[1].grep, /Home opens each deferred panel/);
  assert.match(failureDiagnostics[1].grep, /desktop production states: live run/);
  assert.match(read("playwright.yml"), /DIAGNOSTIC_SPECS: \$\{\{ join\(matrix\.diagnostic_specs, ' '\) \}\}/);
  assert.match(read("playwright.yml"), /read -r -a diagnostic_specs <<< "\$DIAGNOSTIC_SPECS"/);
  assert.match(read("playwright.yml"), /!matrix\.diagnostic_specs && \(matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'\)/);
  assert.deepEqual(browserCiMatrix("webkit-dialog-speed-diagnostic").include, [
    {
      lane: "webkit-dialog-speed-regression-diagnostic",
      config: "webkit-ci",
      browsers: "webkit",
      browser_cache: "webkit",
      diagnostic_specs: [
        "e2e/department-workflow-navigation.spec.ts",
        "e2e/phone-layout.spec.ts",
        "e2e/screen-off-wake.spec.ts",
      ],
      grep: "production, warehouse, QC, and management remain connected"
        + "|Floor Mode remains opaque and closable at 375x812"
        + "|focused sign-in fields stay reachable when the virtual keyboard reduces the viewport"
        + "|speed adjustment during a dough run stays aligned across screen wake",
    },
    {
      lane: "chromium-speed-cadence-diagnostic",
      config: "ci",
      browsers: "chromium",
      browser_cache: "chromium",
      diagnostic_specs: ["e2e/phone-layout.spec.ts", "e2e/screen-off-wake.spec.ts"],
      grep: "focused sign-in fields stay reachable when the virtual keyboard reduces the viewport"
        + "|speed adjustment during a dough run stays aligned across screen wake",
    },
  ]);
  assert.deepEqual(browserCiMatrix("sync-diagnostic").include, [{
    ...BROWSER_CI_LANES.find((lane) => lane.config === "sync-convergence"),
    lane: "sync-recovery-phone-write-diagnostic",
    diagnostic_spec: "e2e/sync-convergence.spec.ts",
    grep: "measures canonical edit and foreground recovery latency",
    projects: ["phone-chromium", "tablet-landscape-chromium"],
  }]);
  const calibration = browserCiMatrix("webkit-calibration").include;
  const routineWebkit = BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci");
  assert.equal(calibration.length, 4);
  assert.ok(calibration.every((lane) =>
    lane.config === "webkit-ci" && lane.shard_strategy === "builtin"));
  assert.ok(routineWebkit.every((lane) => lane.shard_strategy === "measured"));
  assert.deepEqual(
    calibration.map(({ shard_strategy: _strategy, ...lane }) => lane),
    routineWebkit.map(({ shard_strategy: _strategy, ...lane }) => lane),
  );
  const captures = browserCiMatrix("visual-baselines").include;
  assert.equal(captures.length, 2);
  assert.deepEqual(captures.map((lane) => lane.config), ["ci", "webkit-ci"]);
  assert.ok(captures.every((lane) => lane.baseline_capture && !lane.shard));
  assert.ok(browserCiMatrix().include.every((lane) => !lane.baseline_capture));
  const repairs = browserCiMatrix("baseline-repairs").include;
  assert.equal(repairs.length, 9);
  assert.equal(repairs.filter((lane) => !lane.diagnostic_spec).length, 7);
  assert.ok(repairs.filter((lane) => !lane.diagnostic_spec)
    .every((lane) => BROWSER_CI_LANES.includes(lane) && !lane.shard));
  assert.deepEqual(repairs.filter((lane) => lane.diagnostic_spec).map((lane) => lane.config),
    ["ci", "webkit-ci"]);
  assert.throws(() => browserCiMatrix("chromium-1"), /Unknown browser CI scope/);
  assert.match(read("playwright.yml"), /BROWSER_SUITE: \$\{\{ inputs\.suite \|\| 'all' \}\}/);
  assert.match(read("playwright.yml"), /!matrix\.baseline_capture/);
  assert.match(read("playwright.yml"), /args\+=\(e2e\/visual-regression\.spec\.ts --update-snapshots\)/);
});

test("CSP checks trust a disposable CA without disabling certificate verification", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.csp-production.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(config, /ignoreHTTPSErrors: true|NODE_TLS_REJECT_UNAUTHORIZED/);
  assert.match(config, /NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /removeDisposableSystemCa\(\)/);
  assert.match(read("playwright.yml"), /CSP_TRUST_DISPOSABLE_CA: \$\{\{ matrix\.config == 'csp-production'/);
});

test("workspace lanes keep the lockfile-keyed pnpm cache fallback", () => {
  const source = read("ci.yml");
  for (const lane of [
    source.slice(source.indexOf("  linux:"), source.indexOf("  windows:")),
    source.slice(source.indexOf("  windows:")),
  ]) {
    assert.match(lane, /cache: pnpm/);
    assert.match(lane, /cache-dependency-path: pnpm-lock\.yaml/);
  }
});

test("CI auth fixtures have a synthetic signing key in both workspace lanes", () => {
  const source = read("ci.yml");
  for (const lane of [source.slice(source.indexOf("  linux:"), source.indexOf("  windows:")),
    source.slice(source.indexOf("  windows:"))]) {
    assert.match(lane, /SESSION_SECRET: ci-only-disposable-session-key-not-for-production/);
    assert.match(lane, /DATABASE_URL: postgresql:\/\/postgres:postgres@127\.0\.0\.1:5432\/run_calc_/);
  }
});

test("Windows build dependencies are not excluded from the lock graph", () => {
  const source = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(source, /"(?:lightningcss>lightningcss|@tailwindcss\/oxide>@tailwindcss\/oxide)-win32-x64-msvc":\s*["']-["']/);
});

test("the release Home-opening lane runs the guarded matrix-selected measurement", () => {
  const workflow = read("playwright.yml");
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.home-opening-measurement.config.ts",
    import.meta.url,
  ), "utf8");
  const command = packageJson.scripts["test:e2e:home-opening-measurement"];

  assert.equal(BROWSER_CI_LANES.find((lane) => lane.lane === "home-opening")?.config, "home-opening-measurement");
  assert.match(workflow, /POSTGRES_DB: run_calc_e2e/);
  assert.match(workflow, /playwright\.home-opening-measurement\.config\.ts/);
  assert.match(workflow, /IFS=',' read -r -a selected_projects <<< "\$LANE_TEST_PROJECTS"/);
  assert.match(workflow, /project_args\+=\(--project="\$project"\)/);
  assert.match(workflow, /--trace=off/);
  assert.match(command, /--project=phone-chromium/);
  assert.match(command, /measures five cold authenticated Home openings and deferred-panel first use/);
  assert.match(command, /--reporter=list,html --trace=retain-on-failure/);
  assert.match(config, /Home opening measurement requires the isolated runner's disposable local database/);
  assert.match(config, /testMatch: \["home-opening-measurement\.spec\.ts", "home-deferred-panels\.spec\.ts"\]/);
});

test("multi-device browsers and API helpers share their configured local ports", () => {
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.multi-device.config.ts", import.meta.url,
  ), "utf8");
  const harness = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/multi-device-harness.ts", import.meta.url,
  ), "utf8");

  assert.match(harness, /return releaseBrowserBaseUrl\(fallback\)/);
  assert.match(config, /localServers \? localApiPort : process\.env\.RELEASE_BROWSER_API_PORT \?\? "8080"/);
  assert.match(config, /requires PLAYWRIGHT_API_BASE_URL to use local API port/);
  assert.doesNotMatch(packageJson.scripts["test:e2e:multi-device"], /PLAYWRIGHT_API_BASE_URL=.*8080/);
});

test("mobile coverage uses browser emulation and native Safari without device endpoints", () => {
  assert.ok(readdirSync(workflowDirectory).includes("mobile-platforms.yml"));
  const readiness = read("readiness.yml");
  assert.match(readiness, /\bmobile:\s*\n\s+uses: \.\/\.github\/workflows\/mobile-platforms\.yml/);
  assert.ok(REQUIRED_GATES.includes("mobile"));
  for (const source of [
    readiness,
    read("playwright.yml"),
    read("mobile-platforms.yml"),
    readFileSync(new URL("../../artifacts/run-calculator/package.json", import.meta.url), "utf8"),
  ]) assert.doesNotMatch(source, /PLAYWRIGHT_REAL_(?:MOBILE|IOS_SAFARI)_WS_ENDPOINT/);
  const mobileWorkflow = read("mobile-platforms.yml");
  assert.match(mobileWorkflow, /^name: Native Safari validation$/m);
  assert.match(mobileWorkflow, /name: Native Safari on macOS/);
  const safariStart = mobileWorkflow.indexOf("  macos-native-safari:");
  assert.ok(safariStart >= 0, "the native Safari job is present");
  assert.doesNotMatch(
    mobileWorkflow,
    /macos-webkit-pwa|macOS Playwright WebKit PWA emulation/,
    "the mobile workflow must not duplicate the PWA workflow's WebKit coverage",
  );
  const safariJob = mobileWorkflow.slice(safariStart);
  assert.match(safariJob, /runs-on: macos-15-intel\s/);
  assert.match(safariJob, /NATIVE_SAFARI_RUNNER_IMAGE: macos-15-intel/);
  assert.match(mobileWorkflow, /safaridriver --enable/);
  assert.match(mobileWorkflow, /native-safari-smoke\.mjs/);
  assert.doesNotMatch(mobileWorkflow, /physical-devices|DEVICE_WS_ENDPOINT/);
  const safariScript = readFileSync(new URL("./native-safari-smoke.mjs", import.meta.url), "utf8");
  assert.match(safariScript, /const operatingSystem =\s*process\.env\.RUNNER_OS/);
  assert.match(safariScript, /const runnerImage = process\.env\.NATIVE_SAFARI_RUNNER_IMAGE \?\? "unknown"/);
  assert.match(safariScript, /browserName: "safari"/);
  assert.match(safariScript, /browserVersion/);
  assert.match(safariScript, /async function waitForApplicationPage\(sessionId, timeoutMs = 15_000\)/);
  assert.match(safariScript, /pageEvidence\.appRootRendered &&/);
  assert.match(safariScript, /versionParts\.some\(\(part\) => !\/\^\\d\{1,3\}\$\/\.test\(part\)\)/);
  const safariEvidence = /evidence = \{([\s\S]*?)\n    \};/u.exec(safariScript)?.[1] ?? "";
  assert.ok(safariEvidence, "Safari artifact evidence has an explicit allow-listed shape");
  assert.match(safariEvidence, /browserVersion,\s*$/m);
  assert.match(safariScript, /const browserVersion = versionParts\.map\(\(part\) => String\(Number\(part\)\)\)\.join\("\."\)/);
  assert.match(safariScript, /- Browser: Safari \$\{evidence\.browserVersion\} \(native WebDriver\)/);
  assert.doesNotMatch(
    safariEvidence,
    /pageEvidence|versionParts|capabilities|userAgent|vendor|platform|title|bodyText/u,
  );
  assert.doesNotMatch(safariScript, /(?:title|userAgent|vendor|platform): pageEvidence/);
  assert.doesNotMatch(safariScript, /Diagnostic: \$\{message\}/);
  assert.match(safariScript, /Diagnostic: See the step log for the specific failure/);
  assert.match(safariScript, /\["run", "serve", "--port", "4180", "--strictPort"\]/u);
  assert.doesNotMatch(safariScript, /\["run", "serve", "--", "--port"/u);
  const pwaConfig = readFileSync(
    new URL("../../artifacts/run-calculator/playwright.pwa.config.ts", import.meta.url),
    "utf8",
  );
  assert.match(pwaConfig, /outputFile: "playwright-report\/pwa-results\.json"/);
  for (const [project, device] of [
    ["phone-landscape-chromium", "Pixel 7"],
    ["phone-chromium", "Pixel 7"],
    ["phone-landscape-webkit", "iPhone 13"],
    ["phone-webkit", "iPhone 13"],
  ]) {
    assert.match(
      pwaConfig,
      new RegExp(`name: "${project}"[\\s\\S]{0,350}devices\\["${device}"\\]`),
      `${project} must use the matching simulated device profile`,
    );
  }
});

test("readiness runs the WebKit offline handoff on macOS without a manual start", () => {
  assert.match(read("readiness.yml"), /^  pwa:\n    uses: \.\/\.github\/workflows\/pwa-checks\.yml$/m);
  const source = read("pwa-checks.yml");
  const start = source.indexOf("  macos-webkit-offline:");
  assert.notEqual(start, -1, "the macOS offline job is missing");
  const job = source.slice(start);
  assert.match(job, /runs-on: macos-\d+-intel/);
  assert.doesNotMatch(job, /^    (?:if|needs):/m, "the job must not be gated behind a manual or optional condition");
  assert.match(job, /playwright install webkit/);
  assert.match(job, /legacy-ci-guards\.mjs -- pnpm exec playwright test --config playwright\.pwa\.config\.ts/);
  for (const project of ["webkit", "phone-landscape-webkit", "phone-webkit"]) {
    assert.ok(job.includes(`--project=${project} `), `missing ${project}`);
  }
  assert.match(job, /--trace=off/);
  assert.match(job, /Report macOS WebKit PWA evidence/);
  assert.match(job, /report-playwright-mobile\.mjs playwright-report\/pwa-results\.json/);
  assert.doesNotMatch(job, /--reporter/, "a CLI reporter would drop the JSON report");
});

test("fresh installer pins the bootstrap and app archive to one revision", () => {
  const launcher = readFileSync(new URL("../../Get-Legacy.cmd", import.meta.url), "utf8");
  const bootstrap = readFileSync(
    new URL("../../scripts/legacy/bootstrap-source.ps1", import.meta.url),
    "utf8",
  );

  assert.match(
    launcher,
    /if \(\$env:CI -eq '1' -and \$env:LEGACY_INSTALLER_REF\)[\s\S]*?\$commit=\$env:LEGACY_INSTALLER_REF\.ToLowerInvariant\(\)/,
  );
  assert.match(
    launcher,
    /raw\.githubusercontent\.com\/'\+\$repo\+'\/'\+\$commit\+'\/scripts\/legacy\/bootstrap-source\.ps1/,
  );
  assert.match(launcher, /& \$env:BOOTSTRAP .* -Repository \$repo -Revision \$commit/);
  assert.match(launcher, /function DownloadBootstrap[\s\S]*?\$attempt -le 5[\s\S]*?TimeoutSec 30/);
  assert.match(bootstrap, /\[string\]\$Repository = "ravenslight2010\/lucias-legacy-app"/);
  assert.match(bootstrap, /\[string\]\$Revision/);
  assert.match(bootstrap, /\$CommitSha = \$Revision/);
  assert.match(bootstrap, /codeload\.github\.com\/\$repo\/zip\/\$CommitSha/);
  assert.match(bootstrap, /LUCIA_LEGACY_ACCEPTANCE_SHA[\s\S]*?GITHUB_ACTIONS[\s\S]*?RUNNER_OS/);
});

test("browser syntax validation launches the TypeScript runner cross-platform", () => {
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  assert.equal(
    packageJson.scripts["check:e2e:syntax"],
    "node ../../scripts/node_modules/tsx/dist/cli.mjs e2e/validate-browser-spec-syntax.ts",
  );
});

test("Windows browser lanes launch Playwright through Node without command shims", () => {
  const workflow = read("playwright.yml");
  const windows = workflow.slice(workflow.indexOf("  windows-browser-regressions:"));
  const lane = windows.slice(
    windows.indexOf("      - name: Run isolated Windows browser lane"),
    windows.indexOf("      - name: Summarize Windows full-browser coverage"),
  );
  assert.match(
    lane,
    /legacy-ci-guards\.mjs -- node node_modules\/@playwright\/test\/cli\.js test/u,
  );
  assert.doesNotMatch(lane, /pnpm exec playwright/u);
  assert.match(lane, /if \[\[ -n "\$LANE_TEST_PROJECTS" \]\]; then/);
  assert.match(lane, /IFS=',' read -r -a selected_projects <<< "\$LANE_TEST_PROJECTS"/);
  assert.match(lane, /project_args\+=\(--project="\$project"\)/);
  assert.match(lane, /"\$\{project_args\[@\]\}"/);
});

test("phone-touch emulation selects layout coverage without changing full-suite identities", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.phone.config.ts", import.meta.url,
  ), "utf8");
  const spec = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/phone-layout.spec.ts", import.meta.url,
  ), "utf8");
  const chromiumProject = config.slice(
    config.indexOf('name: "chromium"'),
    config.indexOf('name: "phone-touch-emulation"'),
  );
  const phoneProject = config.slice(
    config.indexOf('name: "phone-touch-emulation"'),
    config.indexOf('name: "webkit-update-layout"'),
  );
  assert.match(chromiumProject, /testMatch: "live-sauce-dough-phone\.spec\.ts"/);
  assert.match(phoneProject, /testMatch: "phone-layout\.spec\.ts"/);
  assert.doesNotMatch(phoneProject, /grep:/);
  assert.doesNotMatch(spec, /@mobile-emulation/);
});

test("Windows PostgreSQL startup registers cleanup and removes a server after createdb fails", () => {
  const temp = mkdtempSync(join(tmpdir(), "windows-browser-postgres-"));
  const root = join(temp, "cluster");
  const environmentFile = join(temp, "github-env");
  const calls = [];
  const tools = { initdb: "initdb", pg_ctl: "pg_ctl", createdb: "createdb" };
  const runCommand = (file, args) => {
    calls.push({ file, args });
    if (calls.length === 1) {
      assert.match(readFileSync(environmentFile, "utf8"), /PGDATA=.*cluster[\\/]data/);
      assert.match(readFileSync(environmentFile, "utf8"), /DATABASE_URL=postgresql:\/\/postgres@127\.0\.0\.1:5432\/run_calc_e2e/);
    }
    const data = args.includes("-D") ? args[args.indexOf("-D") + 1] : null;
    if (file === "initdb") mkdirSync(data, { recursive: true });
    if (file === "pg_ctl" && args.at(-1) === "start") {
      writeFileSync(join(data, "postmaster.pid"), "123\n");
    } else if (file === "createdb") {
      throw new Error("synthetic createdb failure");
    } else if (file === "pg_ctl" && args.at(-1) === "stop") {
      rmSync(join(data, "postmaster.pid"), { force: true });
    }
  };

  try {
    assert.throws(() => startWindowsBrowserPostgresCluster({
      tools,
      root,
      port: 5432,
      environmentFile,
      runCommand,
    }), /synthetic createdb failure/);
    assert.deepEqual(calls.map(({ file, args }) =>
      file === "pg_ctl" ? `${file}:${args.at(-1)}` : file,
    ), ["initdb", "pg_ctl:start", "createdb", "pg_ctl:stop"]);
    assert.equal(existsSync(root), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("mobile browser summaries separate pass, failure, skips, and unavailable evidence", () => {
  const runner = { RUNNER_OS: "macOS", ImageOS: "macos15" };
  const passed = renderPlaywrightMobileSummary({
    stats: { expected: 8, unexpected: 0, skipped: 0, flaky: 0 },
    errors: [],
    suites: [],
  }, runner);
  assert.equal(passed.complete, true);
  assert.match(passed.markdown, /Result: \*\*PASS\*\*/);
  assert.match(passed.markdown, /Coverage: 8 passed, 0 failed, 0 flaky, 0 skipped, 0 runner errors/);
  assert.match(passed.markdown, /Playwright WebKit with mobile viewport\/device emulation/);
  assert.match(passed.markdown, /not native Safari or iOS Safari/);

  const skipped = renderPlaywrightMobileSummary({
    stats: { expected: 8, unexpected: 0, skipped: 1, flaky: 0 },
    errors: [],
    suites: [{
      title: "PWA",
      specs: [{
        title: "handoff",
        tests: [{
          title: "retains install prompt",
          annotations: [{ type: "skip", description: "unsupported browser state" }],
          results: [{ status: "skipped" }],
        }],
      }],
    }],
  }, runner);
  assert.equal(skipped.complete, false);
  assert.match(skipped.markdown, /Result: \*\*INCOMPLETE\*\*/);
  assert.match(skipped.markdown, /unsupported browser state/);

  const allSkipped = renderPlaywrightMobileSummary({
    stats: { expected: 0, unexpected: 0, skipped: 2, flaky: 0 },
    errors: [],
    suites: [],
  }, runner);
  assert.equal(allSkipped.complete, false);
  assert.match(allSkipped.markdown, /Result: \*\*INCOMPLETE\*\*/);

  const failed = renderPlaywrightMobileSummary({
    stats: { expected: 8, unexpected: 1, skipped: 0, flaky: 0 },
    errors: [],
    suites: [],
  }, runner);
  assert.match(failed.markdown, /Result: \*\*FAIL\*\*/);

  const unavailable = renderPlaywrightMobileSummary(null, runner);
  assert.equal(unavailable.complete, false);
  assert.match(unavailable.markdown, /Result: \*\*UNAVAILABLE\*\*/);

  const flakyOnly = renderPlaywrightMobileSummary({
    stats: { expected: 0, unexpected: 0, skipped: 0, flaky: 1 },
    errors: [],
    suites: [],
  }, runner);
  assert.equal(flakyOnly.complete, false);
  assert.match(flakyOnly.markdown, /Result: \*\*INCOMPLETE\*\*/);

  const runnerError = renderPlaywrightMobileSummary({
    stats: { expected: 8, unexpected: 0, skipped: 0, flaky: 0 },
    errors: [{ message: "synthetic runner failure" }],
    suites: [],
  }, runner);
  assert.equal(runnerError.complete, false);
  assert.match(runnerError.markdown, /Result: \*\*FAIL\*\*/);
  assert.match(runnerError.markdown, /1 runner error\b/);

  const missingRunnerErrors = renderPlaywrightMobileSummary({
    stats: { expected: 8, unexpected: 0, skipped: 0, flaky: 0 },
    suites: [],
  }, runner);
  assert.equal(missingRunnerErrors.complete, false);
  assert.match(missingRunnerErrors.markdown, /Result: \*\*UNAVAILABLE\*\*/);
});

test("branded Chrome reporting fails unless results and browser identity are verified", () => {
  const directory = mkdtempSync(join(tmpdir(), "branded-chrome-report-"));
  const evidenceDirectory = join(directory, "evidence");
  const reportPath = join(directory, "results.json");
  try {
    mkdirSync(evidenceDirectory);
    writeFileSync(reportPath, JSON.stringify({
      stats: { expected: 2, unexpected: 0, skipped: 0, flaky: 0 },
      errors: [],
    }));
    const runtimePath = join(evidenceDirectory, "runtime.json");
    const runtime = {
      browser: "Google Chrome",
      channel: "chrome",
      version: "145.0.0.0",
      userAgent: "Mozilla/5.0 Chrome/145.0.0.0",
      vendor: "Google Inc.",
      appRootRendered: true,
    };
    writeFileSync(runtimePath, JSON.stringify(runtime));
    const good = renderBrandedChromeSummary(reportPath, evidenceDirectory, {
      RUNNER_OS: "Linux",
      ImageOS: "ubuntu24",
    });
    assert.equal(good.complete, true);
    assert.match(good.markdown, /Google Chrome on Linux \(ubuntu24\)/);
    assert.match(good.markdown, /145\.0\.0\.0/);
    assert.match(good.markdown, /2 passed, 0 failed/);

    writeFileSync(runtimePath, JSON.stringify({ ...runtime, browser: "Chromium" }));
    const wrongBrowser = renderBrandedChromeSummary(reportPath, evidenceDirectory, {
      RUNNER_OS: "Linux",
      ImageOS: "ubuntu24",
    });
    assert.equal(wrongBrowser.complete, false);
    assert.match(wrongBrowser.markdown, /FAIL/);

    writeFileSync(runtimePath, JSON.stringify(runtime));
    writeFileSync(reportPath, JSON.stringify({
      stats: { expected: 2, unexpected: 0, skipped: 0, flaky: 0 },
      errors: [{ message: "synthetic runner failure" }],
    }));
    const runnerError = renderBrandedChromeSummary(reportPath, evidenceDirectory, {
      RUNNER_OS: "Linux",
      ImageOS: "ubuntu24",
    });
    assert.equal(runnerError.complete, false);
    assert.match(runnerError.markdown, /Result: \*\*FAIL\*\*/);
    assert.match(runnerError.markdown, /1 runner error\b/);

    writeFileSync(reportPath, JSON.stringify({
      stats: { expected: 2, unexpected: 0, skipped: 0, flaky: 0 },
      errors: [],
    }));
    rmSync(runtimePath);
    const unavailable = renderBrandedChromeSummary(reportPath, evidenceDirectory, {
      RUNNER_OS: "Linux",
      ImageOS: "ubuntu24",
    });
    assert.equal(unavailable.complete, false);
    assert.match(unavailable.markdown, /Result: \*\*UNAVAILABLE\*\*/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("CI reporting does not invoke the incomplete legacy evidence infrastructure", () => {
  const source = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.doesNotMatch(source, /release-duration-reporter/);
  assert.match(source, /reporter:/);
  assert.match(read("security.yml"), /check-tracked-secrets\.mjs/);
});

test("the archive reduced-motion lane keeps calculator coverage without optional preview dependencies", () => {
  const harness = reducedMotionHarness({ exists: () => false });
  assert.equal(harness.hasSandbox, false);
  assert.equal(harness.webServer.length, 1);
  assert.deepEqual(harness.surfaces.map((surface) => surface.name), ["calculator"]);
  assert.ok(harness.webServer[0].cwd.endsWith("run-calculator"));
  assert.equal(harness.surfaces[0].url, harness.webServer[0].url);
});

test("a restored preview artifact enables both its server and its test surfaces", () => {
  const harness = reducedMotionHarness({ exists: () => true, serveBuiltOutput: true });
  assert.equal(harness.webServer.length, 2);
  assert.equal(harness.surfaces.length, 3);
  const previewServer = harness.webServer.find((server) => server.cwd.endsWith("mockup-sandbox"));
  assert.ok(previewServer);
  assert.match(previewServer.command, /vite preview/);
  for (const surface of harness.surfaces.filter((surface) => surface.preview)) {
    assert.ok(surface.url.startsWith(`${previewServer.url}/preview/`));
  }
});

test("scheduled production backup workflow is opt-in gated, non-cancelling, and never uploads backup artifacts", () => {
  const source = read("production-backup.yml");
  assert.match(source, /vars\.PRODUCTION_BACKUP_ENABLED == 'true'/);
  assert.match(source, /cancel-in-progress: false/);
  assert.match(source, /cron: "0 3 \* \* \*"/);
  assert.match(source, /cron: "0 5 \* \* \*"/);
  assert.match(source, /node scripts\/src\/postgres-backup-offsite\.mjs run/);
  assert.match(source, /node scripts\/src\/postgres-backup-offsite\.mjs check-health/);
  assert.doesNotMatch(source, /upload-artifact/);
  assert.doesNotMatch(source, /--passphrase/);
});

test("new CI gates use the built PWA paths and an isolated API coverage database", () => {
  const pwa = read("pwa-checks.yml");
  const coverage = read("api-coverage.yml");
  assert.match(pwa, /test -f dist\/public\/manifest\.webmanifest/);
  assert.match(pwa, /test -f dist\/public\/service-worker\.js/);
  assert.match(coverage, /image: docker\.io\/library\/postgres:16/);
  assert.match(coverage, /POSTGRES_DB: run_calc_e2e/);
  assert.match(coverage, /DATABASE_URL: postgresql:\/\/postgres:postgres@127\.0\.0\.1:5432\/run_calc_e2e/);
  assert.match(coverage, /pnpm --filter @workspace\/db run push/);
  assert.match(coverage, /pnpm exec vitest run src\/lib/);
  assert.match(coverage, /--coverage\.include="src\/lib\/\*\*\/\*\.ts"/);
  assert.match(coverage, /src\/routes\/roles\.integration\.test\.ts/);
  assert.match(coverage, /src\/routes\/passwordReset\.integration\.test\.ts/);
  assert.match(coverage, /src\/routes\/incidents\.integration\.test\.ts/);
  assert.match(coverage, /src\/routes\/cacheControl\.integration\.test\.ts/);
  assert.match(coverage, /src\/routes\/inventoryLogic\.test\.ts/);
  assert.match(coverage, /src\/routes\/inventoryPhotoRetry\.route\.test\.ts/);
});
