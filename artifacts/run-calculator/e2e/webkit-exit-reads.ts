import type { Page, Request as BrowserRequest } from "@playwright/test";
import { uniqueTestId } from "./isolation";
import { isBackgroundWebKitNetworkDiagnostic } from "./qc-date-code-browser-diagnostics.mjs";
import { EXPECTED_READ_LIFECYCLE_ABORT_REASON } from "../src/lib/documentReadScope";

const READ_PATHS = [
  "/api/merged-away", "/api/die-types", "/api/supervisor-pin",
  "/api/master-data/bootstrap", "/api/factory-data/operational",
  "/api/qc/import-review-badges",
];
type Document = { id: string; origin: string; createdAt: number; leftAt: number | null; committedAt: number | null };
type Intent = {
  id: number; doc: string; url: string; method: string; leaving: boolean; at: number;
  lifecycleAbortAt?: number;
};
type Read = Intent & { status: number; completedAt: number; docCreatedAt: number };
export type ExitReadContext = {
  intent: Intent; document: Document; at: number; reads: Read[];
  overflowed: boolean; nonReadObserved: boolean; consumed: Set<Intent>;
};

/** Proven exiting GET (or owned in-flight abort) plus a successful later-document read. */
export function consumeConfirmedExitRead(error: Error, engine: string, context: ExitReadContext) {
  const { intent, document, at } = context;
  const startedDuringExit = intent.leaving && document.leftAt !== null && intent.at >= document.leftAt;
  const ownedExitAbort = !intent.leaving && document.leftAt !== null && intent.at <= document.leftAt
    && intent.lifecycleAbortAt !== undefined && intent.lifecycleAbortAt >= document.leftAt
    && intent.lifecycleAbortAt <= at;
  if (context.overflowed || context.nonReadObserved || intent.method !== "GET" || (!startedDuringExit && !ownedExitAbort)
    || intent.doc !== document.id || document.leftAt === null || document.committedAt === null
    || at < intent.at || at > document.committedAt
    || at - document.leftAt > 2_000 || context.consumed.has(intent)) return null;
  if (!isBackgroundWebKitNetworkDiagnostic(error, engine, READ_PATHS)) return null;
  const protocol = error.name.slice("Fetch API cannot load ".length);
  const url = new URL(`${protocol}:/${error.message.slice(0, -" due to access control checks.".length)}`);
  if (url.search || url.origin !== document.origin || url.href !== intent.url) return null;
  const freshRead = context.reads.some((read) =>
    read.url === intent.url && read.method === "GET" && !read.leaving && read.status === 200
    && read.doc !== document.id && read.docCreatedAt >= document.committedAt!
    && read.at >= document.committedAt! && read.completedAt >= at,
  );
  if (!freshRead) return null;
  context.consumed.add(intent);
  return url.pathname;
}

/** Preserve arguments, response objects and rejection reasons; never inspect bodies. */
export function installExitFetchProbe(options: { marker: string; readPaths: string[]; lifecycleAbortReason?: string }) {
  if (window.top !== window) return;
  const doc = `${performance.timeOrigin}:${Math.random().toString(36).slice(2)}`;
  const origin = location.origin;
  const paths = new Set(options.readPaths);
  let leaving = false;
  let sequence = 0;
  const emit = (data: Record<string, unknown>) => {
    try { console.debug(`${options.marker} ${JSON.stringify({ doc, origin, ...data })}`); } catch { /* Evidence must not break fetch. */ }
  };
  emit({ kind: "document" });
  const leave = () => {
    if (leaving) return;
    leaving = true;
    emit({ kind: "leave" });
  };
  window.addEventListener("beforeunload", leave, true);
  window.addEventListener("pagehide", leave, true);
  const original = window.fetch;
  window.fetch = function (...args: Parameters<typeof fetch>) {
    let url: URL | undefined;
    let method: string | undefined;
    try {
      const input = args[0];
      const request = typeof Request !== "undefined" && input instanceof Request ? input : null;
      const value = request?.url ?? (typeof input === "string" || input instanceof URL ? String(input) : null);
      const rawMethod = args[1]?.method ?? request?.method ?? "GET";
      if (value && typeof rawMethod === "string") {
        url = new URL(value, location.href);
        method = rawMethod.toUpperCase();
      }
    } catch { /* Delegate invalid/unrecognized inputs without changing their failure. */ }
    const catalog = url && paths.has(url.pathname) && !url.search;
    const read = catalog && method === "GET";
    const other = catalog && method !== "GET";
    const write = url && method === "PUT" && url.pathname === "/api/sync/today";
    if (!url || url.origin !== origin || url.username || url.password || (!read && !write && !other)) {
      return Reflect.apply(original, this, args);
    }
    if (other && !["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(method ?? "")) {
      emit({ kind: "overflow" });
      return Reflect.apply(original, this, args);
    }
    if (++sequence > 256) {
      if (sequence === 257) emit({ kind: "overflow" });
      return Reflect.apply(original, this, args);
    }
    const metadata = {
      id: sequence, method, leaving, path: url.pathname,
      ...(catalog ? { url: url.href } : { keepalive: args[1]?.keepalive === true }),
    };
    if (other) {
      // The native diagnostic has no method. Never borrow a GET's evidence
      // when the same document also attempted a write at that exact URL.
      emit({ kind: "other-intent", ...metadata });
      return Reflect.apply(original, this, args);
    }
    emit({ kind: read ? "intent" : "write-start", ...metadata });
    if (read) {
      const input = args[0];
      const signal = args[1]?.signal
        ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : null);
      if (typeof AbortSignal !== "undefined" && signal instanceof AbortSignal) {
        const reportAbort = () => emit({
          ...metadata, kind: "lifecycle-abort", leaving,
          owned: !!options.lifecycleAbortReason && signal.reason?.name === "AbortError"
            && signal.reason?.message === options.lifecycleAbortReason,
        });
        // Keep the listener through body consumption, not just headers.
        // The signal owns it and becomes collectible with the finished read.
        if (signal.aborted) reportAbort();
        else signal.addEventListener("abort", reportAbort, { once: true });
      }
    }
    const reject = (error: unknown): never => {
      emit({ kind: read ? "rejected" : "write-rejected", ...metadata });
      throw error;
    };
    try {
      return Reflect.apply(original, this, args).then((response: Response) => {
        emit({ kind: read ? "result" : "write-result", ...metadata, status: response.status });
        return response;
      }, reject);
    } catch (error) {
      return reject(error);
    }
  };
}

export async function observeWebKitExitReads(
  page: Page, engine: string, errors: string[],
  format = (error: Error) => `${error.name}: ${error.message}`,
) {
  const documents = new Map<string, Document>();
  const latest = new Map<string, Intent>();
  const pending = new Map<string, Intent>();
  const reads = new Map<string, Read>();
  const nonReads = new Set<string>();
  const consumed = new Set<Intent>();
  const candidates: { error: Error; context: ExitReadContext; text: string }[] = [];
  const evidence: { path: string; confirmed: boolean; freshReads: number }[] = [];
  let current = "";
  let overflowed = false;
  const observer = {
    recordIfCandidate(error: Error) {
      if (engine !== "webkit" || overflowed || candidates.length >= 16
        || !isBackgroundWebKitNetworkDiagnostic(error, engine, READ_PATHS)) return false;
      const protocol = error.name.slice("Fetch API cannot load ".length);
      const url = new URL(`${protocol}:/${error.message.slice(0, -" due to access control checks.".length)}`);
      const intent = latest.get(url.href);
      const document = intent && documents.get(intent.doc);
      if (!intent || !document || intent.doc !== current || (!intent.leaving && intent.lifecycleAbortAt === undefined)
        || nonReads.has(`${intent.doc}:${intent.url}`)
        || document.leftAt === null || document.committedAt !== null) return false;
      const text = format(error);
      errors.push(text); // Fail closed if final evidence collection is omitted.
      candidates.push({
        error, text, context: { intent, document, at: Date.now(), reads: [], overflowed, nonReadObserved: false, consumed },
      });
      return true;
    },
    consumeConfirmed() {
      const classified: string[] = [];
      for (const candidate of candidates.splice(0)) {
        const available = [...reads.values()];
        const path = consumeConfirmedExitRead(candidate.error, engine, {
          ...candidate.context, reads: available, overflowed,
          nonReadObserved: nonReads.has(`${candidate.context.intent.doc}:${candidate.context.intent.url}`),
        });
        evidence.push({ path: new URL(candidate.context.intent.url).pathname, confirmed: !!path, freshReads: available.length });
        if (!path) continue;
        const index = errors.indexOf(candidate.text);
        if (index >= 0) errors.splice(index, 1);
        classified.push(path);
      }
      return classified;
    },
    summary: () => ({ overflowed, documents: documents.size, pending: pending.size, otherMethods: nonReads.size, evidence }),
  };
  if (engine !== "webkit") return observer;
  let documentNavigation: BrowserRequest | null = null;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentNavigation = request;
  });
  page.on("requestfailed", (request) => {
    if (request === documentNavigation) documentNavigation = null;
  });
  page.on("framenavigated", (frame) => {
    // History/hash changes also emit framenavigated, but do not replace a document.
    if (frame !== page.mainFrame() || !documentNavigation) return;
    documentNavigation = null;
    const previous = documents.get(current);
    if (previous) previous.committedAt = Date.now();
    current = ""; // A late console message cannot keep the old document active.
  });
  const marker = uniqueTestId("webkit-exit-read");
  page.on("console", (message) => {
    const prefix = `${marker} `;
    if (message.type() !== "debug" || !message.text().startsWith(prefix)) return;
    try {
      if (message.text().length > 2_048) throw new Error("Oversized evidence");
      const value: unknown = JSON.parse(message.text().slice(prefix.length));
      if (!value || typeof value !== "object") throw new Error("Invalid evidence");
      const data = value as Record<string, unknown>;
      if (typeof data.doc !== "string" || data.doc.length > 128 || typeof data.origin !== "string") throw new Error("Invalid document");
      const now = Date.now();
      if (data.kind === "overflow") { overflowed = true; return; }
      if (data.kind === "document") {
        if (documents.size >= 16) throw new Error("Document evidence overflow");
        const previous = documents.get(current);
        if (previous) previous.committedAt = now;
        current = data.doc;
        documents.set(current, { id: current, origin: data.origin, createdAt: now, leftAt: null, committedAt: null });
        return;
      }
      const document = documents.get(data.doc);
      if (!document) throw new Error("Unknown document");
      if (data.kind === "leave") { document.leftAt ??= now; return; }
      if (typeof data.kind === "string" && data.kind.startsWith("write-")) return;
      if (!Number.isInteger(data.id) || Number(data.id) < 1 || Number(data.id) > 256
        || typeof data.url !== "string" || data.url.length > 1_024) throw new Error("Invalid request evidence");
      const key = `${data.doc}:${data.id}`;
      if (data.kind === "other-intent") {
        const url = new URL(data.url);
        if (url.origin !== document.origin || url.search || url.username || url.password
          || !READ_PATHS.includes(url.pathname)
          || !["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(String(data.method))
          || nonReads.size >= 64) throw new Error("Invalid non-read evidence");
        nonReads.add(`${data.doc}:${url.href}`);
        return;
      }
      if (data.kind === "intent") {
        if (data.doc !== current) return;
        const url = new URL(data.url);
        if (url.origin !== document.origin || url.search || url.username || url.password
          || !READ_PATHS.includes(url.pathname) || data.method !== "GET" || typeof data.leaving !== "boolean") throw new Error("Invalid read evidence");
        if (latest.size >= 64 || pending.size >= 64) throw new Error("Read evidence overflow");
        const intent = { id: Number(data.id), doc: data.doc, url: url.href, method: "GET", leaving: data.leaving, at: now };
        latest.set(url.href, intent);
        pending.set(key, intent);
      } else if (data.kind === "lifecycle-abort") {
        if (data.method !== "GET" || typeof data.leaving !== "boolean" || typeof data.owned !== "boolean") {
          throw new Error("Invalid read cancellation evidence");
        }
        const intent = latest.get(data.url);
        if (intent?.doc === data.doc && intent.id === Number(data.id)
          && data.leaving && data.owned && document.leftAt !== null) {
          intent.lifecycleAbortAt = now;
        }
      } else if (data.kind === "result" || data.kind === "rejected") {
        const intent = pending.get(key);
        if (!intent) return;
        if (data.kind === "result" && data.status === 200) {
          if (reads.size >= 64) throw new Error("Response evidence overflow");
          reads.set(`${intent.doc}:${intent.url}`, { ...intent, status: 200, completedAt: now, docCreatedAt: document.createdAt });
        }
        pending.delete(key);
      }
    } catch { overflowed = true; }
  });
  const options = { marker, readPaths: READ_PATHS, lifecycleAbortReason: EXPECTED_READ_LIFECYCLE_ABORT_REASON };
  await page.addInitScript(installExitFetchProbe, options);
  await page.evaluate(installExitFetchProbe, options);
  return observer;
}
