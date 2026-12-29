// @vitest-environment node
// BeeverForge/beeverforge-panel#7: the words the server owns are read from the server. The panel's
// copies had drifted before; this fails on the next one, against the contract's own lists.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scan, type Vocabulary } from "./server-words.ts";

const vocabulary = JSON.parse(readFileSync("contract/vocabulary.json", "utf8")) as Vocabulary;

/** Everything the panel ships: not its tests, their helpers, or the types generated from the contract. */
const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((path) => `src/${path.replaceAll("\\", "/")}`)
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !/^src\/(testing|api\/generated)\//.test(path));

const found = (source: string) => scan("example.tsx", source, vocabulary).map((f) => f.what);

describe("the panel's source", () => {
  it("is what the guard reads", () => {
    expect(sources).toContain("src/live/pipeline.ts");
    expect(sources).toContain("src/features/floor/Cabinet.tsx");
  });

  it("spells no list, sentence or brand the core owns", () => {
    const copies = sources.flatMap((path) => scan(path, readFileSync(path, "utf8"), vocabulary).map((f) => `${path}:${f.line} ${f.what}`));
    expect(copies).toEqual([]);
  });
});

describe("the guard", () => {
  it.each([
    ["a list of rows", `const S = [{ key: "preparing", label: "Prep" }, { key: "reviewing", label: "Review" }];`, "stations: preparing, reviewing"],
    ["a set", `const SHIPPED = new Set(["merged", "done"]);`, "states: merged, done"],
    ["a map by key", `const L = { rate_limit: "Waiting", wedged: "Frozen" };`, "needs: rate_limit, wedged"],
    ["a map to keys", `const M = { first: "deploying", last: "deploy_failed" };`, "deploy outcomes: deploying, deploy_failed"],
    ["a union", `type Answer = "merge" | "discard";`, "merge-gate answers: merge, discard"],
    ["the arms by name", `const ARM = { injected: { label: "with" }, off: { label: "without" } };`, "knowledge-map arms: injected, off"],
    ["the order of the controls", `const c = ["off", "unavailable"].find((k) => st[k]);`, "knowledge-map arms: off, unavailable"],
    ["a type's names", `interface Hints { backlog: string; needs_action: string }`, "board stages: backlog, needs_action"],
    ["a chain of comparisons", `const ok = state === "merged" || (state === "done" && !x);`, "states: merged, done"],
    ["a chain of refusals", `if (state !== "paused" && state !== "on_hold") go();`, "attention states: paused, on_hold"],
    ["cases that share a body", `switch (s) { case "merged": case "done": return true; default: return false; }`, "states: merged, done"],
  ])("refuses %s", (_name, source, said) => {
    expect(found(source).join("\n")).toContain(said);
  });

  it.each([
    ["in a string", `const hint = "Cards nobody has queued yet";`],
    ["in other case, inside a longer one", `const t = \`note: the factory is working on it (\${n})\`;`],
    ["in a screen's text", `const A = () => <p>Waiting for your production approval</p>;`],
  ])("refuses a published sentence %s", (_name, source) => {
    expect(found(source).join("\n")).toContain("copies the core's sentence");
  });

  it("refuses the brand, which the server says", () => {
    expect(found(`const BRAND = "BeeverForge";`)).toEqual(["spells the brand, which the server says"]);
  });

  it.each([
    ["one key compared", `if (kind === "decision") ask();`],
    ["a key beside something else", `const p = kind === "rate_limit" || busy;`],
    ["a switch that does something for each", `switch (kind) { case "decision": a(); break; case "wedged": b(); break; }`],
    ["one comparison after another", `if (k === "decision") a(); else if (k === "wedged") b();`],
    ["the panel's own words", `type Link = "connecting" | "live"; const t = { tier: "primary", tone: "alarm" };`],
    ["a word or two of ordinary English", `const A = () => <a href="/">Pull request</a>;`],
  ])("allows %s", (_name, source) => {
    expect(found(source)).toEqual([]);
  });

  it("holds the panel to a list the core grows", () => {
    const grown = { ...vocabulary, needs: [...vocabulary.needs, { key: "quota" }, { key: "outage" }] };
    expect(scan("example.ts", `const k = ["quota", "outage"];`, grown)).toHaveLength(1);
  });
});
