import { useCallback, useEffect, useRef } from "react";

/** Replace a large tab only after its floating menu has finished teardown. */
export function useMenuCloseNavigation<T>(navigate: (destination: T) => void) {
  const pending = useRef<{ destination: T } | null>(null);
  const frame = useRef<number | null>(null);
  const latestNavigate = useRef(navigate);
  latestNavigate.current = navigate;

  useEffect(() => () => {
    pending.current = null;
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  const queueNavigation = useCallback((destination: T) => {
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = null;
    pending.current = { destination };
  }, []);
  const navigateAfterMenuClose = useCallback(() => {
    const action = pending.current;
    pending.current = null;
    if (!action) return false;
    if (frame.current !== null) window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(() => {
      frame.current = null;
      latestNavigate.current(action.destination);
    });
    return true;
  }, []);

  return { queueNavigation, navigateAfterMenuClose };
}
