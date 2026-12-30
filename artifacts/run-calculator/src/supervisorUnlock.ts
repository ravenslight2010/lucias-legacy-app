// The temporary supervisor unlock opened with the shared PIN. The server holds
// the real grant in a cookie; this mirrors it for the screen and ends it after
// five minutes without a touch or key press.
import { useSyncExternalStore } from "react";
import type { Capability } from "./inventoryShared";

export const UNLOCK_IDLE_MS = 5 * 60_000;
const RENEW_EVERY_MS = 60_000;
const CHECK_EVERY_MS = 10_000;
const ACTIVITY = ["pointerdown", "keydown"] as const;
const NONE: Capability[] = [];
// Survives a reload, so a leftover cookie is still ended without sending a
// request from tablets that never unlocked.
const OPEN_KEY = "run-calc-pin-unlock-open";

let granted: Capability[] = NONE;
let active = false;
let lastActivity = 0;
let lastRenew = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

const post = (action: "renew" | "end") =>
  fetch(`/api/supervisor-pin/${action}`, { method: "POST", cache: "no-store" });

function noteActivity(): void {
  if (Date.now() - lastActivity >= UNLOCK_IDLE_MS) endSupervisorUnlock();
  else lastActivity = Date.now();
}

function check(): void {
  const now = Date.now();
  if (now - lastActivity >= UNLOCK_IDLE_MS) return endSupervisorUnlock();
  if (lastActivity > lastRenew && now - lastRenew >= RENEW_EVERY_MS) {
    lastRenew = now;
    void post("renew").then((res) => { if (res.status === 403) endSupervisorUnlock(); }).catch(() => {});
  }
}

function set(next: boolean, capabilities: Capability[]): void {
  active = next;
  granted = capabilities;
  clearInterval(timer);
  for (const event of ACTIVITY) window.removeEventListener(event, noteActivity, true);
  if (next) {
    lastActivity = lastRenew = Date.now();
    timer = setInterval(check, CHECK_EVERY_MS);
    for (const event of ACTIVITY) window.addEventListener(event, noteActivity, true);
  }
  listeners.forEach((listener) => listener());
}

export function startSupervisorUnlock(capabilities: Capability[]): void {
  try { localStorage.setItem(OPEN_KEY, "1"); } catch { /* storage blocked */ }
  set(true, capabilities);
}

/** Tells the server only when an unlock was opened, including before a reload. */
export function endSupervisorUnlock(): void {
  let open = active;
  if (active) set(false, NONE);
  // Home calls this on load, so blocked storage must not throw.
  try {
    open ||= Boolean(localStorage.getItem(OPEN_KEY));
    localStorage.removeItem(OPEN_KEY);
  } catch { /* storage blocked */ }
  if (!open) return;
  void Promise.resolve().then(() => post("end")).catch(() => {});
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useSupervisorUnlock(): { active: boolean; capabilities: Capability[] } {
  const capabilities = useSyncExternalStore(subscribe, () => granted);
  const isActive = useSyncExternalStore(subscribe, () => active);
  return { active: isActive, capabilities };
}
