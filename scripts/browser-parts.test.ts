// @vitest-environment node
// CI cuts the browser suite into parts, each on a runner of its own (BeeverForge/beeverforge-panel#485),
// and each part names the specs it runs. A spec no part names runs nowhere, and nothing turns red for
// it: every part passes, and `check` with them. So the parts' lists are held here to the specs there
// are, in the workflow as it is parsed.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import stage from "../playwright.stage.config";

interface Step {
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  name?: string;
  if?: string;
  strategy?: { "fail-fast"?: boolean; matrix?: { include?: { part: number; specs: string }[] } };
  needs?: string[];
  steps: Step[];
}

/** What runs the browser suite, on the stage (#22). */
const SUITE = /^node scripts\/ci-stage\.mjs\b/;
const runsASuite = (step: Step) => SUITE.test(step.run?.trim() ?? "");
const jobs = (parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")) as { jobs: Record<string, Job> }).jobs;
const browser = Object.entries(jobs).filter(([, job]) => job.steps.some(runsASuite));

/** Every browser spec of the repository, by its path. */
const specs = readdirSync(new URL("../e2e/", import.meta.url), { recursive: true, encoding: "utf8" })
  .map((path) => `e2e/${path.replaceAll("\\", "/")}`)
  .filter((path) => /\.(?:spec|test)\.[cm]?[jt]sx?$/.test(path));

// `check` is the one context the ruleset requires, so a job it does not wait for, or waits for and
// does not test, can fail on a pull request that merges. Its own command is run here, on results
// made up for it, with `test` read as the shell reads it: every clause has to hold.
describe("the required check", () => {
  const { needs, steps } = jobs.check!;
  const step = steps[0]!;
  const passes = (results: Record<string, string>) =>
    step.run!.split("&&").every((clause) => {
      const [, name, wanted] = /^test "\$(\w+)" = (\w+)$/.exec(clause.trim()) ?? [];
      const job = /^\$\{\{ needs\.(\w+)\.result \}\}$/.exec(step.env?.[name!] ?? "")?.[1];
      expect(job, `the clause tests one job's result: ${clause.trim()}`).toBeTruthy();
      return results[job!] === wanted;
    });
  const green = Object.fromEntries(needs!.map((job) => [job, "success"]));

  it("waits for every other job of the workflow", () => {
    expect([...needs!].sort()).toEqual(Object.keys(jobs).filter((name) => name !== "check").sort());
  });

  // Without it a failed job skips `check`, and a required check that was skipped does not hold a merge.
  it("runs whatever the jobs it waits for did", () => {
    expect(jobs.check!.if).toBe("${{ always() }}");
  });

  it("is green when every job is", () => {
    expect(passes(green)).toBe(true);
  });

  it.each(needs!.flatMap((job) => ["failure", "cancelled", "skipped"].map((result) => [job, result])))("is red when %s is %s", (job, result) => {
    expect(passes({ ...green, [job]: result })).toBe(false);
  });
});

// The suite is the specs of e2e/stage/ and no others (#21): one left anywhere else under e2e/ runs
// nowhere, and nothing turns red for it.
describe("the browser suite", () => {
  it("is every spec under e2e/, once", () => {
    expect([stage.testDir, stage.testIgnore, stage.testMatch]).toEqual(["e2e/stage", undefined, undefined]);
    expect(specs.length).toBeGreaterThan(0);
    expect(specs.filter((path) => !path.startsWith("e2e/stage/"))).toEqual([]);
  });
});

// The image is asked for its routing and headers by tests of its own, in Docker, which `npm test`
// leaves out: this step is the only thing that runs them.
describe("the image's own tests", () => {
  it("run once, in every run of the workflow", () => {
    const steps = Object.values(jobs).flatMap((job) => job.steps.map((step) => ({ job, step })));
    const runs = steps.filter(({ step }) => step.run?.trim() === "npm run test:image");
    expect(runs).toHaveLength(1);
    expect([runs[0]!.step.if, runs[0]!.job.if, runs[0]!.job.strategy]).toEqual([undefined, undefined, undefined]);
  });
});

describe("the browser suite's parts", () => {
  it("are `stage`'s, and `check` waits for them", () => {
    expect(browser.map(([name]) => name)).toEqual(["stage"]);
    expect(jobs.check!.needs).toContain("stage");
  });

  it.each(browser)("%s runs what each part names, and numbers the parts", (_name, job) => {
    expect(job.steps.filter(runsASuite).map((step) => step.run!.trim())).toEqual(["node scripts/ci-stage.mjs ${{ matrix.specs }}"]);
    const parts = job.strategy!.matrix!.include!;
    expect(parts.map(({ part }) => part)).toEqual(parts.map((_, i) => i + 1));
    expect(job.name).toBe("stage (${{ matrix.part }}/" + parts.length + ")");
  });

  // The whole path of each, as Playwright matches a part of one: `board.spec.ts` alone would run any
  // spec whose name ends so.
  it.each(browser)("%s names every spec in one part, once", (_name, job) => {
    const named = job.strategy!.matrix!.include!.map((part) => part.specs.split(/\s+/).filter(Boolean));
    expect(named.filter((part) => part.length === 0), "a part that names none would run them all").toEqual([]);
    expect(named.flat().sort()).toEqual(specs.filter((path) => path.startsWith("e2e/stage/")).sort());
  });

  it.each(browser)("%s lets every part finish, and keeps each one's failures under a name of its own", (_name, job) => {
    expect(job.strategy?.["fail-fast"]).toBe(false);
    const kept = job.steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(kept).toHaveLength(1);
    expect(kept[0]!.with?.name).toContain("${{ matrix.part }}");
  });

  // A step left to one part would be skipped, not failed, once that part is no longer listed.
  it.each(browser)("%s leaves no step to some of the parts", (_name, job) => {
    expect(job.steps.filter((step) => step.if?.includes("matrix.")).map((step) => step.name)).toEqual([]);
  });
});
