// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostUpdatePanel } from "./HostUpdatePanel";
import { HostUpdateBanner } from "./HostUpdateBanner";

const details = {
  supported: true,
  installedSha: "a".repeat(40),
  latestSha: "b".repeat(40),
  checks: "failed",
  updateAvailable: true,
  runRunning: true,
  status: { state: "idle", at: null, detail: null },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HostUpdatePanel", () => {
  it("warns before updating to a version that failed its checks", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(String(init.body));
        return json({ started: true }, 202);
      }
      return json(details);
    }));
    render(<HostUpdatePanel />);

    fireEvent.click(await screen.findByTestId("button-update-server"));
    expect(screen.getByText(/failed its automated checks\. It may not work correctly/)).toBeTruthy();
    expect(screen.getByText(/waits until it is paused or ended/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(posts).toEqual([]);

    fireEvent.click(screen.getByTestId("button-update-server"));
    fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
    await waitFor(() => expect(posts).toEqual([JSON.stringify({ approvedSha: details.latestSha })]));
  });

  it("stays hidden for staff who cannot update the server", async () => {
    const fetchMock = vi.fn(async () => json({ error: "Forbidden" }, 403));
    vi.stubGlobal("fetch", fetchMock);
    render(<HostUpdatePanel />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("host-update-panel")).toBeNull();
  });
});

describe("HostUpdateBanner", () => {
  it("keeps showing while the server is down for its restart", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ supported: true, state: "running" }))
      .mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);
    render(<HostUpdateBanner intervalMs={5} />);
    await screen.findByTestId("host-update-banner");
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(2));
    expect(screen.getByTestId("host-update-banner")).toBeTruthy();
  });
});
