---
name: v1-fast-check-invariants
description: Use when adding, reviewing, or debugging fast-check properties in the V1 live-calc package.
---

# V1 fast-check invariants

Use this guide for property tests in `lib/live-calc`. It is specific to this V1
package and its Vitest/fast-check setup; it is not a general fuzzing or browser
testing guide.

## Design the property

1. Start with the behavior the function promises. Write the invariant in plain
   language before choosing generated inputs.
2. Generate values from the valid domain. Use bounded arbitraries and compose
   dependent values with `chain`/`map` or tuples rather than generating
   unrelated values and filtering most of them away.
3. Assert a meaningful result, not only that the function does not throw. Prefer
   a contract relation, phase/order/bounds invariant, or an independently
   calculated expectation. Avoid restating the implementation in the expected
   value.
4. Keep fixed edge cases as example tests when they are clearer than generated
   data. A property test complements those examples; it does not replace them.

## V1 example: case due intervals

`lib/live-calc/src/autoTrackEngine.test.ts` generates a positive period, a
scheduled deadline, an elapsed interval count, and an in-period remainder. It
checks that the due count matches the generated elapsed intervals, the next
deadline is strictly after `now`, and advancing preserves the original period
phase. A separate property checks that a time before the deadline causes no
advance. Invalid deadlines and zero periods stay explicit examples because
those cases document the fallback contract directly.

Use the same pattern only when it matches the function's contract: derive a
valid input shape, then assert what must remain true across that shape. Do not
copy this timing example into unrelated properties.

## Evaluate failures

When fast-check finds a counterexample, inspect its shrunk values and replay
details. First decide whether the input is in the documented domain and whether
the property matches the promised behavior. A failure can expose a code defect,
an over-broad generator, or an unresolved contract boundary; do not weaken the
invariant just to make the test pass.

## Focused verification

Run the existing property-test file:

```sh
bash scripts/src/run-project-pnpm.sh \
  --filter @workspace/live-calc exec vitest run src/autoTrackEngine.test.ts
```

Run the complete package suite when changing its behavior or shared test setup:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/live-calc test
```

This guide was written for this V1 package after review of the public upstream
[`property-based-testing` skill](https://github.com/ravenslight2010/Production-run-calculator/blob/main/.agents/skills/property-based-testing/SKILL.md).
It is an original, narrowed guide; the upstream skill is not installed or
enabled here.
