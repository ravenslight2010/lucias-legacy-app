import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  auditDefaultBranchCodeqlCategories,
  compareCodeqlCategories,
  extractCodeqlCategories,
  fetchStoredCodeqlCategories,
} from "./check-codeql-categories.mjs";

test("the category guard does not issue analysis deletion requests", () => {
  const source = readFileSync(new URL("./check-codeql-categories.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bDELETE\b|\.delete\(/i);
});

test("extracts literal categories from CodeQL analysis and SARIF upload steps", () => {
  const categories = extractCodeqlCategories([
    {
      path: ".github/workflows/scan.yml",
      source: [
        "jobs:",
        "  scan:",
        "    steps:",
        "      - uses: github/codeql-action/analyze@v4",
        "        with:",
        '          category: ".github/workflows/scan.yml:scan"',
        "      - uses: github/codeql-action/upload-sarif@v4",
        "        with:",
        "          sarif_file: results.sarif",
        "          category: custom/security",
        "      - run: echo done",
      ].join("\n"),
    },
  ]);

  assert.deepEqual([...categories.keys()], [
    ".github/workflows/scan.yml:scan",
    "custom/security",
  ]);
});

test("requires an explicit literal category for each CodeQL upload action", () => {
  assert.throws(
    () => extractCodeqlCategories([{
      path: ".github/workflows/scan.yml",
      source: [
        "jobs:",
        "  scan:",
        "    steps:",
        "      - uses: github/codeql-action/analyze@v4",
        "        with:",
        "          languages: javascript",
      ].join("\n"),
    }]),
    /must define exactly one literal category/,
  );

  assert.throws(
    () => extractCodeqlCategories([{
      path: ".github/workflows/scan.yml",
      source: [
        "jobs:",
        "  scan:",
        "    steps:",
        "      - uses: github/codeql-action/upload-sarif@v4",
        "        with:",
        "          category: ${{ inputs.category }}",
      ].join("\n"),
    }]),
    /must be a non-empty literal value/,
  );
});

test("compares pull request additions, removals, and stored category drift", () => {
  const diff = compareCodeqlCategories({
    baseCategories: new Map([["keep", []], ["retired", []]]),
    currentCategories: new Map([["keep", []], ["new", []]]),
    storedCategories: ["keep", "retired"],
  });

  assert.deepEqual(diff, {
    addedInPullRequest: ["new"],
    removedInPullRequest: ["retired"],
    storedButNotConfigured: ["retired"],
    configuredButNotStored: ["new"],
  });
});

test("loads paginated stored CodeQL categories for the default branch only", async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url: String(url), options });
    if (String(url) === "https://api.example.test/repos/acme/project") {
      return {
        ok: true,
        json: async () => ({ default_branch: "main" }),
      };
    }
    if (String(url).includes("/code-scanning/analyses?")) {
      assert.match(String(url), /ref=refs%2Fheads%2Fmain/);
      assert.match(String(url), /tool_name=CodeQL/);
      return {
        ok: true,
        headers: {
          get: () => '<https://api.example.test/page/2>; rel="next"',
        },
        json: async () => [
          {
            id: 41,
            ref: "refs/heads/main",
            category: "current",
            commit_sha: "a".repeat(40),
            created_at: "2027-01-01T12:00:00Z",
          },
          { ref: "refs/heads/feature", category: "feature-only" },
        ],
      };
    }
    return {
      ok: true,
      headers: { get: () => null },
      json: async () => [
        {
          id: 42,
          ref: "refs/heads/main",
          category: "historical",
          commit_sha: "b".repeat(40),
          created_at: "2027-01-02T12:00:00Z",
        },
      ],
    };
  };

  const result = await fetchStoredCodeqlCategories({
    apiBaseUrl: "https://api.example.test",
    repository: "acme/project",
    token: "test-token",
    fetchImpl,
  });

  assert.equal(result.defaultBranch, "main");
  assert.deepEqual([...result.categories].sort(), ["current", "historical"]);
  assert.deepEqual(result.analyses, [
    {
      id: "41",
      category: "current",
      commitSha: "a".repeat(40),
      createdAt: "2027-01-01T12:00:00Z",
    },
    {
      id: "42",
      category: "historical",
      commitSha: "b".repeat(40),
      createdAt: "2027-01-02T12:00:00Z",
    },
  ]);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-token");
});

test("audits the configured categories from GitHub's default branch without writes", async () => {
  const refs = [];
  const logs = [];
  const errors = [];
  const originalLog = console.log;
  const originalError = console.error;
  console.log = (message) => logs.push(String(message));
  console.error = (message) => errors.push(String(message));

  try {
    const passed = await auditDefaultBranchCodeqlCategories({
      apiBaseUrl: "https://api.example.test",
      repository: "acme/project",
      token: "test-token",
      workflowFilesAtRef: (ref) => {
        refs.push(ref);
        return [{
          path: ".github/workflows/codeql.yml",
          source: [
            "jobs:",
            "  scan:",
            "    steps:",
            "      - uses: github/codeql-action/analyze@v4",
            "        with:",
            "          category: current",
          ].join("\n"),
        }];
      },
      fetchImpl: async (url) => {
        if (String(url) === "https://api.example.test/repos/acme/project") {
          return {
            ok: true,
            json: async () => ({ default_branch: "main" }),
          };
        }
        return {
          ok: true,
          headers: { get: () => null },
          json: async () => [
            {
              id: 2527150497,
              ref: "refs/heads/main",
              category: "retired",
              commit_sha: "c".repeat(40),
              created_at: "2026-12-20T09:30:00Z",
            },
            {
              id: 2523861340,
              ref: "refs/heads/main",
              category: "retired",
              commit_sha: "d".repeat(40),
              created_at: "2026-12-19T09:30:00Z",
            },
          ],
        };
      },
    });

    assert.equal(passed, false);
    assert.deepEqual(refs, ["refs/remotes/origin/main"]);
    assert.match(logs.join("\n"), /Stored categories no longer configured:[\s\S]*`retired`/);
    assert.match(
      logs.join("\n"),
      /Stored analyses in stale categories[\s\S]*Analysis ID: `2523861340`; commit: `d{40}`; created: `2026-12-19T09:30:00Z`[\s\S]*Analysis ID: `2527150497`; commit: `c{40}`; created: `2026-12-20T09:30:00Z`/,
    );
    assert.match(errors.join("\n"), /This check never deletes analyses/);
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
});

test("fails instead of guessing when GitHub omits an analysis category", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("/repos/acme/project")) {
      return { ok: true, json: async () => ({ default_branch: "main" }) };
    }
    return {
      ok: true,
      headers: { get: () => null },
      json: async () => [{ ref: "refs/heads/main" }],
    };
  };

  await assert.rejects(
    fetchStoredCodeqlCategories({
      apiBaseUrl: "https://api.example.test",
      repository: "acme/project",
      token: "test-token",
      fetchImpl,
    }),
    /without a category; refusing to guess/,
  );
});

test("fails instead of reporting incomplete stored analysis details", async () => {
  const fetchImpl = async (url) => {
    if (String(url).endsWith("/repos/acme/project")) {
      return { ok: true, json: async () => ({ default_branch: "main" }) };
    }
    return {
      ok: true,
      headers: { get: () => null },
      json: async () => [
        {
          id: 51,
          ref: "refs/heads/main",
          category: "retired",
          commit_sha: "a".repeat(40),
        },
      ],
    };
  };

  await assert.rejects(
    fetchStoredCodeqlCategories({
      apiBaseUrl: "https://api.example.test",
      repository: "acme/project",
      token: "test-token",
      fetchImpl,
    }),
    /without a valid ID, commit SHA, or creation date/,
  );
});
