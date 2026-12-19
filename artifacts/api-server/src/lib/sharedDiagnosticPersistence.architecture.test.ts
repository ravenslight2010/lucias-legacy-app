import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as ts from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseMocks = vi.hoisted(() => ({
  transaction: vi.fn(),
}));

vi.mock("@workspace/db", () => ({
  db: {
    transaction: databaseMocks.transaction,
  },
}));

vi.mock("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    strings: [...strings],
    values,
  }),
}));

import { createSharedDiagnosticPersistence } from "./sharedDiagnosticPersistence";

const sourceRoot = path.resolve(import.meta.dirname, "..");
const coordinatorPath = path.join(
  import.meta.dirname,
  "sharedDiagnosticPersistence.ts",
);
const temporaryRoot = realpathSync.native(tmpdir());
const analysisFilePrefix = path.join(
  temporaryRoot,
  "shared-diagnostic-persistence.architecture-check",
);
const analysisVirtualFiles = new Map<string, string>();
const analysisPathKey = (filePath: string) => {
  const absolutePath = path.resolve(filePath);
  return process.platform === "win32" ? absolutePath.toLowerCase() : absolutePath;
};
let analysisFileSequence = 0;
let previousAnalysisFilePath: string | undefined;
let analysisApi: API | undefined;

function withParsedSourceFile<T>(
  source: string,
  analyze: (sourceFile: ts.SourceFile) => T,
): T {
  const analysisFilePath = `${analysisFilePrefix}-${analysisFileSequence++}.ts`;
  analysisVirtualFiles.set(analysisPathKey(analysisFilePath), source);
  analysisApi ??= new API({
    fs: {
      fileExists: (fileName) =>
        analysisVirtualFiles.has(analysisPathKey(fileName)) ? true : undefined,
      readFile: (fileName) => analysisVirtualFiles.get(analysisPathKey(fileName)),
    },
  });

  const snapshot = analysisApi.updateSnapshot({
    openFiles: [analysisFilePath],
    ...(previousAnalysisFilePath
      ? { closeFiles: [previousAnalysisFilePath] }
      : {}),
  });
  previousAnalysisFilePath = analysisFilePath;
  try {
    const project = snapshot.getDefaultProjectForFile(analysisFilePath);
    const sourceFile =
      project?.program.getSourceFile(analysisFilePath) ??
      project?.program.getSourceFile(analysisFilePath.replaceAll("\\", "/")) ??
      project?.program.getSourceFile(analysisPathKey(analysisFilePath)) ??
      project?.program.getSourceFile(
        analysisPathKey(analysisFilePath).replaceAll("\\", "/"),
      );
    if (!sourceFile) {
      throw new Error(
        `TypeScript could not parse architecture-check source at ${analysisFilePath}`,
      );
    }
    return analyze(sourceFile);
  } finally {
    snapshot.dispose();
  }
}

afterAll(() => {
  analysisApi?.close();
});

function listProductionTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listProductionTypeScriptFiles(entryPath);
    if (
      !entry.isFile() ||
      !entry.name.endsWith(".ts") ||
      entry.name.endsWith(".test.ts") ||
      entry.name.endsWith(".spec.ts")
    ) {
      return [];
    }
    return [entryPath];
  });
}

function importedDatabaseBindings(source: string): {
  databaseNames: string[];
  namespaceNames: string[];
} {
  const databaseNames = [...source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*["']@workspace\/db["']/gs,
  )].flatMap((databaseImport) =>
    databaseImport[1]
      .split(",")
      .map((binding) => binding.trim().match(/^db(?:\s+as\s+([A-Za-z_$][\w$]*))?$/)?.[1] ?? (
        binding.trim() === "db" ? "db" : undefined
      ))
      .filter((binding): binding is string => binding !== undefined),
  );
  const namespaceNames = [...source.matchAll(
    /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*["']@workspace\/db["']/g,
  )].map((namespaceImport) => namespaceImport[1]);

  return { databaseNames, namespaceNames };
}

function isHealthDiagnosticModule(source: string): boolean {
  return /\bexport\s+(?:(?:async\s+)?function|const|type|interface)\s+\w*Diagnostic(?:s)?\b/.test(
    source,
  );
}

type NamedFunction = {
  name: string;
  node: ts.FunctionLikeDeclaration;
};

type AnalyzedModule = {
  databaseNames: Set<string>;
  namespaceNames: Set<string>;
  transactionAliases: Set<string>;
  functions: NamedFunction[];
  functionsByName: Map<string, NamedFunction[]>;
  exportedFunctions: Map<string, NamedFunction[]>;
  importedFunctions: Map<string, NamedFunction[]>;
  imports: {
    localName: string;
    specifier: string;
    exportedName: string;
  }[];
};

function namedFunctions(sourceFile: ts.SourceFile): NamedFunction[] {
  const functions: NamedFunction[] = [];

  const visit = (node: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      const parent = node.parent;
      const parentName =
        (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)
          ? parent.name.text
          : ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)
            ? parent.name.text
            : undefined);
      let functionName = parentName;
      if (
        (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
        node.name
      ) {
        functionName = node.name.text;
      } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
        functionName = node.name.text;
      }
      if (functionName && node.body) {
        functions.push({ name: functionName, node });
      }
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return functions;
}

function exportedFunctionBindings(
  sourceFile: ts.SourceFile,
  functions: NamedFunction[],
): Map<string, NamedFunction[]> {
  const exportedFunctions = new Map<string, NamedFunction[]>();
  const addExport = (exportName: string, localName: string): void => {
    const matchingFunctions = functions.filter((fn) => fn.name === localName);
    if (matchingFunctions.length > 0) {
      exportedFunctions.set(exportName, matchingFunctions);
    }
  };

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const isExported = statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      );
      if (isExported) addExport(statement.name.text, statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      const isExported = statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      );
      if (isExported) {
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name)) {
            addExport(declaration.name.text, declaration.name.text);
          }
        }
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause) &&
      !statement.moduleSpecifier
    ) {
      for (const element of statement.exportClause.elements) {
        addExport(element.name.text, element.propertyName?.text ?? element.name.text);
      }
    }
  }

  return exportedFunctions;
}

function aliasedDatabaseTransactions(
  sourceFile: ts.SourceFile,
  databaseBindings: string[],
  namespaceBindings: string[],
): { databaseNames: Set<string>; transactionNames: Set<string> } {
  const databaseNames = new Set(databaseBindings);
  const namespaceNames = new Set(namespaceBindings);
  const transactionNames = new Set<string>();
  const isDatabaseExpression = (expression: ts.Expression): boolean =>
    (ts.isIdentifier(expression) && databaseNames.has(expression.text)) ||
    (ts.isPropertyAccessExpression(expression) &&
      expression.name.text === "db" &&
      ts.isIdentifier(expression.expression) &&
      namespaceNames.has(expression.expression.text));
  let changed = true;

  while (changed) {
    changed = false;
    const visit = (node: ts.Node): void => {
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer
      ) {
        const initializer = node.initializer;
        const aliasesDatabase =
          isDatabaseExpression(initializer);
        const aliasesTransaction =
          ts.isIdentifier(initializer) && transactionNames.has(initializer.text);
        const referencesDatabaseTransaction =
          ts.isPropertyAccessExpression(initializer) &&
          initializer.name.text === "transaction" &&
          isDatabaseExpression(initializer.expression);

        if (aliasesDatabase && !databaseNames.has(node.name.text)) {
          databaseNames.add(node.name.text);
          changed = true;
        }
        if (
          (aliasesTransaction || referencesDatabaseTransaction) &&
          !transactionNames.has(node.name.text)
        ) {
          transactionNames.add(node.name.text);
          changed = true;
        }
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        ts.isIdentifier(node.initializer) &&
        namespaceNames.has(node.initializer.text)
      ) {
        for (const element of node.name.elements) {
          const importedName = element.propertyName ?? element.name;
          if (
            importedName &&
            ts.isIdentifier(importedName) &&
            importedName.text === "db" &&
            element.name &&
            ts.isIdentifier(element.name) &&
            !databaseNames.has(element.name.text)
          ) {
            databaseNames.add(element.name.text);
            changed = true;
          }
        }
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isObjectBindingPattern(node.name) &&
        node.initializer &&
        ts.isIdentifier(node.initializer) &&
        databaseNames.has(node.initializer.text)
      ) {
        for (const element of node.name.elements) {
          const importedName = element.propertyName ?? element.name;
          if (
            importedName &&
            ts.isIdentifier(importedName) &&
            importedName.text === "transaction" &&
            element.name &&
            ts.isIdentifier(element.name) &&
            !transactionNames.has(element.name.text)
          ) {
            transactionNames.add(element.name.text);
            changed = true;
          }
        }
      }
      node.forEachChild(visit);
    };
    visit(sourceFile);
  }

  return { databaseNames, transactionNames };
}

function functionCalls(functionNode: ts.FunctionLikeDeclaration): Set<string> {
  const calls = new Set<string>();
  if (!functionNode.body) return calls;

  const visit = (node: ts.Node): void => {
    if (
      node !== functionNode.body &&
      ts.isFunctionLikeDeclaration(node)
    ) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      calls.add(node.expression.text);
    }
    node.forEachChild(visit);
  };
  visit(functionNode.body);
  return calls;
}

function functionOpensDatabaseTransaction(
  functionNode: ts.FunctionLikeDeclaration,
  databaseBindings: Set<string>,
  transactionAliases: Set<string>,
  namespaceBindings: Set<string>,
): boolean {
  if (!functionNode.body) return false;
  let opensTransaction = false;

  const visit = (node: ts.Node): void => {
    if (
      opensTransaction ||
      (node !== functionNode.body && ts.isFunctionLikeDeclaration(node))
    ) return;
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (
        ts.isIdentifier(expression) &&
        transactionAliases.has(expression.text)
      ) {
        opensTransaction = true;
        return;
      }
      if (
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === "transaction" &&
        ((ts.isIdentifier(expression.expression) &&
          databaseBindings.has(expression.expression.text)) ||
          (ts.isPropertyAccessExpression(expression.expression) &&
            expression.expression.name.text === "db" &&
            ts.isIdentifier(expression.expression.expression) &&
            namespaceBindings.has(expression.expression.expression.text)))
      ) {
        opensTransaction = true;
        return;
      }
    }
    node.forEachChild(visit);
  };
  visit(functionNode.body);
  return opensTransaction;
}

function analyzeModule(source: string): AnalyzedModule {
  return withParsedSourceFile(source, (sourceFile) => {
    const { databaseNames: importedNames, namespaceNames } =
      importedDatabaseBindings(source);
    const { databaseNames, transactionNames: transactionAliases } =
      aliasedDatabaseTransactions(
        sourceFile,
        importedNames,
        namespaceNames,
      );
    const functions = namedFunctions(sourceFile);
    const functionsByName = new Map<string, NamedFunction[]>();
    for (const fn of functions) {
      const sameName = functionsByName.get(fn.name) ?? [];
      sameName.push(fn);
      functionsByName.set(fn.name, sameName);
    }

    const imports: AnalyzedModule["imports"] = [];
    for (const statement of sourceFile.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        !statement.importClause
      ) continue;
      const bindings = statement.importClause.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      for (const element of bindings.elements) {
        imports.push({
          localName: element.name.text,
          specifier: statement.moduleSpecifier.text,
          exportedName: element.propertyName?.text ?? element.name.text,
        });
      }
    }

    return {
      databaseNames,
      namespaceNames: new Set(namespaceNames),
      transactionAliases,
      functions,
      functionsByName,
      exportedFunctions: exportedFunctionBindings(sourceFile, functions),
      importedFunctions: new Map(),
      imports,
    };
  });
}

function hasDatabaseTransactionOnPathFromDiagnosticWriter(
  source: string,
  modulePath = path.join(temporaryRoot, "shared-diagnostic-persistence-entry.ts"),
  sourceFiles = new Map<string, string>(),
): boolean {
  const analyzedModules = new Map<string, AnalyzedModule>();
  const getModule = (currentPath: string, currentSource: string): AnalyzedModule => {
    const existing = analyzedModules.get(currentPath);
    if (existing) return existing;
    const analyzed = analyzeModule(currentSource);
    analyzedModules.set(currentPath, analyzed);
    return analyzed;
  };
  const entryModule = getModule(modulePath, source);

  const resolveLocalModule = (currentPath: string, specifier: string) => {
    const basePath = path.resolve(path.dirname(currentPath), specifier);
    const extension = path.extname(basePath);
    const typedExtensionCandidates = [".js", ".jsx", ".mjs", ".cjs"].includes(extension)
      ? [
          `${basePath.slice(0, -extension.length)}.ts`,
          `${basePath.slice(0, -extension.length)}.tsx`,
          `${basePath.slice(0, -extension.length)}.mts`,
          `${basePath.slice(0, -extension.length)}.cts`,
        ]
      : [];
    return [
      basePath,
      ...typedExtensionCandidates,
      `${basePath}.ts`,
      `${basePath}.tsx`,
      `${basePath}.mts`,
      `${basePath}.cts`,
      `${basePath}.js`,
      path.join(basePath, "index.ts"),
      path.join(basePath, "index.tsx"),
    ].find((candidate) => sourceFiles.has(candidate));
  };

  const loadedModules = new Set<string>();
  const loadImports = (currentPath: string, currentSource: string): void => {
    if (loadedModules.has(currentPath)) return;
    loadedModules.add(currentPath);
    const currentModule = getModule(currentPath, currentSource);
    for (const imported of currentModule.imports) {
      const importedPath = resolveLocalModule(currentPath, imported.specifier);
      if (!importedPath) continue;
      const importedSource = sourceFiles.get(importedPath);
      if (!importedSource) continue;
      const importedModule = getModule(importedPath, importedSource);
      const importedFunctions = importedModule.exportedFunctions.get(
        imported.exportedName,
      );
      if (importedFunctions) {
        currentModule.importedFunctions.set(imported.localName, importedFunctions);
      }
      loadImports(importedPath, importedSource);
    }
  };
  loadImports(modulePath, source);

  const moduleForFunction = new Map<NamedFunction, AnalyzedModule>();
  for (const module of analyzedModules.values()) {
    for (const fn of module.functions) moduleForFunction.set(fn, module);
  }
  const isReachable = (
    fn: NamedFunction,
    module: AnalyzedModule,
    visited: Set<NamedFunction>,
  ): boolean => {
    if (
      functionOpensDatabaseTransaction(
        fn.node,
        module.databaseNames,
        module.transactionAliases,
        module.namespaceNames,
      )
    ) return true;
    if (visited.has(fn)) return false;
    visited.add(fn);
    for (const calledName of functionCalls(fn.node)) {
      for (const callee of [
        ...(module.functionsByName.get(calledName) ?? []),
        ...(module.importedFunctions.get(calledName) ?? []),
      ]) {
        const ownerModule = moduleForFunction.get(callee);
        if (ownerModule && isReachable(callee, ownerModule, visited)) return true;
      }
    }
    return false;
  };

  return entryModule.functions.some(
    (fn) =>
      diagnosticWriterName(fn.name) &&
      isReachable(fn, entryModule, new Set()),
  );
}

function diagnosticWriterName(name: string): boolean {
  const tokens = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const writerVerbs = new Set(["persist", "write", "record", "store", "save", "insert", "upsert"]);
  return tokens.some((token) => token === "diagnostic" || token === "diagnostics")
    && tokens.some((token) => writerVerbs.has(token));
}

function diagnosticPersistenceViolation(
  source: string,
  modulePath?: string,
  sourceFiles?: Map<string, string>,
): boolean {
  if (!isHealthDiagnosticModule(source)) return false;
  return hasDatabaseTransactionOnPathFromDiagnosticWriter(
    source,
    modulePath,
    sourceFiles,
  );
}

describe("shared health-diagnostic persistence architecture", () => {
  it("rejects diagnostic stores that directly open database transactions", () => {
    const bypass = `
      import { db as database } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      export async function persistDiagnostic() {
        return database.transaction(async (tx) => tx);
      }
    `;

    expect(diagnosticPersistenceViolation(bypass)).toBe(true);
  });

  it("rejects namespace-imported database transactions in diagnostic stores", () => {
    const namespaceImport = `
      import * as database from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      export async function persistDiagnostic() {
        return database.db.transaction(async (tx) => tx);
      }
    `;

    expect(diagnosticPersistenceViolation(namespaceImport)).toBe(true);
  });

  it("rejects transaction aliases and neutral helpers reachable from diagnostic writers", () => {
    const aliasedTransaction = `
      import { db as database } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      const openTransaction = database.transaction;
      export async function persistDiagnostic() {
        return openTransaction(async (tx) => tx);
      }
    `;
    const destructuredTransaction = `
      import { db as database } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      const { transaction: openTransaction } = database;
      export async function persistDiagnostic() {
        return openTransaction(async (tx) => tx);
      }
    `;
    const aliasedDatabase = `
      import { db } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      const database = db;
      export async function persistDiagnostic() {
        return database.transaction(async (tx) => tx);
      }
    `;
    const helperMediatedTransaction = `
      import { db } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      async function saveRow() {
        return db.transaction(async (tx) => tx);
      }
      export async function recordDiagnostic() {
        return saveRow();
      }
    `;

    expect(diagnosticPersistenceViolation(aliasedTransaction)).toBe(true);
    expect(diagnosticPersistenceViolation(destructuredTransaction)).toBe(true);
    expect(diagnosticPersistenceViolation(aliasedDatabase)).toBe(true);
    expect(diagnosticPersistenceViolation(helperMediatedTransaction)).toBe(true);
  });

  it("rejects diagnostic writers that reach transactions through imported helpers", () => {
    const entryPath = path.join(temporaryRoot, "diagnostic-writer-import-test.ts");
    const helperPath = path.join(temporaryRoot, "diagnostic-transaction-helper-test.ts");
    const sourceFiles = new Map([
      [
        helperPath,
        `
          import { db } from "@workspace/db";
          export async function openDiagnosticTransaction() {
            return db.transaction(async (tx) => tx);
          }
        `,
      ],
    ]);
    const writer = `
      import { openDiagnosticTransaction } from "./diagnostic-transaction-helper-test";
      export type WorkerDiagnostic = { status: "ok" };
      export async function persistDiagnostic() {
        return openDiagnosticTransaction();
      }
    `;

    expect(diagnosticPersistenceViolation(writer, entryPath, sourceFiles)).toBe(true);
  });

  it("ignores unrelated imported helpers beside diagnostic writers", () => {
    const entryPath = path.join(temporaryRoot, "diagnostic-writer-unrelated-import-test.ts");
    const helperPath = path.join(temporaryRoot, "ordinary-helper-test.ts");
    const sourceFiles = new Map([
      [
        helperPath,
        `
          export function formatDiagnosticStatus() {
            return "healthy";
          }
          export async function updateInventory() {
            return "updated";
          }
        `,
      ],
    ]);
    const writer = `
      import { formatDiagnosticStatus } from "./ordinary-helper-test";
      import { db } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      export async function persistDiagnostic() {
        const status = formatDiagnosticStatus();
        return { status };
      }
      export async function updateInventory() {
        return db.transaction(async (tx) => tx);
      }
    `;

    expect(diagnosticPersistenceViolation(writer, entryPath, sourceFiles)).toBe(false);
  });

  it("permits coordinator-backed diagnostic stores and ordinary transactions", () => {
    const coordinated = `
      import { db } from "@workspace/db";
      import { createSharedDiagnosticPersistence } from "./sharedDiagnosticPersistence";
      export type WorkerDiagnostic = { status: "ok" };
      const persistence = createSharedDiagnosticPersistence(options);
      export async function persistDiagnostic() {
        return persistence.run(async (tx) => tx);
      }
    `;
    const ordinaryTransaction = `
      import { db } from "@workspace/db";
      export async function updateInventory() {
        return db.transaction(async (tx) => tx);
      }
    `;
    const diagnosticModuleWithOrdinaryTransaction = `
      import { db } from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      export async function updateInventory() {
        return db.transaction(async (tx) => tx);
      }
    `;
    const namespaceOrdinaryTransaction = `
      import * as database from "@workspace/db";
      export type WorkerDiagnostic = { status: "ok" };
      export async function updateInventory() {
        return database.db.transaction(async (tx) => tx);
      }
    `;

    expect(diagnosticPersistenceViolation(coordinated)).toBe(false);
    expect(diagnosticPersistenceViolation(ordinaryTransaction)).toBe(false);
    expect(diagnosticPersistenceViolation(diagnosticModuleWithOrdinaryTransaction)).toBe(false);
    expect(diagnosticPersistenceViolation(namespaceOrdinaryTransaction)).toBe(false);
  });

  it("ignores ordinary event transactions beside diagnostic getters", () => {
    const diagnosticGetterWithOrdinaryTransaction = `
      import { db } from "@workspace/db";
      export type SyncOutboxLagDiagnostics = { pending: number };
      export function getSyncOutboxLagDiagnostics() {
        return { pending: 0 };
      }
      export async function recordSyncOutboxEvent() {
        return db.transaction(async (tx) => tx);
      }
    `;

    expect(diagnosticPersistenceViolation(diagnosticGetterWithOrdinaryTransaction)).toBe(false);
  });

  it("keeps production diagnostic stores behind the shared coordinator", () => {
    const productionFiles = listProductionTypeScriptFiles(sourceRoot)
      .filter((file) => file !== coordinatorPath);
    const sourceFiles = new Map(
      productionFiles.map((file) => [path.resolve(file), readFileSync(file, "utf8")]),
    );
    const violations = productionFiles
      .filter((file) =>
        diagnosticPersistenceViolation(
          sourceFiles.get(path.resolve(file))!,
          path.resolve(file),
          sourceFiles,
        ),
      )
      .map((file) => path.relative(sourceRoot, file));

    expect(
      violations,
      `Shared health-diagnostic stores must use createSharedDiagnosticPersistence ` +
        `instead of opening db.transaction directly. The coordinator owns caller ` +
        `timeouts, PostgreSQL deadlines, pending-operation draining, and fallback behavior.`,
    ).toEqual([]);
  });
});

describe("shared health-diagnostic persistence behavior", () => {
  const transaction = databaseMocks.transaction;
  const tx = { execute: vi.fn() };

  beforeEach(() => {
    transaction.mockReset();
    tx.execute.mockReset();
    tx.execute.mockResolvedValue(undefined);
    transaction.mockImplementation(async (callback) => callback(tx));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createPersistence() {
    return createSharedDiagnosticPersistence({
      callerTimeoutMs: 50,
      databaseTimeoutMs: 25,
      timeoutMessage: "diagnostic persistence timed out",
    });
  }

  it("times out the caller while allowing the database work to finish", async () => {
    vi.useFakeTimers();
    let finishWork: ((value: string) => void) | undefined;
    const work = new Promise<string>((resolve) => {
      finishWork = resolve;
    });
    const persistence = createPersistence();

    const result = persistence.run(async () => work);
    const rejection = expect(result).rejects.toThrow(
      "diagnostic persistence timed out",
    );
    await vi.advanceTimersByTimeAsync(50);
    await rejection;

    finishWork?.("eventually persisted");
    await expect(work).resolves.toBe("eventually persisted");
  });

  it("runs the fallback after a caller timeout", async () => {
    vi.useFakeTimers();
    const persistence = createPersistence();
    const fallback = vi.fn().mockResolvedValue("fallback value");

    const result = persistence.runOrFallback(
      async () => new Promise<string>(() => undefined),
      fallback,
    );
    await vi.advanceTimersByTimeAsync(50);

    await expect(result).resolves.toBe("fallback value");
    expect(fallback).toHaveBeenCalledOnce();
  });

  it("cleans up after a database deadline and permits later persistence", async () => {
    const persistence = createPersistence();
    const deadlineError = Object.assign(
      new Error("canceling statement due to statement timeout"),
      { code: "57014" },
    );
    transaction
      .mockRejectedValueOnce(deadlineError)
      .mockImplementationOnce(async (callback) => callback(tx));

    const timedOut = persistence.track(persistence.runOrFallback(
      async () => "not reached",
      () => "fallback value",
    ));
    await expect(timedOut).resolves.toBe("fallback value");

    const allSettled = vi.spyOn(Promise, "allSettled");
    await persistence.settlePending();
    expect(allSettled).not.toHaveBeenCalled();
    allSettled.mockRestore();

    await expect(persistence.run(async () => "recovered")).resolves.toBe(
      "recovered",
    );
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["resolve", () => Promise.resolve("saved")],
    ["reject", () => Promise.reject(new Error("write failed"))],
  ])("removes tracked operations after they %s", async (_outcome, createOperation) => {
    const persistence = createPersistence();
    const tracked = persistence.track(createOperation());

    await Promise.allSettled([tracked]);

    const allSettled = vi.spyOn(Promise, "allSettled");
    await expect(persistence.settlePending()).resolves.toBeUndefined();
    expect(allSettled).not.toHaveBeenCalled();
    allSettled.mockRestore();
  });

  it("waits for every in-flight tracked operation to settle", async () => {
    const persistence = createPersistence();
    let resolveFirst: (() => void) | undefined;
    let rejectSecond: ((error: Error) => void) | undefined;
    const first = persistence.track(new Promise<void>((resolve) => {
      resolveFirst = resolve;
    }));
    const second = persistence.track(new Promise<void>((_resolve, reject) => {
      rejectSecond = reject;
    }));
    let drainFinished = false;

    const drain = persistence.settlePending().then(() => {
      drainFinished = true;
    });
    resolveFirst?.();
    await first;
    await Promise.resolve();
    expect(drainFinished).toBe(false);

    rejectSecond?.(new Error("expected diagnostic failure"));
    await Promise.allSettled([second]);
    await drain;
    expect(drainFinished).toBe(true);
  });

  it("sets transaction-local statement and lock deadlines before work", async () => {
    const persistence = createPersistence();
    const work = vi.fn().mockResolvedValue("saved");

    await expect(persistence.run(work)).resolves.toBe("saved");

    expect(tx.execute).toHaveBeenCalledOnce();
    expect(tx.execute.mock.calls[0]?.[0]).toEqual({
      strings: [
        "SELECT set_config(\n        'statement_timeout',\n        ",
        ",\n        true\n      ), set_config(\n        'lock_timeout',\n        ",
        ",\n        true\n      )",
      ],
      values: ["25ms", "25ms"],
    });
    expect(tx.execute.mock.invocationCallOrder[0]).toBeLessThan(
      work.mock.invocationCallOrder[0]!,
    );
  });
});
