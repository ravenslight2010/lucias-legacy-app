/**
 * Names that mean something to every JavaScript object. Run IDs and other
 * request keys are used as object keys, so a client must never supply these.
 */
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export function isReservedName(value: unknown): boolean {
  return typeof value === "string" && RESERVED_NAMES.has(value);
}

/**
 * JSON.parse reviver for request bodies: drops reserved property names, and
 * reserved values for the ID fields that later become property names.
 */
export function dropReservedNames(key: string, value: unknown): unknown {
  if (RESERVED_NAMES.has(key)) return undefined;
  if ((key === "id" || key === "runId") && isReservedName(value)) return undefined;
  return value;
}
