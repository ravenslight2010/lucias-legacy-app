const epochs = new Map<string, string>();
let generation = 0;
const roots = new Set([
  "ingredients", "mixes", "cheese-recipes", "dough-recipes", "sauce-recipes", "brand-profiles",
  "run-templates", "factory-data", "die-types", "merged-away", "spec-import-aliases", "merge-aliases", "ingredient-batch-weights",
]);
type RequestInputLike = {
  url?: unknown;
  href?: unknown;
  method?: unknown;
  headers?: HeadersInit;
};
function requestInputLike(input: RequestInfo | URL): RequestInputLike | null {
  return input && typeof input === "object" ? input as RequestInputLike : null;
}
function requestInputUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  try {
    const requestLike = requestInputLike(input);
    if (typeof requestLike?.url === "string") return requestLike.url;
    if (typeof requestLike?.href === "string") return requestLike.href;
  } catch {
    // Foreign-realm native accessors can reject; preserve the original request.
  }
  return String(input);
}
function requestInputMethod(input: RequestInfo | URL): string | undefined {
  try {
    const method = requestInputLike(input)?.method;
    return typeof method === "string" ? method : undefined;
  } catch { return undefined; }
}
function requestInputHeaders(input: RequestInfo | URL): HeadersInit | undefined {
  try { return requestInputLike(input)?.headers; } catch { return undefined; }
}
function pathFor(input: RequestInfo | URL): string | null {
  try {
    const origin = typeof window === "undefined" ? "http://workspace.invalid" : window.location.origin;
    const url = new URL(requestInputUrl(input), origin);
    return url.origin === origin ? url.pathname : null;
  } catch { return null; }
}
function familyFor(path: string | null): string | null {
  const match = path?.match(/^\/api\/([^/]+)(?:\/|$)/u);
  return match && roots.has(match[1]!) ? match[1]! : null;
}
export function resetMasterDataEpochs(): void { generation++; epochs.clear(); }
export function masterDataEpoch(resource: string): string {
  return epochs.get(resource.replace(/^\/api\//u, "").split("/")[0]!) ?? "unbound";
}
export function masterDataEpochHeaders(resource: string, originalEpoch = masterDataEpoch(resource)): Record<string, string> {
  return { "x-master-data-epoch": originalEpoch };
}
export function prepareMasterDataEpochRequest(input: RequestInfo | URL, init?: RequestInit): RequestInit | undefined {
  const method = (
    init?.method
    ?? requestInputMethod(input)
    ?? "GET"
  ).toUpperCase();
  const family = familyFor(pathFor(input));
  if (!family || !["POST", "PUT", "PATCH", "DELETE"].includes(method)) return init;
  const headers = new Headers(init?.headers ?? requestInputHeaders(input));
  // Queued work carries its ORIGINAL epoch, never a fresh read's epoch.
  if (!headers.has("x-master-data-epoch")) headers.set("x-master-data-epoch", masterDataEpoch(family));
  return { ...init, headers };
}
export function masterDataEpochReadReceipt(input: RequestInfo | URL, init?: RequestInit): (response: Response) => void {
  const epochGeneration = generation;
  const method = (
    init?.method
    ?? requestInputMethod(input)
    ?? "GET"
  ).toUpperCase();
  const path = pathFor(input);
  return (response) => {
    if (epochGeneration !== generation || method !== "GET" || !(response.ok || response.status === 304)) return;
    const value = response.headers?.get("x-master-data-epoch");
    if (!value || !/^(?:0|[1-9]\d{0,14})$/u.test(value)) return;
    const family = familyFor(path);
    if (path === "/api/master-data/bootstrap") {
      for (const key of ["ingredients", "mixes", "cheese-recipes", "dough-recipes", "sauce-recipes"]) epochs.set(key, value);
    } else if (family && (path === `/api/${family}` || path === "/api/factory-data/operational")) epochs.set(family, value);
  };
}
