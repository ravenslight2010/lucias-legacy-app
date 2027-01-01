import { useEffect, useRef, useState } from "react";
import { adoptRestoreGeneration, fetchRestoreState } from "../databaseRestore";

const POLL_MS = 3_000;

/** Covers the app while the server restores, then reloads onto the restored data. */
export function DatabaseRestoreNotice({ reload = () => window.location.reload() }: { reload?: () => void }) {
  const [restoring, setRestoring] = useState(false);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      const state = await fetchRestoreState();
      // Unreachable server: keep the last answer.
      if (stopped || !state) return;
      setRestoring(state.restoring);
      // A restore that failed leaves the generation alone, so nothing is cleared.
      if (!state.restoring && adoptRestoreGeneration(state.generation)) reloadRef.current();
    };
    void check();
    const timer = window.setInterval(() => void check(), POLL_MS);
    window.addEventListener("online", check);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("online", check);
    };
  }, []);

  if (!restoring) return null;
  return (
    <div role="alert" className="pointer-events-auto fixed inset-0 z-[1000] flex items-center justify-center bg-background p-6 text-center">
      <p className="text-lg font-semibold">The server is restoring a backup. This device reloads on its own.</p>
    </div>
  );
}
