import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { PwaInstallGuidanceDialog, PwaInstallMenuEntry } from "./PwaInstallControl";
import { usePwaInstall } from "../hooks/usePwaInstall";
import { getInstallInstructions, isIosBrowser, isStandaloneDisplay } from "../pwaInstall";

const originalMatchMedia = window.matchMedia;
const originalUserAgent = navigator.userAgent;
const originalPlatform = navigator.platform;

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
  });
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: originalUserAgent,
  });
  Object.defineProperty(navigator, "platform", {
    configurable: true,
    value: originalPlatform,
  });
  vi.restoreAllMocks();
});

function setStandaloneDisplay(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({
      matches,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

function makePromptEvent(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  };
  event.prompt = vi.fn(async () => {});
  event.userChoice = Promise.resolve({ outcome, platform: "web" });
  return event;
}

function InstallHarness() {
  const install = usePwaInstall();
  const [menuOpen, setMenuOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const openGuideAfterMenuCloseRef = useRef(false);

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button ref={moreButtonRef} type="button">More</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="[&_[role=menuitem]]:min-h-[48px]"
          onCloseAutoFocus={(event) => {
            if (!openGuideAfterMenuCloseRef.current) return;
            openGuideAfterMenuCloseRef.current = false;
            event.preventDefault();
            window.requestAnimationFrame(() => setGuideOpen(true));
          }}
        >
          <PwaInstallMenuEntry
            installed={install.installed}
            promptAvailable={install.promptAvailable}
            onSelect={() => {
              if (!install.promptAvailable) {
                openGuideAfterMenuCloseRef.current = true;
                setMenuOpen(false);
                return;
              }
              setMenuOpen(false);
              void install.requestInstall().then((outcome) => {
                if (outcome !== "accepted") setGuideOpen(true);
              });
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <PwaInstallGuidanceDialog
        open={guideOpen}
        onOpenChange={setGuideOpen}
        isIOS={install.isIOS}
        userAgent={navigator.userAgent}
        returnFocusRef={moreButtonRef}
      />
    </>
  );
}

it("captures a supported prompt only after the user selects Install app", async () => {
  const user = userEvent.setup();
  render(<InstallHarness />);
  const promptEvent = makePromptEvent("accepted");
  window.dispatchEvent(promptEvent);

  expect(promptEvent.defaultPrevented).toBe(true);
  await user.click(screen.getByRole("button", { name: "More" }));
  const installOption = screen.getByRole("menuitem", { name: "Install app" });
  expect(installOption.textContent).toContain("Install");
  expect(promptEvent.prompt).not.toHaveBeenCalled();
  await user.click(installOption);
  expect(promptEvent.prompt).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  window.dispatchEvent(new Event("appinstalled"));
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Install app" })).toBeNull());
  await user.click(screen.getByRole("button", { name: "More" }));
  expect(screen.queryByRole("menuitem", { name: "Install app" })).toBeNull();
});

it("shows manual guidance after the user dismisses the browser prompt", async () => {
  const user = userEvent.setup();
  render(<InstallHarness />);
  const promptEvent = makePromptEvent("dismissed");
  window.dispatchEvent(promptEvent);

  await user.click(screen.getByRole("button", { name: "More" }));
  await user.click(screen.getByRole("menuitem", { name: "Install app" }));
  const dialog = await screen.findByRole("dialog", { name: "Install Run Calculator" });
  expect(promptEvent.prompt).toHaveBeenCalledOnce();
  expect(screen.getByTestId("install-guidance").textContent).toContain("Install app");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "More" })));
  expect(dialog).toBeTruthy();
});

it("shows iOS Safari instructions when no prompt API is available", async () => {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
  });
  render(<InstallHarness />);

  await user.click(screen.getByRole("button", { name: "More" }));
  const option = screen.getByRole("menuitem", { name: "Install app" });
  expect(option.textContent).toContain("Instructions");
  await user.click(option);
  expect(await screen.findByRole("dialog", { name: "Install Run Calculator" })).toBeTruthy();
  expect(screen.getByTestId("install-guidance").textContent).toBe(
    "In Safari, tap Share, then choose Add to Home Screen.",
  );
});

it("hides the install option when standalone mode or appinstalled confirms installation", async () => {
  const user = userEvent.setup();
  setStandaloneDisplay(true);
  const { unmount } = render(<InstallHarness />);
  await user.click(screen.getByRole("button", { name: "More" }));
  expect(screen.queryByRole("menuitem", { name: "Install app" })).toBeNull();
  unmount();

  setStandaloneDisplay(false);
  render(<InstallHarness />);
  window.dispatchEvent(new Event("appinstalled"));
  await user.click(screen.getByRole("button", { name: "More" }));
  expect(screen.queryByRole("menuitem", { name: "Install app" })).toBeNull();
});

it("keeps the install option keyboard operable and touch-sized", async () => {
  const user = userEvent.setup();
  render(<InstallHarness />);
  await user.click(screen.getByRole("button", { name: "More" }));
  const option = screen.getByRole("menuitem", { name: "Install app" });
  expect(screen.getByRole("menu").className).toContain("[&_[role=menuitem]]:min-h-[48px]");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
});

it("recognizes iOS browsers and desktop standalone display without claiming installability", () => {
  expect(isIosBrowser("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe(true);
  expect(isIosBrowser("Mozilla/5.0", "MacIntel", 5)).toBe(true);
  expect(isIosBrowser("Mozilla/5.0 (X11; Linux x86_64)")).toBe(false);
  expect(isStandaloneDisplay(undefined, { userAgent: "browser", standalone: true })).toBe(true);
  expect(getInstallInstructions({ ios: false, userAgent: "Mozilla/5.0 (Android 14)" }))
    .toContain("Install app or Add to Home screen");
});
