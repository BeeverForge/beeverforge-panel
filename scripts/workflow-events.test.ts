// @vitest-environment node
// Every event a workflow here triggers on is one GitHub runs in this repository (#353).
//
// THIS REPOSITORY IS PUBLIC, AND HAS NO ACTIONS EVENT POLICY. GitHub blocks `pull_request_target`
// in a public repository unless such a policy allows it, and a run it blocks ends in
// `startup_failure` before any job exists: no log and no annotation the API returns. The trigger
// `opus-semantic-review.yml` had for a draft made ready never started from 2026-12-11 on, so no
// draft made ready was reviewed until its next push or a review started by hand. The core met the
// same block in BeeverForge/beeverforge-oss#1207.
//
// A draft made ready is a `CI` run now, which the review follows through `workflow_run`.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const WORKFLOWS = new URL("../.github/workflows/", import.meta.url);
const files = readdirSync(WORKFLOWS).filter((name) => /\.ya?ml$/.test(name)).sort();

/** Events GitHub does not run in a public repository unless an Actions event policy allows them. */
const BLOCKED_IN_A_PUBLIC_REPOSITORY = new Set(["pull_request_target"]);

type Loaded = Record<string, unknown>;

function load(text: string): Loaded {
  return (parse(text) ?? {}) as Loaded;
}

function read(name: string): Loaded {
  return load(readFileSync(new URL(name, WORKFLOWS), "utf8"));
}

/** What `on:` says, under the key YAML 1.2 reads, or the `true` YAML 1.1 reads for a bare `on`. */
function trigger(workflow: Loaded): unknown {
  return workflow.on ?? (workflow as Record<string, unknown>)["true"];
}

/** The events a workflow triggers on, in each form `on:` may take: one name, a list, a mapping. */
function events(workflow: Loaded): Set<string> {
  const on = trigger(workflow);
  if (typeof on === "string") return new Set([on]);
  if (Array.isArray(on)) return new Set(on.map(String));
  if (on && typeof on === "object") return new Set(Object.keys(on));
  return new Set();
}

function blocked(workflow: Loaded): string[] {
  return [...events(workflow)].filter((event) => BLOCKED_IN_A_PUBLIC_REPOSITORY.has(event));
}

describe("the events the workflows trigger on", () => {
  it("are read in every form `on:` may take", () => {
    expect(events(load("on: pull_request_target\njobs: {}\n"))).toEqual(new Set(["pull_request_target"]));
    expect(events(load("on: [push, pull_request_target]\njobs: {}\n"))).toEqual(new Set(["push", "pull_request_target"]));
    expect(events(load("on:\n  pull_request_target:\n    types: [closed]\n  schedule:\n    - cron: '0 1 * * *'\njobs: {}\n")))
      .toEqual(new Set(["pull_request_target", "schedule"]));
    expect(events({ true: { push: { branches: ["main"] } } })).toEqual(new Set(["push"]));
  });

  it("refuse the trigger #353 found blocked, and nothing else", () => {
    expect(blocked(load("on:\n  pull_request_target:\n    types: [ready_for_review]\njobs: {}\n"))).toEqual(["pull_request_target"]);
    expect(blocked(load("on:\n  pull_request:\n    types: [ready_for_review]\njobs: {}\n"))).toEqual([]);
  });

  it("are found in the repository's workflows", () => {
    expect(files).toEqual(expect.arrayContaining(["ci.yml", "opus-semantic-review.yml"]));
  });

  it.each(files)("of %s are all ones GitHub runs in a public repository", (name) => {
    expect(blocked(read(name))).toEqual([]);
  });
});

describe("a draft made ready for review", () => {
  const ci = read("ci.yml");
  const review = read("opus-semantic-review.yml");

  it("starts a CI run, and a pull request's other changes still do", () => {
    const on = trigger(ci) as { pull_request?: { types?: string[] } };
    expect(on.pull_request?.types).toEqual(expect.arrayContaining(["opened", "synchronize", "reopened", "ready_for_review"]));
  });

  it("is reviewed when that CI run ends, as any other run of CI is", () => {
    const on = trigger(review) as { workflow_run?: { workflows?: string[]; types?: string[] } };
    expect(on.workflow_run?.workflows).toEqual([ci.name]);
    expect(on.workflow_run?.types).toEqual(["completed"]);
  });

  it("is not reviewed from a CI run that was cancelled, which another run of the same head replaced", () => {
    const jobs = review.jobs as Record<string, { if?: string }>;
    const condition = (jobs.target?.if ?? "").replace(/\s+/g, " ");
    expect(condition).toContain("github.event.workflow_run.conclusion != 'cancelled'");
  });
});
