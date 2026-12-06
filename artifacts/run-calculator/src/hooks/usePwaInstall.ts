import { useCallback, useEffect, useRef, useState } from "react";
import {
  isIosBrowser,
  isStandaloneDisplay,
  type BeforeInstallPromptEvent,
  type InstallPromptOutcome,
} from "../pwaInstall";

function initialInstalledState(): boolean {
  return typeof window !== "undefined"
    && isStandaloneDisplay(
      window,
      typeof navigator === "undefined" ? undefined : navigator,
    );
}

export function usePwaInstall() {
  const promptEventRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(initialInstalledState);
  const [promptAvailable, setPromptAvailable] = useState(false);
  const [standaloneDisplay, setStandaloneDisplay] = useState(initialInstalledState);
  const isIOS = typeof navigator !== "undefined"
    && isIosBrowser(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      const promptEvent = event as BeforeInstallPromptEvent;
      if (typeof promptEvent.prompt !== "function" || !promptEvent.userChoice) return;
      event.preventDefault();
      promptEventRef.current = promptEvent;
      setPromptAvailable(true);
    };
    const onAppInstalled = () => {
      promptEventRef.current = null;
      setPromptAvailable(false);
      setInstalled(true);
      setStandaloneDisplay(true);
    };
    const onDisplayModeChange = () => {
      const isStandalone = isStandaloneDisplay(window, navigator);
      setStandaloneDisplay(isStandalone);
      if (isStandalone) setInstalled(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    const displayMode = typeof window.matchMedia === "function"
      ? window.matchMedia("(display-mode: standalone)")
      : null;
    if (displayMode && typeof displayMode.addEventListener === "function") {
      displayMode.addEventListener("change", onDisplayModeChange);
    } else {
      displayMode?.addListener?.(onDisplayModeChange);
    }
    onDisplayModeChange();
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      if (displayMode && typeof displayMode.removeEventListener === "function") {
        displayMode.removeEventListener("change", onDisplayModeChange);
      } else {
        displayMode?.removeListener?.(onDisplayModeChange);
      }
    };
  }, []);

  const requestInstall = useCallback(async (): Promise<InstallPromptOutcome> => {
    const promptEvent = promptEventRef.current;
    if (!promptEvent) return "unavailable";

    // A browser-provided prompt event can be consumed only once.
    promptEventRef.current = null;
    setPromptAvailable(false);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome;
    } catch {
      return "unavailable";
    }
  }, []);

  return {
    installed: installed || standaloneDisplay,
    promptAvailable,
    isIOS,
    requestInstall,
  };
}
