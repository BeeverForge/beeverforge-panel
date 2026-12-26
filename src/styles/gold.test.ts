/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// DESIGN.md: gold marks a card that is moving and nothing else. These surfaces show no running
// card, so none of them may reach for the gold role tokens.
const surfaces = [
  "src/features/answer/answers.module.css",
  "src/features/costs/costs.module.css",
  "src/features/logs/log.module.css",
  "src/features/product/product.module.css",
];

describe("the gold means moving rule", () => {
  it.each(surfaces)("%s uses no gold", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/--run\b|--run-wash|--brand-gold/);
  });

  it("the board spends gold only on the columns whose cards are moving", () => {
    const css = readFileSync("src/features/board/board.module.css", "utf8");
    const uses = css.split("\n").filter((l) => /--run\b|--run-wash|--brand-gold/.test(l));
    expect(uses.map((l) => l.trim())).toEqual(["--tone: var(--run);"]);
  });

  it("the line page spends gold only on the current station and its mark", () => {
    const css = readFileSync("src/features/line/line.module.css", "utf8");
    const uses = css.split("\n").filter((l) => /--run\b|--run-wash/.test(l));
    expect(uses.map((l) => l.trim())).toEqual([
      "border-top: 4px solid var(--run);",
      "border-color: var(--run);",
      "background: var(--run);",
    ]);
  });
});
