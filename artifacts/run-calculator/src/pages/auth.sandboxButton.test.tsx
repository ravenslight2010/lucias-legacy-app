// @vitest-environment jsdom
//
// The "Log in as test user (sandbox)" shortcut appears on the sign-in page only
// when the server says the sandbox is allowed. It stays hidden while the server
// has not answered, when the server says no, and when the check fails.

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import React from "react";

vi.mock("wouter", () => ({
  useLocation: () => ["/sign-in", vi.fn()],
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

const mockCheckSandbox = vi.fn();
let failCheck = false;
vi.mock("@/inventoryShared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/inventoryShared")>();
  return {
    ...actual,
    checkSandboxAvailable: () =>
      failCheck
        ? new Promise<never>((_, reject) => setTimeout(() => reject(new Error("offline")), 0))
        : mockCheckSandbox(),
    checkUsernameAvailable: vi.fn().mockResolvedValue({ available: true }),
  };
});

import { AuthContext, type AuthContextValue } from "@/useAuth";
import { SignInPage } from "./auth";

const BUTTON = "Log in as test user (sandbox)";

function authValue(): AuthContextValue {
  return {
    me: null,
    isAuthenticated: false,
    isLoading: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInAsTest: vi.fn(),
    signOut: vi.fn(),
    forceSignedOut: vi.fn(),
    consumeFreshSession: vi.fn(() => false),
    revalidate: vi.fn(),
    changePassword: vi.fn(),
    markOnboardingSeen: vi.fn(),
    markTourCompleted: vi.fn(),
    setFloorModeEnabled: vi.fn(),
    setNotificationPrefs: vi.fn(),
  } as unknown as AuthContextValue;
}

function renderSignIn() {
  return render(
    <AuthContext.Provider value={authValue()}>
      <SignInPage />
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  mockCheckSandbox.mockReset();
  failCheck = false;
});
afterEach(() => cleanup());

describe("sign-in sandbox shortcut", () => {
  it("shows the button when the server allows the sandbox", async () => {
    mockCheckSandbox.mockResolvedValue({ available: true });
    renderSignIn();
    expect(await screen.findByRole("button", { name: BUTTON })).toBeTruthy();
  });

  it("hides the button when the server does not allow the sandbox", async () => {
    mockCheckSandbox.mockResolvedValue({ available: false });
    renderSignIn();
    await waitFor(() => expect(mockCheckSandbox).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
  });

  it("hides the button when the check fails", async () => {
    failCheck = true;
    renderSignIn();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
  });
});
