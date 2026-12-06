export type InstallPromptOutcome = "accepted" | "dismissed" | "unavailable";

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export function isStandaloneDisplay(
  targetWindow: Pick<Window, "matchMedia"> | undefined,
  targetNavigator: Pick<Navigator, "userAgent"> & { standalone?: boolean } | undefined,
): boolean {
  if (targetNavigator?.standalone === true) return true;
  try {
    return targetWindow?.matchMedia("(display-mode: standalone)").matches ?? false;
  } catch {
    return false;
  }
}

export function isIosBrowser(
  userAgent: string,
  platform = "",
  maxTouchPoints = 0,
): boolean {
  return /iPad|iPhone|iPod/i.test(userAgent)
    || (platform === "MacIntel" && maxTouchPoints > 1);
}

export function getInstallInstructions({
  ios,
  userAgent,
}: {
  ios: boolean;
  userAgent: string;
}): string {
  if (ios) {
    return "In Safari, tap Share, then choose Add to Home Screen.";
  }
  if (/Android/i.test(userAgent)) {
    return "Open your browser menu and choose Install app or Add to Home screen.";
  }
  if (/Edg/i.test(userAgent)) {
    return "Choose the install icon in the address bar or Install this site as an app from the browser menu.";
  }
  if (/Chrome|Chromium/i.test(userAgent)) {
    return "Choose the install icon in the address bar or Install app from the browser menu.";
  }
  return "Open your browser menu and look for Install app or Add to Home screen.";
}
