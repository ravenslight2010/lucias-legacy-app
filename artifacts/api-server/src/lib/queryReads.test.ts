import { describe, expect, it } from "vitest";
import { executeReadQueries } from "./queryReads";

describe("executeReadQueries", () => {
  it("runs reads sequentially when a transaction executor is requested", async () => {
    const order: string[] = [];
    const result = await executeReadQueries([
      async () => {
        order.push("first-start");
        await Promise.resolve();
        order.push("first-end");
        return "first";
      },
      async () => {
        order.push("second-start");
        await Promise.resolve();
        order.push("second-end");
        return "second";
      },
    ] as const, "sequential");

    expect(result).toEqual(["first", "second"]);
    expect(order).toEqual(["first-start", "first-end", "second-start", "second-end"]);
  });

  it("runs independent reads in parallel by default", async () => {
    const order: string[] = [];
    const result = await executeReadQueries([
      async () => {
        order.push("first-start");
        await Promise.resolve();
        order.push("first-end");
        return 1;
      },
      async () => {
        order.push("second-start");
        await Promise.resolve();
        order.push("second-end");
        return 2;
      },
    ] as const);

    expect(result).toEqual([1, 2]);
    expect(order).toEqual(["first-start", "second-start", "first-end", "second-end"]);
  });
});
