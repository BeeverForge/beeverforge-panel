// What a speed budget holds of five runs (`e2e/stopwatch.ts`). THE FIGURES ARE CI'S OWN, of 29 and 30 December
// 2026, over versions of the panel that hardly differ: the middle of five turned `main` red once with nothing
// slower in the panel, and a red `main` stops the night's release.
import { describe, expect, it } from "vitest";
import { best, BUDGET, figures, median } from "../e2e/stopwatch.ts";

/** Returns to the product room, in milliseconds. */
const FASTEST = [436, 495, 502, 566, 737];
const SLOW = [
  [722, 991, 1037, 1070, 1100], // the one that turned `main` red
  [630, 973, 988, 1311, 1556],
  [740, 825, 962, 992, 1278],
  [815, 913, 947, 967, 1532], // the slowest best of 33 runs
];
/** The view "For you" as it opens, on the slowest runner for it. */
const PRESS = [21, 31, 85, 99, 156];

const slower = (runs: number[], by: number) => runs.map((ms) => ms + by);

describe("the best of five", () => {
  it("is in its budget on every slow runner measured, where the middle was not", () => {
    expect(SLOW.map(best)).toEqual([722, 630, 740, 815]);
    for (const runs of SLOW) expect(best(runs)).toBeLessThan(BUDGET.back);
    expect(best(PRESS)).toBeLessThan(BUDGET.action);
    expect(median(SLOW[0]!)).toBeGreaterThan(BUDGET.back);
  });

  it("is over its budget once the panel itself is slower, on the fastest runner too", () => {
    expect(best(slower(FASTEST, 600))).toBeGreaterThan(BUDGET.back);
    for (const runs of SLOW) expect(best(slower(runs, 400))).toBeGreaterThan(BUDGET.back);
    expect(best(slower(PRESS, 100))).toBeGreaterThan(BUDGET.action);
  });

  it("is told with the middle and all five, in order", () => {
    expect(figures("a return", [1037, 722, 1100, 991, 1070], BUDGET.back)).toBe(
      "a return: 722 ms at best, 1037 in the middle of 722, 991, 1037, 1070, 1100; the budget is 1000 ms",
    );
  });
});
