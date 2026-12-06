import { useCallback, useEffect, useRef, useState } from "react";

// Minimal shape of the authenticated user this hook needs. The server exposes
// `onboardingSeen` per user; `false` means the first-login overview has not yet
// been acknowledged.
export interface OnboardingMe {
  userId?: string;
  onboardingSeen?: boolean | null;
}

export interface GetStartedOverview {
  // Whether the overview is currently visible.
  open: boolean;
  // Raw setter, used directly as a dialog/modal `onOpenChange`.
  setOpen: (open: boolean) => void;
  // Reopen the overview on demand (e.g. from the header menu).
  openOverview: () => void;
  // Mark the overview seen once, if it hasn't been already. Idempotent.
  dismiss: () => Promise<void>;
  // Close the overview and mark it seen in one step.
  closeOverview: () => Promise<void>;
}

/**
 * Drives the first-login "Get Started" overview for both the web and mobile
 * apps so the behavior stays in lockstep (web/mobile parity).
 *
 * Behavior:
 * - Auto-opens once per user when the server reports `onboardingSeen === false`.
 * - A `useRef` latch guarantees it never auto-reopens within the session, even
 *   if `me` re-emits while still unseen (e.g. before the seen flag round-trips).
 * - `openOverview` always reopens it on demand (header menu), bypassing the latch.
 * - Dismissing acknowledges the same user whose unseen state opened it, exactly once.
 */
export function useGetStartedOverview(
  me: OnboardingMe | null | undefined,
  markOnboardingSeen: () => unknown,
): GetStartedOverview {
  const [open, setOpen] = useState(false);
  const activeUserId = useRef<string | null>(null);
  const autoOpened = useRef(false);
  const pendingAcknowledgementUserId = useRef<string | null>(null);
  const pendingAcknowledgementWithoutUserId = useRef(false);
  const acknowledgementStarted = useRef(false);
  const acknowledgementPromise = useRef<Promise<void> | null>(null);

  useEffect(() => {
    const userId = me?.userId ?? null;
    if (activeUserId.current !== userId) {
      activeUserId.current = userId;
      autoOpened.current = false;
      pendingAcknowledgementUserId.current = null;
      pendingAcknowledgementWithoutUserId.current = false;
      acknowledgementStarted.current = false;
      acknowledgementPromise.current = null;
      setOpen(false);
    }

    if (autoOpened.current) return;
    if (me && me.onboardingSeen === false) {
      autoOpened.current = true;
      if (userId) {
        pendingAcknowledgementUserId.current = userId;
      } else {
        pendingAcknowledgementWithoutUserId.current = true;
      }
      setOpen(true);
    }
  }, [me]);

  const dismiss = useCallback((): Promise<void> => {
    if (acknowledgementStarted.current) {
      return acknowledgementPromise.current ?? Promise.resolve();
    }

    const pendingForCurrentUser =
      pendingAcknowledgementUserId.current !== null
        ? me?.userId === pendingAcknowledgementUserId.current
        : pendingAcknowledgementWithoutUserId.current &&
          me?.onboardingSeen === false;

    if (!pendingForCurrentUser) return Promise.resolve();

    // Keep the acknowledgement tied to the user whose unseen state opened it,
    // even if a same-user refresh updates onboardingSeen before dismissal.
    acknowledgementStarted.current = true;
    const userIdAtStart = activeUserId.current;
    const pendingUserId = pendingAcknowledgementUserId.current;
    const pendingWithoutUserId = pendingAcknowledgementWithoutUserId.current;
    pendingAcknowledgementUserId.current = null;
    pendingAcknowledgementWithoutUserId.current = false;

    let result: unknown;
    try {
      result = markOnboardingSeen();
    } catch (error) {
      if (activeUserId.current === userIdAtStart) {
        acknowledgementStarted.current = false;
        pendingAcknowledgementUserId.current = pendingUserId;
        pendingAcknowledgementWithoutUserId.current = pendingWithoutUserId;
      }
      return Promise.reject(error);
    }

    const request = Promise.resolve(result)
      .then(() => undefined)
      .catch((error: unknown) => {
        // A failed acknowledgement can be retried. Do not restore its latch if
        // the account changed while the request was in flight.
        if (activeUserId.current === userIdAtStart) {
          acknowledgementStarted.current = false;
          pendingAcknowledgementUserId.current = pendingUserId;
          pendingAcknowledgementWithoutUserId.current = pendingWithoutUserId;
        }
        throw error;
      })
      .finally(() => {
        if (acknowledgementPromise.current === request) {
          acknowledgementPromise.current = null;
        }
      });
    acknowledgementPromise.current = request;
    return request;
  }, [me, markOnboardingSeen]);

  const openOverview = useCallback(() => setOpen(true), []);

  const closeOverview = useCallback(async () => {
    await dismiss();
    setOpen(false);
  }, [dismiss]);

  return { open, setOpen, openOverview, dismiss, closeOverview };
}
