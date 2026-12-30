import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAccessibleDialog, useAccessibleDialogStack } from "./useAccessibleDialog";

const originalOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
const originalOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 100 });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 40 });
});

afterEach(() => {
  if (originalOffsetWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalOffsetWidth);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).offsetWidth;
  if (originalOffsetHeight) Object.defineProperty(HTMLElement.prototype, "offsetHeight", originalOffsetHeight);
  else delete (HTMLElement.prototype as Partial<HTMLElement>).offsetHeight;
});

function NestedLegacyDialogs() {
  useAccessibleDialogStack();
  const outerRef = useAccessibleDialog<HTMLDivElement>(true, () => {});
  const innerRef = useAccessibleDialog<HTMLDivElement>(true, () => {});

  return (
    <>
      <div
        ref={outerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="outer-dialog-title"
      >
        <h2 id="outer-dialog-title">Photo import</h2>
        <button type="button">Upload photos</button>
        <div
          ref={innerRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="inner-dialog-title"
        >
          <h3 id="inner-dialog-title">Import review</h3>
          <button type="button">Close import review</button>
          <button type="button">Cancel import</button>
        </div>
      </div>
      {/* This lower layer is later in DOM order, which is not visual order. */}
      <div role="dialog" aria-modal="true" aria-label="Underlying photo import">
        <button type="button">Underlying action</button>
      </div>
    </>
  );
}

describe("useAccessibleDialog", () => {
  it("keeps a nested managed dialog in its own reverse focus loop", () => {
    render(<NestedLegacyDialogs />);
    const close = screen.getByRole("button", { name: "Close import review" });
    const cancel = screen.getByRole("button", { name: "Cancel import" });

    close.focus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });

    expect(document.activeElement).toBe(cancel);
  });
});
