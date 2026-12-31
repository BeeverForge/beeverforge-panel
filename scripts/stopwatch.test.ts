// What a speed budget holds of five runs (`e2e/stopwatch.ts`). THE FIGURES ARE CI'S OWN, of 29 and 30 December
// 2026, over versions of the panel that hardly differ: the middle of five turned `main` red once with nothing
// slower in the panel, and a red `main` stops the night's release.
import { describe, expect, it } from "vitest";
import { BUDGET, figures, over } from "../e2e/stopwatch.ts";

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

describe("a budget", () => {
  it("is kept on every slow runner measured, the one whose middle run was over it too", () => {
    for (const runs of SLOW) expect(over("a return", runs, BUDGET.back)).toBe("");
    expect(over("a view opens", PRESS, BUDGET.action)).toBe("");
  });

  it("is broken once the panel itself is slower, on the fastest runner too", () => {
    expect(over("a return", slower(FASTEST, 600), BUDGET.back)).not.toBe("");
    for (const runs of SLOW) expect(over("a return", slower(runs, 400), BUDGET.back)).not.toBe("");
    expect(over("a view opens", slower(PRESS, 100), BUDGET.action)).not.toBe("");
  });

  it("is broken by a best run that only meets it", () => {
    expect(over("a return", [1000, 1200], BUDGET.back)).not.toBe("");
    expect(over("a return", [999, 1200], BUDGET.back)).toBe("");
  });

  it("is told with the best, the middle and all five, in order, in the log and when it is broken", () => {
    const told = "a return: 1022 ms at best, 1337 in the middle of 1022, 1291, 1337, 1370, 1400; the budget is 1000 ms";
    const runs = [1337, 1022, 1400, 1291, 1370];
    expect(figures("a return", runs, BUDGET.back)).toBe(told);
    expect(over("a return", runs, BUDGET.back)).toBe(told);
  });
});
