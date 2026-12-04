import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeferredSurface } from "./DeferredDepartmentSurface";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DeferredSurface", () => {
  it("contains a deferred load while preserving a visible loading state", async () => {
    let resolve!: (module: { default: () => JSX.Element }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ default: () => JSX.Element }>((done) => {
          resolve = done;
        }),
    );

    render(<DeferredSurface label="dough recipes" load={load} componentProps={{}} />);

    expect(screen.getByRole("status").textContent).toContain("Loading dough recipes");

    await act(async () => {
      resolve({ default: () => <h3>Dough Recipes</h3> });
    });

    expect(await screen.findByRole("heading", { name: "Dough Recipes" })).not.toBeNull();
  });

  it("contains a failed child render and offers a working retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let attempt = 0;
    const load = vi.fn(async () => {
      attempt += 1;
      return attempt === 1
        ? {
            default: () => {
              throw new Error("recipe render failed");
            },
          }
        : { default: () => <h3>Dough Recipes</h3> };
    });

    render(<DeferredSurface label="named recipes" load={load} componentProps={{}} />);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Couldn’t load named recipes",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry named recipes" }));

    expect(await screen.findByRole("heading", { name: "Dough Recipes" })).not.toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("retries a failed deferred chunk load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let attempt = 0;
    const load = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("chunk request failed");
      return { default: () => <h3>Scheduled Days</h3> };
    });

    render(
      <DeferredSurface
        label="scheduled days"
        load={load}
        componentProps={{}}
        presentation="dialog"
      />,
    );

    const error = await screen.findByRole("alert");
    expect(error.textContent).toContain(
      "Couldn’t load scheduled days",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry scheduled days" }));

    expect(await screen.findByRole("heading", { name: "Scheduled Days" })).not.toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });
});