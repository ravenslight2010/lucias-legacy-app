import { useCallback, useEffect, useRef, useState } from "react";
import { addDays, isWeekend, mondayOf } from "./weekDates";
import { fetchBoardWeek, type BoardDay } from "./boardData";

export interface WeekSchedule {
  monday: string;
  days: Map<string, BoardDay>;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  goToWeek: (monday: string) => void;
}

/** Loads one Monday-to-Sunday window (weekend days only show when they hold runs). */
export function useWeekSchedule(today: string): WeekSchedule {
  const [monday, setMonday] = useState(() => (isWeekend(today) ? addDays(mondayOf(today), 7) : mondayOf(today)));
  const [days, setDays] = useState<Map<string, BoardDay>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const list = await fetchBoardWeek(today, monday, addDays(monday, 6));
      if (id !== requestId.current) return;
      setDays(new Map(list.map((d) => [d.date, d])));
      setError(null);
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e instanceof Error ? e.message : "Couldn't load the schedule.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [today, monday]);

  useEffect(() => {
    void reload();
    return () => { requestId.current++; };
  }, [reload]);

  return { monday, days, loading, error, reload, goToWeek: setMonday };
}
