// @vitest-environment node
// CI cuts the browser suite into parts, each on a runner of its own (BeeverForge/beeverforge-panel#485).
// A part the matrix does not list runs nowhere, and nothing turns red for it: Playwright is asked for
// the parts there are, each passes, and `check` with them. So the parts listed are held here to the
// number the suite is cut into, in the workflow as it is parsed.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}
interface Job {
  strategy?: { "fail-fast"?: boolean; matrix?: { part?: number[] } };
  needs?: string[];
  steps: Step[];
}

const SUITE = "node scripts/ci-e2e.mjs";
const jobs = (parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")) as { jobs: Record<string, Job> }).jobs;
const browser = Object.entries(jobs).filter(([, job]) => job.steps.some((step) => step.run?.includes(SUITE)));

describe("the browser suite's parts", () => {
  it("are e2e's and image's, and `check` waits for both", () => {
    expect(browser.map(([name]) => name)).toEqual(["e2e", "image"]);
    expect(jobs.check!.needs).toEqual(expect.arrayContaining(["e2e", "image"]));
  });

  it.each(browser)("%s runs every part the suite is cut into, once each", (_name, job) => {
    const runs = job.steps.filter((step) => step.run?.includes(SUITE));
    expect(runs).toHaveLength(1);
    const cut = /^node scripts\/ci-e2e\.mjs --shard=\$\{\{ matrix\.part \}\}\/(\d+)$/.exec(runs[0]!.run!.trim());
    expect(cut, `the step runs one part of a stated number: ${runs[0]!.run}`).not.toBeNull();
    expect(job.strategy?.matrix?.part).toEqual(Array.from({ length: Number(cut![1]) }, (_, i) => i + 1));
  });

  it.each(browser)("%s lets every part finish, and keeps each one's failures under a name of its own", (_name, job) => {
    expect(job.strategy?.["fail-fast"]).toBe(false);
    const kept = job.steps.filter((step) => step.uses?.startsWith("actions/upload-artifact@"));
    expect(kept).toHaveLength(1);
    expect(kept[0]!.with?.name).toContain("${{ matrix.part }}");
  });

  // A step left to one part is skipped, not failed, when that part is no longer listed.
  it.each(browser)("%s leaves a step to one part only if that part is listed", (_name, job) => {
    for (const step of job.steps) {
      for (const [, part] of (step.if ?? "").matchAll(/matrix\.part == (\d+)/g)) expect(job.strategy?.matrix?.part, step.name).toContain(Number(part));
    }
  });
});
