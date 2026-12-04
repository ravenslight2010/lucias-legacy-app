/** Bounded, short-lived evidence only. Rejected reads must never become evidence. */
export function createStationActivityCache<T>(
  load: (scope: "live" | "sandbox", date: string, runId: string) => Promise<T>,
  now: () => number = Date.now,
) {
  // This optional projection should not compete with the primary sync read.
  // Serialize distinct evidence queries while preserving same-key sharing.
  const maxConcurrentLoads = 1;
  const waitingLoads: Array<() => void> = [];
  let activeLoads = 0;
  const releaseLoadSlot = () => {
    const next = waitingLoads.shift();
    if (next) next();
    else activeLoads -= 1;
  };
  const withLoadSlot = (run: () => Promise<T>): Promise<T> => {
    if (activeLoads >= maxConcurrentLoads) {
      return new Promise<void>((resolve) => waitingLoads.push(resolve))
        .then(run)
        .finally(releaseLoadSlot);
    }
    activeLoads += 1;
    try {
      return Promise.resolve(run()).finally(releaseLoadSlot);
    } catch (error) {
      releaseLoadSlot();
      return Promise.reject(error);
    }
  };
  const entries = new Map<string, { expiresAt: number; rows: T }>();
  const inFlight = new Map<string, { generation: number; promise: Promise<T> }>();
  let invalidationGeneration = 0;
  return {
    async read(scope: "live" | "sandbox", date: string, runId: string): Promise<T> {
      const key = `${scope}:${date}:${runId}`;
      const startedAt = now();
      const cached = entries.get(key);
      if (cached && cached.expiresAt > startedAt) return cached.rows;
      const generation = invalidationGeneration;
      const pending = inFlight.get(key);
      if (pending?.generation === generation) return pending.promise;

      let flight!: { generation: number; promise: Promise<T> };
      const promise = Promise.resolve()
        .then(() => withLoadSlot(() => load(scope, date, runId)))
        .then((rows) => {
          // An accepted event/reset can invalidate while the query is in flight.
          // The original request may finish, but must not repopulate stale evidence.
          if (generation !== invalidationGeneration) return rows;
          entries.set(key, { expiresAt: startedAt + 1_000, rows });
          if (entries.size > 256) {
            const oldest = entries.keys().next().value;
            if (oldest !== undefined) entries.delete(oldest);
          }
          return rows;
        })
        .finally(() => {
          if (inFlight.get(key) === flight) inFlight.delete(key);
        });
      flight = { generation, promise };
      inFlight.set(key, flight);
      return promise;
    },
    invalidate(scope: "live" | "sandbox", date: string): void {
      invalidationGeneration += 1;
      const prefix = `${scope}:${date}:`;
      for (const key of entries.keys()) {
        if (key.startsWith(prefix)) entries.delete(key);
      }
    },
    clear(): void {
      invalidationGeneration += 1;
      entries.clear();
    },
  };
}
