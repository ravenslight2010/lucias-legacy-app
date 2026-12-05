// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Mix } from "@workspace/mixes";
import { mergeMixUpdates, StaleMixSnapshotError } from "../mixes";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ toast }));

import { MixAlreadyMadeInput } from "./MixAlreadyMadeInput";

afterEach(() => {
  cleanup();
  toast.mockClear();
});

const mix: Mix = {
  id: "mix-1",
  name: "Veggie mix",
  brand: "",
  flavor: "",
  components: [],
  batchSizeLbs: 10,
  amountAlreadyMade: 2,
  notes: "",
};

const otherMix: Mix = {
  ...mix,
  id: "mix-2",
  name: "Other mix",
  amountAlreadyMade: 1,
};

describe("MixAlreadyMadeInput", () => {
  it("shows an error and keeps the typed value when saving fails", async () => {
    const user = userEvent.setup();
    const saveMixes = vi.fn().mockRejectedValue(new Error("network failure"));
    const onSaved = vi.fn();
    render(
      <MixAlreadyMadeInput
        mix={mix}
        saveMixes={saveMixes}
        onOptimisticSave={onSaved}
        onSaveAcknowledged={vi.fn()}
      />,
    );

    // The component renders two spinbuttons ("Already made" + "Made today").
    // These tests exercise the already-made field, which is the first one.
    const input = screen.getByRole("spinbutton", { name: "Already made" });
    await user.clear(input);
    await user.type(input, "7.5");
    await user.tab();

    expect(saveMixes).toHaveBeenCalledWith([{ ...mix, amountAlreadyMade: 7.5 }]);
    expect(onSaved).toHaveBeenCalledWith({ ...mix, amountAlreadyMade: 7.5 });
    expect(Number(input.value)).toBe(7.5);
    expect(toast).toHaveBeenCalledWith({
      variant: "destructive",
      title: "Couldn't save already made amount",
      description: "Please check your connection and try again.",
    });
  });

  it("updates optimistically before a delayed save resolves", async () => {
    const user = userEvent.setup();
    let resolveSave!: (saved: Mix[]) => void;
    const saveMixes = vi.fn(
      () => new Promise<Mix[]>((resolve) => { resolveSave = resolve; }),
    );
    const onOptimisticSave = vi.fn();
    const onSaveAcknowledged = vi.fn();
    render(
      <MixAlreadyMadeInput
        mix={mix}
        saveMixes={saveMixes}
        onOptimisticSave={onOptimisticSave}
        onSaveAcknowledged={onSaveAcknowledged}
      />,
    );

    // The component renders two spinbuttons ("Already made" + "Made today").
    // These tests exercise the already-made field, which is the first one.
    const input = screen.getByRole("spinbutton", { name: "Already made" });
    await user.clear(input);
    await user.type(input, "4");
    await user.tab();

    const optimistic = { ...mix, amountAlreadyMade: 4 };
    expect(onOptimisticSave).toHaveBeenCalledWith(optimistic);
    expect(Number(input.value)).toBe(4);

    resolveSave([mix, otherMix]);
    await vi.waitFor(() => expect(saveMixes).toHaveBeenCalledTimes(1));
    expect(onSaveAcknowledged).toHaveBeenCalledWith(optimistic, [mix, otherMix]);
    // A complete, delayed server response must not replace the optimistic
    // one-item update in the mounted input.
    expect(Number(input.value)).toBe(4);
    expect(toast).not.toHaveBeenCalled();
  });

  it("waits for acknowledgement and uses its version before a rapid second edit", async () => {
    const user = userEvent.setup();
    const original = { ...mix, updatedAt: "2026-12-05T10:00:00.000Z" };
    const acknowledged = { ...original, amountAlreadyMade: 50, updatedAt: "2026-12-05T10:00:01.000Z" };
    let resolveSave!: (saved: Mix[]) => void;
    const saveMixes = vi.fn()
      .mockImplementationOnce(() => new Promise<Mix[]>((resolve) => { resolveSave = resolve; }))
      .mockResolvedValueOnce([{ ...acknowledged, amountAlreadyMade: 194 }]);
    render(<MixAlreadyMadeInput mix={original} saveMixes={saveMixes}
      onOptimisticSave={vi.fn()} onSaveAcknowledged={vi.fn()} />);
    const input = screen.getByRole("spinbutton", { name: "Already made" });
    await user.clear(input);
    await user.type(input, "50");
    await user.tab();
    expect(input.hasAttribute("readonly")).toBe(true);
    expect(screen.getByRole("spinbutton", { name: "Made today" }).hasAttribute("readonly")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Saving mix amount");
    await act(async () => resolveSave([acknowledged]));
    expect(input.hasAttribute("readonly")).toBe(false);

    // The parent deliberately still exposes the pre-save version.
    await user.clear(input);
    await user.type(input, "194");
    await user.tab();
    expect(saveMixes).toHaveBeenNthCalledWith(2, [{ ...acknowledged, amountAlreadyMade: 194 }]);
  });

  it("keeps a rejected peer-conflict draft and retries only after another user action", async () => {
    const user = userEvent.setup();
    const original = { ...mix, updatedAt: "2026-12-05T10:00:00.000Z" };
    const foreign = { ...original, amountAlreadyMade: 50, updatedAt: "2026-12-05T10:00:01.000Z" };
    const saveMixes = vi.fn()
      .mockRejectedValueOnce(new StaleMixSnapshotError([foreign], [mix.id]))
      .mockResolvedValueOnce([{ ...foreign, amountAlreadyMade: 194 }]);
    const props = { saveMixes, onOptimisticSave: vi.fn(), onSaveAcknowledged: vi.fn() };
    const view = render(<MixAlreadyMadeInput mix={original} {...props} />);
    const input = screen.getByRole("spinbutton", { name: "Already made" });
    await user.clear(input);
    await user.type(input, "194");
    await user.tab();
    view.rerender(<MixAlreadyMadeInput mix={foreign} {...props} />);
    expect(Number(input.value)).toBe(194);
    expect(saveMixes).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringContaining("Another device changed this mix"),
    }));
    await user.click(input);
    await user.tab();
    expect(saveMixes).toHaveBeenNthCalledWith(2, [{ ...foreign, amountAlreadyMade: 194 }]);
  });

  it("does not replace a newer peer version with an older own acknowledgement", async () => {
    const user = userEvent.setup();
    const original = { ...mix, updatedAt: "2026-12-05T10:00:00.000Z" };
    const acknowledged = { ...original, amountAlreadyMade: 50, updatedAt: "2026-12-05T10:00:01.000Z" };
    const foreign = { ...original, amountAlreadyMade: 60, notes: "Peer recipe edit", updatedAt: "2026-12-05T10:00:02.000Z" };
    const saveMixes = vi.fn().mockResolvedValueOnce([acknowledged]).mockResolvedValueOnce([foreign]);
    const props = { saveMixes, onOptimisticSave: vi.fn(), onSaveAcknowledged: vi.fn() };
    const view = render(<MixAlreadyMadeInput mix={original} {...props} />);
    const input = screen.getByRole("spinbutton", { name: "Already made" });
    await user.clear(input);
    await user.type(input, "50");
    await user.tab();
    view.rerender(<MixAlreadyMadeInput mix={foreign} {...props} />);
    await user.clear(input);
    await user.type(input, "194");
    await user.tab();
    expect(saveMixes).toHaveBeenNthCalledWith(2, [{ ...foreign, amountAlreadyMade: 194 }]);
  });

  it("merges an optimistic one-item update without dropping other mixes", () => {
    const updated = { ...mix, amountAlreadyMade: 4 };

    expect(mergeMixUpdates([mix, otherMix], [updated])).toEqual([updated, otherMix]);
  });

  it("does not restore a mix that was removed from the cached list", () => {
    const updated = { ...mix, amountAlreadyMade: 4 };

    expect(mergeMixUpdates([otherMix], [updated])).toEqual([otherMix]);
  });
});