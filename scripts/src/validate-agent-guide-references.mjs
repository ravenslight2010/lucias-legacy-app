import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageCommandPattern =
  /(?:^|[\s`])(?:bash\s+)?scripts\/src\/run-project-pnpm\.sh\s+(?:--filter\s+([^\s`"'\\]+)\s+)?(?:run\s+)?([A-Za-z0-9][A-Za-z0-9:_-]*)|(?:^|[\s`])(?:pnpm|npm|yarn)\s+(?:--filter\s+([^\s`"'\\]+)\s+)?(?:(run)\s+)?([A-Za-z0-9][A-Za-z0-9:_-]*)/g;
const packageManagerCommands = new Set([
  "add",
  "config",
  "deploy",
  "dlx",
  "env",
  "exec",
  "fetch",
  "help",
  "import",
  "init",
  "install",
  "list",
  "node",
  "patch",
  "prune",
  "publish",
  "remove",
  "root",
  "self-update",
  "store",
  "update",
  "version",
  "why",
]);

function markdownWithoutCode(markdown) {
  const lines = markdown.split(/\r?\n/);
  let fence = null;
  return lines
    .map((line) => {
      const fenceStart = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fence) {
        const fenceEnd = new RegExp(
          `^\\s{0,3}${fence.character}{${fence.length},}\\s*$`,
        );
        if (fenceEnd.test(line)) fence = null;
        return "";
      }
      if (fenceStart) {
        fence = { character: fenceStart[1][0], length: fenceStart[1].length };
        return "";
      }
      return line.replace(/(`+)(.*?)\1/g, "");
    })
    .join("\n");
}

function markdownLinkTargets(markdown) {
  const targets = [];
  const inlineLink = /!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+[^)]*)?\s*\)/g;
  const referenceDefinition = /^\s{0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)/gm;

  for (const pattern of [inlineLink, referenceDefinition]) {
    for (const match of markdown.matchAll(pattern)) {
      let target = match[1];
      if (target.startsWith("<") && target.endsWith(">"))
        target = target.slice(1, -1);
      targets.push({ target, offset: match.index });
    }
  }
  return targets;
}

function lineAt(markdown, offset) {
  return markdown.slice(0, offset).split("\n").length;
}

function packageIndex(rootDir, packageFiles) {
  const packages = new Map();
  let rootPackage = null;

  for (const packageFile of packageFiles) {
    const relativeFile = packageFile.split(path.sep).join("/");
    const manifestPath = path.resolve(rootDir, packageFile);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const record = {
      file: relativeFile,
      name: manifest.name ?? relativeFile,
      scripts: new Set(Object.keys(manifest.scripts ?? {})),
    };
    packages.set(record.name, record);
    if (relativeFile === "package.json") rootPackage = record;
  }

  return { packages, rootPackage };
}

function validateLinks(rootDir, guidePath, markdown, errors) {
  const linkText = markdownWithoutCode(markdown);
  const guideDirectory = path.posix.dirname(guidePath);

  for (const { target, offset } of markdownLinkTargets(linkText)) {
    if (
      !target ||
      target.startsWith("#") ||
      /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)
    )
      continue;

    const encodedPath = target.replaceAll("&amp;", "&").split(/[?#]/, 1)[0];
    let decodedTarget;
    try {
      decodedTarget = decodeURIComponent(encodedPath);
    } catch {
      errors.push({
        guidePath,
        message: `line ${lineAt(linkText, offset)} has an invalid URL-encoded Markdown link: ${target}`,
      });
      continue;
    }

    const localPath = decodedTarget;
    if (localPath.split(/[\\/]/).includes(".local")) {
      errors.push({
        guidePath,
        message: `line ${lineAt(linkText, offset)} links into unsupported .local/: ${target}`,
      });
      continue;
    }

    const rootRelativePath = localPath.startsWith("/")
      ? localPath.slice(1)
      : path.posix.normalize(path.posix.join(guideDirectory, localPath));
    const absolutePath = path.resolve(rootDir, rootRelativePath);
    const relativeToRoot = path.relative(rootDir, absolutePath);
    if (
      relativeToRoot === ".." ||
      relativeToRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToRoot)
    ) {
      errors.push({
        guidePath,
        message: `line ${lineAt(linkText, offset)} links outside the repository: ${target}`,
      });
    } else if (!fs.existsSync(absolutePath)) {
      errors.push({
        guidePath,
        message: `line ${lineAt(linkText, offset)} links to a missing path: ${target}`,
      });
    }
  }
}

function validatePackageScripts(guidePath, markdown, packages, errors) {
  const normalizedMarkdown = markdown.replace(/\\\r?\n/g, " ");
  for (const match of normalizedMarkdown.matchAll(packageCommandPattern)) {
    const wrapperCommand = match[2] !== undefined;
    const filter = wrapperCommand ? match[1] : match[3];
    const explicitRun = wrapperCommand ? false : match[4] === "run";
    const scriptName = wrapperCommand ? match[2] : match[5];
    const packageRecord = filter
      ? packages.packages.get(filter)
      : packages.rootPackage;

    if (filter && !packageRecord && !packageManagerCommands.has(scriptName)) {
      errors.push({
        guidePath,
        message: `references package script "${scriptName}" for unknown package "${filter}"`,
      });
      continue;
    }
    if (filter && !packageRecord) {
      errors.push({
        guidePath,
        message: `references unknown workspace package filter "${filter}"`,
      });
      continue;
    }
    if (!explicitRun && packageManagerCommands.has(scriptName)) continue;

    if (!packageRecord) {
      errors.push({
        guidePath,
        message: `references package script "${scriptName}" for unknown package`,
      });
    } else if (!packageRecord.scripts.has(scriptName)) {
      errors.push({
        guidePath,
        message: `references missing package script "${scriptName}" in ${packageRecord.file}`,
      });
    }
  }
}

export function validateGuideReferences({ rootDir, guidePaths, packageFiles }) {
  const errors = [];
  const packages = packageIndex(rootDir, packageFiles);

  for (const guidePath of guidePaths) {
    const absolutePath = path.resolve(rootDir, guidePath);
    if (!fs.existsSync(absolutePath)) {
      errors.push({ guidePath, message: "tracked guide file is missing" });
      continue;
    }

    const markdown = fs.readFileSync(absolutePath, "utf8");
    validateLinks(rootDir, guidePath, markdown, errors);
    validatePackageScripts(guidePath, markdown, packages, errors);
  }

  return errors;
}

function trackedFiles(rootDir, pathspec) {
  return execFileSync("git", ["ls-files", "-z", "--", pathspec], {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
    .split("\0")
    .filter(Boolean);
}

function run() {
  const rootDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const guidePaths = trackedFiles(rootDir, ".agents/skills").filter((file) =>
    /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(file),
  );
  const packageFiles = trackedFiles(rootDir, ":(glob)**/package.json");

  if (guidePaths.length === 0)
    throw new Error("No tracked .agents/skills/*/SKILL.md guides were found.");

  const errors = validateGuideReferences({ rootDir, guidePaths, packageFiles });
  if (errors.length > 0) {
    for (const error of errors)
      console.error(`${error.guidePath}: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `Validated local links and package scripts in ${guidePaths.length} tracked skill guides.`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    run();
  } catch (error) {
    console.error(`Agent guide reference check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
