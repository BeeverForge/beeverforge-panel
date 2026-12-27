// @vitest-environment node
// BeeverForge/beeverforge-panel#295: the Summary of docs/PARITY.md is counted from its area tables.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { areas, counted } from "./parity-summary.ts";

const HEAD = "| ID | Capability | Outcome | Note |\n|---|---|---|---|";
/** A document of the shape PARITY.md has, its Summary wrong. */
const doc = (a: string[], b: string[] = ["| B1 | b | same |  |"]) =>
  [
    "# Parity",
    "",
    "| outcome | meaning |\n|---|---|\n| `same` | it is here |",
    "",
    "## Summary",
    "",
    "| area | rows | same | changed | partial | missing | unclear |\n|---|---|---|---|---|---|---|\n| A. One | 9 | 9 | 0 | 0 | 0 | 0 |",
    "",
    "## Gaps",
    "",
    "## A. One",
    "",
    [HEAD, ...a].join("\n"),
    "",
    "### Not examined in area A",
    "",
    "## B. Two",
    "",
    [HEAD, ...b].join("\n"),
    "",
    "## The core's guard tests",
    "",
    "| Core test file | Outcome |\n|---|---|\n| test_a.py | same |",
    "",
  ].join("\n");
const table = (markdown: string) => /## Summary\n\n([\s\S]*?)\n\n/.exec(markdown)![1]!.split("\n").slice(2);

describe("docs/PARITY.md", () => {
  const markdown = readFileSync("docs/PARITY.md", "utf8");

  it("has the Summary its area tables come to", () => {
    expect(table(markdown), "run node scripts/parity-summary.ts --write").toEqual(table(counted(markdown)));
    expect(counted(markdown) === markdown, "run node scripts/parity-summary.ts --write").toBe(true);
  });

  it("has every numbered row counted", () => {
    // The rows as a plain search finds them, so that the reader above is not its own witness.
    const ids = [...markdown.matchAll(/^\| ([A-Z]\d+) \|/gm)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(300);
    expect(areas(markdown).flatMap((a) => a.rows.map((r) => r.id))).toEqual(ids);
  });
});

describe("the count", () => {
  it("is of each area's rows by outcome, and of all of them, and the guard tests are not in it", () => {
    const fresh = counted(doc(["| A1 | a | same |  |", "| A2 | a | changed |  |", "| A3 | a | partial |  |"], ["| B1 | b | missing |  |", "| B2 | b | unclear |  |"]));
    expect(table(fresh)).toEqual(["| A. One | 3 | 1 | 1 | 1 | 0 | 0 |", "| B. Two | 2 | 0 | 0 | 0 | 1 | 1 |", "| **All** | **5** | **1** | **1** | **1** | **1** | **1** |"]);
    expect(counted(fresh)).toBe(fresh);
  });

  it("reads past an escaped pipe, in the cell before the outcome or at the end of a row", () => {
    expect(table(counted(doc(["| A1 | `a \\| b` | changed | x \\| y |"])))[0]).toBe("| A. One | 1 | 0 | 1 | 0 | 0 | 0 |");
  });

  it("changes nothing but the Summary, whatever the line endings", () => {
    const before = doc(["| A1 | costs $& and $1 | same |  |"]);
    const rest = (m: string) => m.slice(m.indexOf("## Gaps"));
    expect(rest(counted(before))).toBe(rest(before));
    expect(counted(before.replaceAll("\n", "\r\n"))).toBe(counted(before).replaceAll("\n", "\r\n"));
  });

  it.each([
    ["an outcome it does not know", ["| A1 | a | done |  |"], /row A1 has the outcome "done"/],
    ["a pipe that splits a cell", ["| A1 | a | b | same |  |"], /row A1 has 5 cells/],
    ["the same row twice", ["| A1 | a | same |  |", "| A1 | b | same |  |"], /two rows are called A1/],
    ["another area's row", ["| B7 | a | same |  |"], /"B7" is not a row of area A\. One/],
    ["an area with no row", [], /no row was read in A\. One/],
  ])("refuses %s", (_name, rows, why) => {
    expect(() => counted(doc(rows))).toThrow(why);
  });
});
