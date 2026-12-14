// @vitest-environment jsdom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useContainedDialogFocus } from "./useContainedDialogFocus";

function Dialog() {
  const ref = useRef<HTMLDivElement>(null);
  useContainedDialogFocus(ref);
  return <div ref={ref} role="dialog" aria-modal="true" tabIndex={-1}>
    <button>First</button>
    <button disabled>Unavailable</button>
    <button>Last</button>
  </div>;
}

beforeEach(() => {
  const rect = document.createElement("div").getBoundingClientRect();
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue(
    Object.assign([rect], { item: (index: number) => index === 0 ? rect : null }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("deferred dialog keyboard ownership", () => {
  it("initializes when the deferred dialog mounts after its parent", () => {
    const view = render(<><button>Outside</button></>);
    screen.getByText("Outside").focus();
    view.rerender(<><button>Outside</button><Dialog /></>);
    expect(document.activeElement).toBe(screen.getByText("First"));
    screen.getByText("Outside").focus();
    expect(document.activeElement).toBe(screen.getByText("First"));
  });

  it("wraps Tab in both directions without focusing disabled controls", () => {
    render(<Dialog />);
    screen.getByText("Last").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByText("First"));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(screen.getByText("Last"));
  });

  it("allows a nested modal to retain its own focus", () => {
    render(<Dialog />);
    const nested = document.createElement("div");
    nested.setAttribute("role", "dialog");
    nested.setAttribute("aria-modal", "true");
    const button = document.createElement("button");
    button.textContent = "Nested";
    nested.append(button);
    document.body.append(nested);
    button.focus();
    fireEvent.keyDown(button, { key: "Tab" });
    expect(document.activeElement).toBe(button);
    nested.remove();
  });

  it("removes its document handlers when unmounted", () => {
    const view = render(<><button>Outside</button><Dialog /></>);
    view.rerender(<><button>Outside</button></>);
    screen.getByText("Outside").focus();
    expect(document.activeElement).toBe(screen.getByText("Outside"));
  });
});
