export const EXPECTED_READ_LIFECYCLE_ABORT_REASON = "Read cancelled by its lifecycle owner";

/** Own background reads for a document, never writes or keepalive saves. */
export function createDocumentReadScope(target: EventTarget | null) {
  let controller = new AbortController();
  const leave = () => controller.abort(
    new DOMException("Document left during background read", "AbortError"),
  );
  const navigation = () => {
    if (controller.signal.aborted) return;
    // Invalidate continuations that began before navigation, including those
    // currently awaiting a different read. New work still gets a fresh scope
    // if the user cancels navigation; only pagehide retires the document.
    const previous = controller;
    controller = new AbortController();
    previous.abort(new DOMException("Navigation superseded background read", "AbortError"));
  };
  const resume = () => {
    if (controller.signal.aborted) controller = new AbortController();
  };
  target?.addEventListener("pagehide", leave);
  target?.addEventListener("pageshow", resume);
  target?.addEventListener("beforeunload", navigation);
  return {
    signal() {
      const signal = controller.signal;
      // A queued continuation can run after pagehide. Do not even call fetch
      // in the old document; WebKit may report it before a request is emitted.
      if (signal.aborted) throw signal.reason;
      return signal;
    },
    dispose() {
      target?.removeEventListener("pagehide", leave);
      target?.removeEventListener("pageshow", resume);
      target?.removeEventListener("beforeunload", navigation);
      leave();
    },
  };
}
