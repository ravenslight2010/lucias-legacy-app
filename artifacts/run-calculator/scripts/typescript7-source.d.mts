import type { SourceFile } from "typescript/unstable/ast";
import type { Diagnostic } from "typescript/unstable/sync";

export declare function parseTypeScriptSource(
  source: string,
  fileName: string,
): {
  sourceFile: SourceFile;
  diagnostics: readonly Diagnostic[];
};
