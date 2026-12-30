// BeeverForge/beeverforge-panel#364. Each feature the contract says a deployment may leave out is asked for by some
// page, and nothing is asked for that the contract does not have: a key misspelled would be offered for good, and one a
// later core adds would be drawn all the same, with nobody told.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import vocabulary from "../contract/vocabulary.json";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => join("src", path).replaceAll("\\", "/"))
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.|\/(testing|generated)\//.test(path))
  .map((path) => ({ path, text: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*/g, "") }));

describe("what a deployment may leave out", () => {
  it("is asked for by the contract's keys, each of them somewhere", () => {
    const asked = new Set(sources.flatMap(({ text }) => [...text.matchAll(/\boffers\("([^"]*)"\)/g)].map(([, key]) => key)));
    expect([...asked].sort()).toEqual(vocabulary.not_offered.map(({ key }) => key).sort());
  });

  it("is read from the server's answer in one place, and never spelled otherwise than as a word", () => {
    expect(sources.filter(({ text }) => /\bshell_remedy\b(?!")|who\?*\.not_offered/.test(text)).map(({ path }) => path)).toEqual(["src/api/offers.ts"]);
    expect(sources.flatMap(({ path, text }) => [...text.matchAll(/\boffers\((?!")[^)]*\)/g)].map(([call]) => `${path}: ${call}`))).toEqual([]);
  });
});
