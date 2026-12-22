import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CHANGEOVER_MINUTES_KEY, LINE_STOP_TIME_KEY } from "../types";
import {
  getChangeoverMinutes,
  getLineStopTime,
  putFactoryKey,
} from "../factoryDataSync";
import { factoryDirectoryVersion, subscribeFactoryDirectory } from "../factoryDirectory";
import { DEFAULT_CHANGEOVER_MINUTES, type ChangeoverMinutes } from "../scheduleBoard/changeover";

/** Keeps editor state aligned with server hydration and peer factory-setting updates. */
export function useFactorySettingsState() {
  const revision = useSyncExternalStore(
    subscribeFactoryDirectory,
    factoryDirectoryVersion,
    factoryDirectoryVersion,
  );
  const [lineStopTime, setLineStopTime] = useState(() => getLineStopTime());
  const [changeover, setChangeover] = useState(() => getChangeoverMinutes());

  useEffect(() => {
    setLineStopTime(getLineStopTime());
    setChangeover(getChangeoverMinutes());
  }, [revision]);

  const updateChangeover = useCallback((next: ChangeoverMinutes) => {
    setChangeover(next);
    putFactoryKey(CHANGEOVER_MINUTES_KEY, next);
  }, []);
  const resetChangeover = useCallback(() => {
    updateChangeover({ ...DEFAULT_CHANGEOVER_MINUTES });
  }, [updateChangeover]);

  return { lineStopTime, setLineStopTime, changeover, updateChangeover, resetChangeover };
}
