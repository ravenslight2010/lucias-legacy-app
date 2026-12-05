import type { Page, Request } from "@playwright/test";
import {
  consumeAcknowledgedWebKitNavigationWriteDiagnostic,
  isBackgroundWebKitNetworkDiagnostic,
} from "./qc-date-code-browser-diagnostics.mjs";
import { observeWebKitUnloadTelemetry } from "./webkit-unload-diagnostics";

type Write = {
  url: string; method: string; startedAt: number; status: number | null;
  wasPendingAtBoundary: boolean;
  documentGeneration: number;
};
type ClosingDocument = {
  documentGeneration: number;
  navigationAt: number;
  committedAt: number;
  origin: string;
  originWasSuccessful: boolean;
  overflowed: boolean;
  writes: Write[];
  consumedWrites: Set<Write>;
};

/** Retain every error by default; remove only positively acknowledged exit writes. */
export async function observeAcknowledgedNavigationWrites(
  page: Page, engine: string, successfulOrigins: Set<string>, errors: string[],
) {
  const classified: string[] = [];
  if (engine !== "webkit") return {
    recordIfCandidate: (_error: Error) => false,
    consumeAcknowledged: () => classified,
  };
  let closing: ClosingDocument | null = null;
  let documentGeneration = 0;
  const requests = new Map<Request, Write>();
  let captureOverflowed = false;
  const candidates: { error: Error; at: number; context: ClosingDocument }[] = [];
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    documentGeneration += 1;
    if (closing) {
      closing.committedAt = Date.now();
      closing = null;
    }
  });
  page.on("request", (request) => {
    if (request.isNavigationRequest() || request.method() !== "PUT") return;
    const url = new URL(request.url());
    if (url.pathname !== "/api/sync/today") return;
    if (request.frame() !== page.mainFrame()) return;
    if (requests.size >= 64 || (closing && closing.writes.length >= 8)) {
      captureOverflowed = true;
      if (closing) closing.overflowed = true;
      return;
    }
    const write = {
      url: url.href, method: request.method(), startedAt: Date.now(), status: null,
      wasPendingAtBoundary: false,
      documentGeneration,
    };
    if (closing && url.origin === closing.origin) closing.writes.push(write);
    requests.set(request, write);
  });
  page.on("response", (response) => {
    const write = requests.get(response.request());
    if (write) {
      write.status = response.status();
    }
  });
  page.on("requestfinished", (request) => requests.delete(request));
  page.on("requestfailed", (request) => requests.delete(request));
  await observeWebKitUnloadTelemetry(page, engine, successfulOrigins, ({ at, origin }) => {
    const pending = [...requests.values()].filter((write) =>
      write.documentGeneration === documentGeneration && new URL(write.url).origin === origin,
    );
    for (const write of pending) write.wasPendingAtBoundary = true;
    closing = {
      documentGeneration, navigationAt: at, committedAt: Infinity, origin,
      originWasSuccessful: successfulOrigins.has(origin),
      overflowed: captureOverflowed || pending.length > 8,
      writes: pending.slice(0, 8), consumedWrites: new Set(),
    };
  });
  return {
    recordIfCandidate(error: Error) {
      if (!closing || candidates.length >= 16
        || !isBackgroundWebKitNetworkDiagnostic(error, engine, ["/api/sync/today"])) return false;
      // Fail closed even if a future caller forgets the final correlation.
      errors.push(error.message);
      candidates.push({ error, at: Date.now(), context: closing });
      return true;
    },
    consumeAcknowledged() {
      for (const candidate of candidates.splice(0)) {
        const path = consumeAcknowledgedWebKitNavigationWriteDiagnostic(
          candidate.error, engine,
          { ...candidate.context, now: candidate.at, capturedBeforeCommit: true },
        );
        if (!path) continue;
        const index = errors.indexOf(candidate.error.message);
        if (index >= 0) errors.splice(index, 1);
        classified.push(path);
      }
      return classified;
    },
  };
}
