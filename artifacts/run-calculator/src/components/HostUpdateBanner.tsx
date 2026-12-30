import { useEffect, useState } from "react";
import { fetchHostUpdateState } from "../hostUpdate";

/**
 * Tells every signed-in device that the server is being updated, and keeps
 * saying so while the server is down for its restart.
 */
export function HostUpdateBanner({ intervalMs = 15_000 }: { intervalMs?: number }) {
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const next = await fetchHostUpdateState();
        if (stopped) return;
        if (next) {
          setUpdating(next.state === "running");
          // Not a self-hosted server: nothing to watch.
          if (!next.supported) return;
        }
      } catch {
        // Unreachable: keep whatever was last known.
      }
      if (!stopped) timer = window.setTimeout(() => void poll(), intervalMs);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [intervalMs]);

  if (!updating) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-50 bg-amber-500 px-4 py-2 text-center text-sm font-semibold text-black"
      data-testid="host-update-banner"
    >
      The server is updating. This device reconnects when it is done.
    </div>
  );
}
