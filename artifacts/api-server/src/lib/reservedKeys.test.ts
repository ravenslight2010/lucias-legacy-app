import { describe, expect, it } from "vitest";
import { dropReservedNames } from "./reservedKeys";

describe("dropReservedNames", () => {
  const parse = (body: string) => JSON.parse(body, dropReservedNames);

  it("drops reserved property names at any depth", () => {
    const out = parse('{"runValues":{"__proto__":{"a":1},"constructor":2,"prototype":3,"run-1":{"b":4}}}');
    expect(Object.keys(out.runValues)).toEqual(["run-1"]);
  });

  it("drops reserved IDs that would later be used as keys", () => {
    expect(parse('{"runId":"__proto__","runs":[{"id":"constructor","name":"constructor"}]}'))
      .toEqual({ runs: [{ name: "constructor" }] });
  });

  it("leaves ordinary bodies unchanged", () => {
    const body = { id: "run-1", runValues: { "run-1": { cases: 5, note: null } }, list: [1, "a"] };
    expect(parse(JSON.stringify(body))).toEqual(body);
  });
});
