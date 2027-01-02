import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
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
          { ref: "refs/heads/main", category: "current" },
          { ref: "refs/heads/feature", category: "feature-only" },
        ],
      };
    }
    return {
      ok: true,
      headers: { get: () => null },
      json: async () => [{ ref: "refs/heads/main", category: "historical" }],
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
  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers.Authorization, "Bearer test-token");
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
