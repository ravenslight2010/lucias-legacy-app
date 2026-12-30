import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FormProvider, useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import type { FormValues } from "../types";
import { LineTransitSettings } from "./LineTransitSettings";

const savedValues = {
  freezerTime: 30,
  preTunnelMin: 6,
  pressOvenMin: 4,
  frontlineMin: 2,
  postTunnelMin: 3,
} as FormValues;

function Harness({ isCrust }: { isCrust: boolean }) {
  const form = useForm<FormValues>({ defaultValues: savedValues });
  const pressOvenMin = form.watch("pressOvenMin");
  const preTunnelMin = form.watch("preTunnelMin");

  return (
    <FormProvider {...form}>
      <LineTransitSettings form={form} values={savedValues} isCrust={isCrust} />
      <output data-testid="saved-timing">
        {String(pressOvenMin)}:{String(preTunnelMin)}
      </output>
    </FormProvider>
  );
}

function EditableHarness() {
  const form = useForm<FormValues>({
    defaultValues: {
      freezerTime: 30,
      preTunnelMin: 2.5,
      postTunnelMin: 0,
    } as FormValues,
  });
  const values = form.watch();
  const pressOvenMin = form.watch("pressOvenMin");
  const frontlineMin = form.watch("frontlineMin");

  return (
    <FormProvider {...form}>
      <LineTransitSettings form={form} values={values} />
      <output data-testid="editable-timing">
        {String(pressOvenMin)}:{String(frontlineMin)}:{String(form.watch("preTunnelMin"))}
      </output>
    </FormProvider>
  );
}

describe("LineTransitSettings", () => {
  it("bypasses Press/Oven and preserves its saved value while editing Frontline", () => {
    const view = render(<Harness isCrust />);

    expect(screen.queryByLabelText("Press / Oven transit (min)")).toBeNull();
    expect(screen.getByLabelText("Frontline transit (min)")).toBeTruthy();
    expect(screen.getByTestId("crust-press-oven-bypass").textContent)
      .toContain("Premade crust runs start at Frontline");
    expect(screen.getByTestId("line-transit-total").textContent)
      .toContain("Press / Oven bypassed");

    fireEvent.change(screen.getByLabelText("Frontline transit (min)"), {
      target: { value: "2.3" },
    });
    expect(screen.getByTestId("saved-timing").textContent).toBe("4:2.3");

    view.rerender(<Harness isCrust={false} />);
    expect((screen.getByLabelText("Press / Oven transit (min)") as HTMLInputElement).value).toBe("4");
  });

  it("keeps both operator-entered times when splitting an unassigned legacy duration", async () => {
    const user = userEvent.setup();
    const view = render(<EditableHarness />);

    const queries = within(view.container);
    const pressOven = queries.getByLabelText("Press / Oven transit (min)");
    const frontline = queries.getByLabelText("Frontline transit (min)");
    await user.clear(pressOven);
    await user.type(pressOven, "0.1");
    await user.clear(frontline);
    await user.type(frontline, "0.1");
    await user.tab();

    expect((pressOven as HTMLInputElement).value).toBe("0.1");
    expect((frontline as HTMLInputElement).value).toBe("0.1");
    expect(queries.getByTestId("editable-timing").textContent).toBe("0.1:0.1:0.2");
  });
});
