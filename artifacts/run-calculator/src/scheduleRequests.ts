import { todayStr } from "./utils";
import { normalizeScheduledDays, type ScheduledDay } from "./scheduledDays";

type FetchLike = typeof fetch;

function responseErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object" && "error" in payload) {
    const error = (payload as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return fallback;
}

export async function fetchScheduledDays(
  fetcher: FetchLike = fetch,
  today = todayStr(),
): Promise<ScheduledDay[]> {
  const response = await fetcher(
    `/api/sync/scheduled?include=runs&today=${encodeURIComponent(today)}`,
    { cache: "no-store" },
  );
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(responseErrorMessage(payload, `Couldn't load the schedule (${response.status}).`));
  }
  if (!Array.isArray(payload)) {
    throw new Error("The schedule response was not valid. Try loading it again.");
  }
  return normalizeScheduledDays(payload);
}

export async function deleteScheduledDayAfterConfirmation(
  date: string,
  today: string,
  fetcher: FetchLike,
  onDeleted: () => void,
): Promise<void> {
  const response = await fetcher(
    `/api/sync/${encodeURIComponent(date)}?today=${encodeURIComponent(today)}`,
    { method: "DELETE" },
  );
  if (!response.ok) {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    throw new Error(responseErrorMessage(payload, `Couldn't delete the scheduled day (${response.status}).`));
  }
  onDeleted();
}
