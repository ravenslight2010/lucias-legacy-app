// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { DEFAULT_VALUES, type FormValues } from "../../../types";
import { Form } from "../../ui/form";
import { StepperField } from "../StepperField";

afterEach(cleanup);

function Harness({ changed, disabled = false }: {
  changed: (next: number, previous: number) => void; disabled?: boolean;
}) {
  const form = useForm<FormValues>({ defaultValues: { ...DEFAULT_VALUES, traysOnLine: 4 } });
  return <Form {...form}><StepperField control={form.control} name="traysOnLine"
    label="Trays" onManualChange={changed} disabled={disabled} /></Form>;
}

it("supports one correction per Enter or Space activation in both directions", async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  render(<Harness changed={changed} />);
  await user.tab();
  expect(document.activeElement).toBe(screen.getByTestId("btn-dec-traysOnLine"));
  await user.keyboard("{Enter}");
  await user.keyboard(" ");
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByTestId("btn-inc-traysOnLine"));
  await user.keyboard("{Enter}");
  await user.keyboard(" ");
  expect(changed.mock.calls).toEqual([[3, 4], [2, 3], [3, 2], [4, 3]]);
});

it("does not double a pointer click or activate disabled controls", async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  const view = render(<Harness changed={changed} />);
  await user.click(screen.getByTestId("btn-inc-traysOnLine"));
  expect(changed.mock.calls).toEqual([[5, 4]]);
  view.rerender(<Harness changed={changed} disabled />);
  await user.click(screen.getByTestId("btn-dec-traysOnLine"));
  expect(changed).toHaveBeenCalledTimes(1);
});
