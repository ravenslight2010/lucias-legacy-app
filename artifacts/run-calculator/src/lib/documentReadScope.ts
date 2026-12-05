/** Own background reads for a document, never writes or keepalive saves. */
export function createDocumentReadScope(target: EventTarget | null) {
  let controller = new AbortController();
  const leave = () => controller.abort(
    new DOMException("Document left during background read", "AbortError"),
  );
  const resume = () => {
    if (controller.signal.aborted) controller = new AbortController();
  };
  target?.addEventListener("pagehide", leave);
  target?.addEventListener("pageshow", resume);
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
      leave();
    },
  };
}
