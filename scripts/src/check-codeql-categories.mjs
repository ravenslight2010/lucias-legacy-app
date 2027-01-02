import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const WORKFLOW_DIRECTORY = ".github/workflows";
const WORKFLOW_PATH_PATTERN = /^\.github\/workflows\/[^/]+\.(?:yml|yaml)$/;
const CODEQL_UPLOAD_ACTION_PATTERN =
  /^(\s*)-\s*uses:\s*github\/codeql-action\/(analyze|upload-sarif)@/i;

function workflowFilesAt(ref) {
  const paths = execFileSync(
    "git",
    ["ls-tree", "-r", "--name-only", ref, "--", WORKFLOW_DIRECTORY],
    { encoding: "utf8" },
  )
    .split(/\r?\n/)
    .filter((path) => WORKFLOW_PATH_PATTERN.test(path));

  return paths.map((path) => ({
    path,
    source: execFileSync("git", ["show", `${ref}:${path}`], {
      encoding: "utf8",
    }),
  }));
}

function parseCategoryScalar(value, location) {
  const scalar = value.trim().replace(/\s+#.*$/, "").trim();
  if (!scalar || scalar.startsWith("${{")) {
    throw new Error(
      `${location}: CodeQL upload category must be a non-empty literal value.`,
    );
  }

  if (scalar.startsWith('"')) {
    try {
      const parsed = JSON.parse(scalar);
      if (typeof parsed === "string" && parsed.length > 0) return parsed;
    } catch {
      // Report invalid quoted values with the same clear configuration error below.
    }
  } else if (scalar.startsWith("'") && scalar.endsWith("'")) {
    const parsed = scalar.slice(1, -1).replaceAll("''", "'");
    if (parsed.length > 0) return parsed;
  } else if (!/[\s"'`]/.test(scalar)) {
    return scalar;
  }

  throw new Error(
    `${location}: CodeQL upload category must be a non-empty literal value.`,
  );
}

export function extractCodeqlCategories(workflows) {
  const categories = new Map();

  for (const { path, source } of workflows) {
    const lines = source.split(/\r?\n/);

    for (let index = 0; index < lines.length; index += 1) {
      const action = lines[index].match(CODEQL_UPLOAD_ACTION_PATTERN);
      if (!action) continue;

      const stepIndent = action[1];
      const stepLines = [];
      for (
        let next = index + 1;
        next < lines.length;
        next += 1
      ) {
        const nextStep = lines[next].match(/^(\s*)-\s+/);
        if (nextStep?.[1] === stepIndent) break;
        stepLines.push(lines[next]);
      }

      const withBlock = stepLines.findIndex((line) =>
        /^\s+with:\s*(?:#.*)?$/.test(line),
      );
      const categoryLines = withBlock < 0
        ? []
        : stepLines.slice(withBlock + 1).filter((line) =>
          /^\s+category:\s*/.test(line),
        );

      if (categoryLines.length !== 1) {
        throw new Error(
          `${path}: each CodeQL analyze/upload-sarif step must define exactly one literal category under with:.`,
        );
      }

      const categoryValue = categoryLines[0].match(/^\s+category:\s*(.*?)\s*$/)?.[1] ?? "";
      const category = parseCategoryScalar(
        categoryValue,
        `${path} (CodeQL ${action[2]})`,
      );
      const origins = categories.get(category) ?? [];
      origins.push(`${path} (${action[2]})`);
      categories.set(category, origins);
    }
  }

  return categories;
}

export function compareCodeqlCategories({
  baseCategories,
  currentCategories,
  storedCategories,
}) {
  const base = new Set(baseCategories.keys());
  const current = new Set(currentCategories.keys());
  const stored = new Set(storedCategories);

  return {
    addedInPullRequest: [...current].filter((category) => !base.has(category)).sort(),
    removedInPullRequest: [...base].filter((category) => !current.has(category)).sort(),
    storedButNotConfigured: [...stored].filter((category) => !current.has(category)).sort(),
    configuredButNotStored: [...current].filter((category) => !stored.has(category)).sort(),
  };
}

async function githubJson(url, token, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `GitHub API request failed (${response.status}): ${body.slice(0, 500)}`,
    );
  }
  return response.json();
}

function nextPageFromLink(linkHeader) {
  if (!linkHeader) return null;
  const nextLink = linkHeader
    .split(",")
    .map((part) => part.trim())
    .find((part) => /;\s*rel="next"/.test(part));
  return nextLink?.match(/^<([^>]+)>/)?.[1] ?? null;
}

export async function fetchStoredCodeqlCategories({
  apiBaseUrl,
  repository,
  token,
  fetchImpl = fetch,
}) {
  if (!apiBaseUrl || !repository || !token) {
    throw new Error(
      "GITHUB_API_URL, GITHUB_REPOSITORY, and GITHUB_TOKEN are required.",
    );
  }

  const repositoryUrl = `${apiBaseUrl.replace(/\/$/, "")}/repos/${repository}`;
  const repo = await githubJson(repositoryUrl, token, fetchImpl);
  if (typeof repo.default_branch !== "string" || !repo.default_branch) {
    throw new Error("GitHub did not return the repository default branch.");
  }

  const ref = `refs/heads/${repo.default_branch}`;
  const analysesUrl = new URL(
    `${apiBaseUrl.replace(/\/$/, "")}/repos/${repository}/code-scanning/analyses`,
  );
  analysesUrl.searchParams.set("ref", ref);
  analysesUrl.searchParams.set("tool_name", "CodeQL");
  analysesUrl.searchParams.set("per_page", "100");

  const categories = new Set();
  const visitedPages = new Set();
  let pageUrl = analysesUrl.toString();

  while (pageUrl) {
    if (visitedPages.has(pageUrl)) {
      throw new Error("GitHub returned a repeated CodeQL analyses page.");
    }
    visitedPages.add(pageUrl);

    const response = await fetchImpl(pageUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(
        `GitHub CodeQL analyses request failed (${response.status}): ${body.slice(0, 500)}`,
      );
    }

    const analyses = await response.json();
    if (!Array.isArray(analyses)) {
      throw new Error("GitHub returned an invalid CodeQL analyses response.");
    }

    for (const analysis of analyses) {
      if (
        analysis.ref &&
        analysis.ref !== ref
      ) continue;
      if (typeof analysis.category !== "string" || !analysis.category) {
        throw new Error(
          "GitHub returned a CodeQL analysis without a category; refusing to guess.",
        );
      }
      categories.add(analysis.category);
    }

    pageUrl = nextPageFromLink(response.headers.get("Link"));
  }

  return { defaultBranch: repo.default_branch, categories };
}

function list(categories) {
  return categories.length ? categories.map((category) => `- \`${category}\``).join("\n") : "- None";
}

function reportCategoryStatus({ baseCategories, currentCategories, storedCategories, diff, defaultBranch }) {
  const text = [
    "## CodeQL category comparison",
    "",
    `Default branch analyzed: \`refs/heads/${defaultBranch}\``,
    "",
    "Categories configured on the pull request base:",
    list([...baseCategories.keys()].sort()),
    "",
    "Categories configured in this pull request:",
    list([...currentCategories.keys()].sort()),
    "",
    "Categories found in stored default-branch CodeQL analyses:",
    list([...storedCategories].sort()),
    "",
    "Categories added by this pull request:",
    list(diff.addedInPullRequest),
    "",
    "Categories removed by this pull request:",
    list(diff.removedInPullRequest),
    "",
    "Stored categories no longer configured:",
    list(diff.storedButNotConfigured),
    "",
    "Configured categories not stored on the default branch yet:",
    list(diff.configuredButNotStored),
    "",
  ].join("\n");

  console.log(text);
  if (diff.storedButNotConfigured.length) {
    console.error(
      "::error title=Stale CodeQL analysis categories::Stored categories are no longer configured. Review and clean up obsolete analyses manually, then rerun this check. This check never deletes analyses.",
    );
    return false;
  }

  if (diff.configuredButNotStored.length) {
    console.log(
      "::warning title=Verify new CodeQL categories after merge::Run the CodeQL workflow on the default branch after merge and confirm these categories appear in stored analyses.",
    );
  }
  return true;
}

export async function checkCodeqlCategories({
  baseSha,
  headSha,
  apiBaseUrl,
  repository,
  token,
  fetchImpl = fetch,
}) {
  if (!baseSha || !headSha) {
    throw new Error("GITHUB_BASE_SHA and GITHUB_HEAD_SHA are required.");
  }

  const baseCategories = extractCodeqlCategories(workflowFilesAt(baseSha));
  const currentCategories = extractCodeqlCategories(workflowFilesAt(headSha));
  const { defaultBranch, categories: storedCategories } =
    await fetchStoredCodeqlCategories({
      apiBaseUrl,
      repository,
      token,
      fetchImpl,
    });
  const diff = compareCodeqlCategories({
    baseCategories,
    currentCategories,
    storedCategories,
  });

  return reportCategoryStatus({
    baseCategories,
    currentCategories,
    storedCategories,
    diff,
    defaultBranch,
  });
}

function reportDefaultBranchCategoryStatus({
  configuredCategories,
  storedCategories,
  diff,
  defaultBranch,
}) {
  const text = [
    "## CodeQL default-branch category audit",
    "",
    `Default branch audited: \`refs/heads/${defaultBranch}\``,
    "",
    "Categories configured on the default branch:",
    list([...configuredCategories.keys()].sort()),
    "",
    "Categories found in stored default-branch CodeQL analyses:",
    list([...storedCategories].sort()),
    "",
    "Stored categories no longer configured:",
    list(diff.storedButNotConfigured),
    "",
    "Configured categories not stored on the default branch yet:",
    list(diff.configuredButNotStored),
    "",
  ].join("\n");

  console.log(text);
  if (diff.storedButNotConfigured.length) {
    console.error(
      "::error title=Stale CodeQL analysis categories::Stored categories are no longer configured. Review and clean up obsolete analyses manually, then rerun this check. This check never deletes analyses.",
    );
    return false;
  }

  if (diff.configuredButNotStored.length) {
    console.log(
      "::warning title=Verify new CodeQL categories after merge::Run the CodeQL workflow on the default branch and confirm these categories appear in stored analyses.",
    );
  }
  return true;
}

export async function auditDefaultBranchCodeqlCategories({
  apiBaseUrl,
  repository,
  token,
  fetchImpl = fetch,
  workflowFilesAtRef = workflowFilesAt,
}) {
  const { defaultBranch, categories: storedCategories } =
    await fetchStoredCodeqlCategories({
      apiBaseUrl,
      repository,
      token,
      fetchImpl,
    });
  const configuredCategories = extractCodeqlCategories(
    workflowFilesAtRef(`refs/remotes/origin/${defaultBranch}`),
  );
  const diff = compareCodeqlCategories({
    baseCategories: configuredCategories,
    currentCategories: configuredCategories,
    storedCategories,
  });

  return reportDefaultBranchCategoryStatus({
    configuredCategories,
    storedCategories,
    diff,
    defaultBranch,
  });
}

async function main() {
  const mode = process.env.GITHUB_CODEQL_CATEGORY_MODE ?? "pull-request";
  const common = {
    apiBaseUrl: process.env.GITHUB_API_URL,
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GITHUB_TOKEN,
  };
  let passed;
  if (mode === "default-branch") {
    passed = await auditDefaultBranchCodeqlCategories(common);
  } else if (mode === "pull-request") {
    passed = await checkCodeqlCategories({
      ...common,
      baseSha: process.env.GITHUB_BASE_SHA,
      headSha: process.env.GITHUB_HEAD_SHA,
    });
  } else {
    throw new Error(`Unsupported CodeQL category check mode: ${mode}`);
  }
  if (!passed) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(`CodeQL category check could not complete: ${error.message}`);
    process.exitCode = 1;
  });
}
