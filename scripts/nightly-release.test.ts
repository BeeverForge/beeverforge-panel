// @vitest-environment node
// The nightly release's decisions (BeeverForge/beeverforge-panel#217). Each is asked here with
// GitHub and git replaced by a script of answers; the workflow is read, parsed, and held to the
// names the script uses.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import {
  BY_HAND,
  COMMANDS,
  CRONS,
  ENVIRONMENT,
  EXPECTED,
  FREEZE,
  MANAGERS,
  MOVED,
  Moved,
  OWN_TOKEN,
  PLAN_JOB,
  PLAN_STEP,
  REVIEW,
  REVIEW_APPS,
  SCOPE,
  Stop,
  TRIGGER_VARIABLE,
  WORKFLOW_FILE,
  again,
  bodyOf,
  byTheTrigger,
  checks,
  ciGreen,
  commandWith,
  declare,
  due,
  frozen,
  go,
  lastFinal,
  main,
  merge,
  mergedCommits,
  merges,
  missed,
  nextDevelopment,
  nightOf,
  open,
  ownPullRequest,
  ownReport,
  plan,
  published,
  rerunGo,
  tonight,
  unlessFrozen,
  verdict,
  waitGreen,
  wentPast,
  type CheckRun,
  type Commit,
  type Run,
} from "./nightly-release.ts";

const REPO = "acme/panel";

/** A `run` that answers each command by the first rule its words start with or match, and keeps
 *  every command it was asked. A command no rule answers fails the test. */
function scripted(rules: [string | RegExp, string | Error | ((command: string[]) => string)][]) {
  const calls: string[][] = [];
  const run: Run = (command) => {
    calls.push(command);
    const line = command.join(" ");
    for (const [match, answer] of rules) {
      if (typeof match === "string" ? line.startsWith(match) : match.test(line)) {
        if (answer instanceof Error) throw answer;
        return typeof answer === "function" ? answer(command) : answer;
      }
    }
    throw new Error(`no answer for: ${line}`);
  };
  return { run, calls, lines: () => calls.map((command) => command.join(" ")) };
}

const at = (iso: string) => new Date(iso);
const json = (value: unknown) => JSON.stringify(value);

/** The tag rulesets as GitHub lists them. `null`: `release freeze` is not among them. */
const rulesets = (enforcement: string | null, name = FREEZE) =>
  json([
    ...(enforcement === null ? [] : [{ name, target: "tag", enforcement }]),
    { name: "release tag creation", target: "tag", enforcement: "active" },
    { name: "release tags are frozen", target: "tag", enforcement: "active" },
  ]);
const RULESETS = `gh api repos/${REPO}/rulesets?targets=tag&per_page=100`;
const thawed: [string, string] = [RULESETS, rulesets("disabled")];

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});
function folder(): string {
  const made = mkdtempSync(join(tmpdir(), "panel-nightly-"));
  folders.push(made);
  return made;
}

/** A package and its lockfile, written as npm writes them. */
function packageAt(root: string, version: string) {
  const pkg = { name: "beeverforge-panel", private: true, version, scripts: { test: "vitest run" }, dependencies: { react: "^19.0.0" } };
  const lock = { name: "beeverforge-panel", version, lockfileVersion: 3, requires: true, packages: { "": { name: "beeverforge-panel", version, dependencies: { react: "^19.0.0" } }, "node_modules/react": { version: "19.0.0" } } };
  writeFileSync(join(root, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
  writeFileSync(join(root, "package-lock.json"), `${JSON.stringify(lock, null, 2)}\n`);
}

// ── the night ────────────────────────────────────────────────────────────────────────────────────

describe("the night", () => {
  it.each([
    ["summer, after 02:00", "2026-07-10T01:30:00Z", "2026-07-10T01:00:00Z"],
    ["summer, before 02:00", "2026-07-10T00:30:00Z", "2026-07-09T01:00:00Z"],
    ["winter, after 02:00", "2026-01-10T02:30:00Z", "2026-01-10T02:00:00Z"],
    ["winter, before 02:00", "2026-01-10T01:59:59Z", "2026-01-09T02:00:00Z"],
    ["the morning the clocks go forward, at 02:00", "2026-03-29T01:00:00Z", "2026-03-29T01:00:00Z"],
    ["the morning the clocks go forward, before", "2026-03-29T00:59:00Z", "2026-03-28T02:00:00Z"],
    ["the morning the clocks go back, in the hour that repeats", "2026-10-25T01:30:00Z", "2026-10-24T01:00:00Z"],
    ["the morning the clocks go back, at 02:00", "2026-10-25T02:00:00Z", "2026-10-25T02:00:00Z"],
    ["new year's night", "2027-01-01T01:00:00Z", "2026-12-31T02:00:00Z"],
  ])("starts at 02:00 in Lisbon: %s", (_, now, night) => {
    expect(nightOf(at(now)).toISOString()).toBe(at(night).toISOString());
  });

  it("is taken by the first run of the cron line after 02:00 in Lisbon, in winter and in summer", () => {
    const [cron] = CRONS;
    const hours = /^17 (\d+)-(\d+) \* \* \*$/.exec(cron!)!;
    for (const day of ["2026-01-15", "2026-07-15", "2026-03-29", "2026-10-25"]) {
      const runs = Array.from({ length: +hours[2]! - +hours[1]! + 1 }, (_, i) => at(`${day}T${String(+hours[1]! + i).padStart(2, "0")}:17:00Z`));
      const first = runs.find((run) => due(cron!, run, []) && nightOf(run).toISOString().startsWith(day));
      expect(first, day).toBeDefined();
      // within the night's first hour and a quarter, and the cron line asks again eight times
      expect(first!.getTime() - nightOf(first!).getTime()).toBeLessThanOrEqual(77 * 60_000);
    }
  });

  it("lets through the first run of a night and stops every later one", () => {
    const [cron] = CRONS;
    expect(due(cron!, at("2026-07-10T01:17:00Z"), [])).toBe(true);
    expect(due(cron!, at("2026-07-10T02:17:00Z"), [at("2026-07-10T01:17:00Z")])).toBe(false);
    // the night before's run does not take tonight
    expect(due(cron!, at("2026-07-10T01:17:00Z"), [at("2026-07-09T01:17:00Z")])).toBe(true);
  });

  it("refuses a cron line it does not know, which says the two changed apart", () => {
    expect(() => due("0 2 * * *", at("2026-07-10T01:17:00Z"), [])).toThrow(Stop);
    expect(() => due("0 2 * * *", at("2026-07-10T01:17:00Z"), [])).toThrow(/CRONS/);
  });

  it("names the night before when no run went past `due` in it", () => {
    expect(missed(at("2026-07-10T01:17:00Z"), [])).toBe("2026-07-09");
    expect(missed(at("2026-07-10T01:17:00Z"), [at("2026-07-09T03:17:00Z")])).toBeNull();
    expect(verdict(CRONS[0]!, at("2026-07-10T01:17:00Z"), [])).toBe("due=true\nmissed=2026-07-09\n");
    expect(verdict(CRONS[0]!, at("2026-07-10T02:17:00Z"), [at("2026-07-10T01:17:00Z")])).toBe("due=false\nmissed=\n");
  });

  it("counts a run that went past `due` in any attempt, and not one that stopped there or this one", () => {
    const step = (status: string, conclusion: string | null) => ({ jobs: [{ name: PLAN_JOB, steps: [{ name: PLAN_STEP, status, conclusion }] }] });
    const { run, lines } = scripted([
      [`gh api repos/${REPO}/actions/workflows/${WORKFLOW_FILE}/runs`, json({ workflow_runs: [1, 2, 3, 4].map((id) => ({ id, created_at: `2026-07-10T0${id}:17:00Z` })) })],
      [`gh api repos/${REPO}/actions/runs/1/jobs`, json(step("completed", "success"))],
      [`gh api repos/${REPO}/actions/runs/2/jobs`, json(step("completed", "skipped"))],
      [`gh api repos/${REPO}/actions/runs/3/jobs`, json(step("in_progress", null))],
    ]);
    const found = wentPast(at("2026-07-09T01:00:00Z"), 4, { repo: REPO, run });
    expect(found.map((date) => date.toISOString())).toEqual(["2026-07-10T01:17:00.000Z", "2026-07-10T03:17:00.000Z"]);
    expect(lines()[0]).toContain("created=%3E%3D2026-07-09T01:00:00Z");
    expect(lines().some((line) => line.includes("/runs/4/"))).toBe(false);
  });
});

// ── the go ───────────────────────────────────────────────────────────────────────────────────────

/** The environment `release-by-hand` as GitHub describes it, with these required reviewers. */
const environment = (reviewers: { type: string; reviewer: Record<string, string> }[]) =>
  json({ protection_rules: [{ type: "branch_policy" }, ...(reviewers.length ? [{ type: "required_reviewers", reviewers }] : [])] });
const team = { type: "Team", reviewer: { slug: MANAGERS } };

describe("the go", () => {
  it("is the night's own for the first attempt of a scheduled run, which asks nothing", () => {
    const { run, calls } = scripted([]);
    expect(go("schedule", 1, "somebody", { repo: REPO, run })).toEqual({ go: ENVIRONMENT, started: "by itself" });
    expect(calls).toEqual([]);
  });

  it("is an admin's start, by hand or a night started again", () => {
    const { run } = scripted([[`gh api repos/${REPO}/collaborators/ana/permission`, json({ permission: "admin" })]]);
    expect(go("workflow_dispatch", 1, "ana", { repo: REPO, run }).go).toBe(ENVIRONMENT);
    expect(go("schedule", 2, "ana", { repo: REPO, run }).go).toBe(ENVIRONMENT);
  });

  it("waits for the release managers when anybody else starts it", () => {
    const { run } = scripted([
      ["gh api repos/acme/panel/collaborators/bo/permission", json({ permission: "write" })],
      [`gh api repos/${REPO}/environments/${BY_HAND}`, environment([team])],
    ]);
    expect(go("workflow_dispatch", 1, "bo", { repo: REPO, run })).toEqual({ go: BY_HAND, started: expect.stringContaining("a release manager lets it through") });
  });

  it("is not an admin's when the role cannot be read", () => {
    const { run } = scripted([
      ["gh api repos/acme/panel/collaborators/bo/permission", new Stop("404")],
      [`gh api repos/${REPO}/environments/${BY_HAND}`, environment([team])],
    ]);
    expect(go("workflow_dispatch", 1, "bo", { repo: REPO, run }).go).toBe(BY_HAND);
  });

  it.each([
    ["could not be read", new Stop("404 Not Found")],
    ["asks nobody", environment([])],
    ["asks Team release-managers, User bo", environment([team, { type: "User", reviewer: { login: "bo" } }])],
    ["asks Team everyone", environment([{ type: "Team", reviewer: { slug: "everyone" } }])],
  ])("stops when that environment %s, before any job names it", (said, answer) => {
    const { run } = scripted([
      ["gh api repos/acme/panel/collaborators/bo/permission", json({ permission: "write" })],
      [`gh api repos/${REPO}/environments/${BY_HAND}`, answer],
    ]);
    expect(() => go("workflow_dispatch", 1, "bo", { repo: REPO, run })).toThrow(Stop);
    expect(() => go("workflow_dispatch", 1, "bo", { repo: REPO, run })).toThrow(said);
  });
});

describe("an attempt that re-runs some of the jobs", () => {
  it("has the go its own attempt decided, which asks nothing", () => {
    const { run, calls } = scripted([]);
    expect(rerunGo(1, 1, "anybody", { repo: REPO, run })).toContain("decided its own go");
    expect(rerunGo(3, 3, "anybody", { repo: REPO, run })).toContain("attempt 3");
    expect(calls).toEqual([]);
  });

  it("goes on for an admin, whose start is a go", () => {
    const { run } = scripted([[`gh api repos/${REPO}/collaborators/ana/permission`, json({ permission: "admin" })]]);
    expect(rerunGo(2, 1, "ana", { repo: REPO, run })).toContain("ana, an admin");
  });

  it.each([
    ["a writer", json({ permission: "write" })],
    ["somebody whose role cannot be read", new Stop("404")],
  ])("stops for %s, and says to re-run every job so a release manager is asked", (_, answer) => {
    const { run } = scripted([[`gh api repos/${REPO}/collaborators/bo/permission`, answer]]);
    expect(() => rerunGo(2, 1, "bo", { repo: REPO, run })).toThrow(Stop);
    expect(() => rerunGo(2, 1, "bo", { repo: REPO, run })).toThrow(/decided in attempt 1.*Re-run all jobs instead/);
  });

  it("is no go when the plan said no attempt", () => {
    const { run } = scripted([[`gh api repos/${REPO}/collaborators/bo/permission`, json({ permission: "write" })]]);
    expect(() => rerunGo(1, Number(""), "bo", { repo: REPO, run })).toThrow(/attempt none/);
  });
});

// ── the night's trigger ──────────────────────────────────────────────────────────────────────────

describe("the night's trigger", () => {
  const NIGHT = "beeverforge-night";
  /** 02:05 in Lisbon, when the function dispatches: 02:05 UTC in winter, in the night of 2026-12-13. */
  const DISPATCHED = "2026-12-13T02:05:00Z";
  /** A run of the night before, at the hour GitHub's scheduler started one. */
  const before = { id: 7, created: "2026-12-12T16:26:00Z", event: "schedule" };

  /** GitHub as `due` reads it: this run, 9, created at `created`, and the workflow's other runs,
   *  each with when it was created, what started it, and whether its plan step ran. */
  const github = (created: string, others: { id: number; created: string; event: string; planned: boolean }[]) =>
    scripted([
      [new RegExp(`^gh api repos/${REPO}/actions/runs/9$`), json({ id: 9, created_at: created })],
      [
        `gh api repos/${REPO}/actions/workflows/${WORKFLOW_FILE}/runs`,
        json({ workflow_runs: [{ id: 9, created_at: created }, ...others.map((other) => ({ id: other.id, event: other.event, created_at: other.created }))] }),
      ],
      ...others.map((other): [RegExp, string] => [
        new RegExp(`^gh api repos/${REPO}/actions/runs/${other.id}/jobs`),
        json({ jobs: [{ name: PLAN_JOB, steps: [{ name: PLAN_STEP, status: "completed", conclusion: other.planned ? "success" : "skipped" }] }] }),
      ]),
    ]);
  const ask = (event: string, attempt: number, actor: string, trigger: string, run: Run, schedule = "") =>
    tonight(event, attempt, actor, { trigger, schedule, runId: 9, repo: REPO, run });

  it("is no trigger while the variable is empty, and every run decides what it decided before", () => {
    for (const trigger of ["", "  "]) {
      const starts = [["workflow_dispatch", 1, NIGHT], ["workflow_dispatch", 1, ""], ["workflow_dispatch", 1, " "], ["schedule", 1, NIGHT]] as const;
      for (const [event, attempt, actor] of starts) expect(byTheTrigger(event, attempt, actor, trigger), `${event} by ${actor}`).toBe(false);
      // a dispatch is always due and asks nothing, the account's too
      const asked = scripted([]);
      expect(ask("workflow_dispatch", 1, NIGHT, trigger, asked.run)).toBe("due=true\nmissed=\n");
      expect(asked.calls).toEqual([]);
      // a scheduled run is held to its night, by its cron line, and a run started by hand that
      // planned in it took it
      const night = github("2026-12-13T02:17:00Z", [{ id: 8, created: DISPATCHED, event: "workflow_dispatch", planned: true }]);
      expect(ask("schedule", 1, "ana", trigger, night.run, CRONS[0]!)).toBe("due=false\nmissed=\n");
      expect(() => ask("schedule", 1, "ana", trigger, night.run, "")).toThrow(/CRONS/);
      // the account's dispatch is the start of somebody who is not an admin: it waits for a release
      // manager, and a scheduled run's first attempt is the night's whoever its actor
      const role = scripted([
        [`gh api repos/${REPO}/collaborators/${NIGHT}/permission`, json({ permission: "write" })],
        [`gh api repos/${REPO}/environments/${BY_HAND}`, environment([team])],
      ]);
      expect(go("workflow_dispatch", 1, NIGHT, { repo: REPO, trigger, run: role.run }).go).toBe(BY_HAND);
      expect(go("schedule", 1, NIGHT, { repo: REPO, trigger, run: role.run })).toEqual({ go: ENVIRONMENT, started: "by itself" });
    }
  });

  it.each([
    [NIGHT, NIGHT],
    ["BeeverForge-Night", NIGHT],
    [NIGHT, " BeeverForge-NIGHT "],
  ])("holds the first attempt of the account's dispatch to its night, as a scheduled run: %s, the variable %j", (actor, trigger) => {
    expect(byTheTrigger("workflow_dispatch", 1, actor, trigger)).toBe(true);
    // its night free and the night before taken: due, nothing missed, and no cron line asked for
    expect(ask("workflow_dispatch", 1, actor, trigger, github(DISPATCHED, [{ ...before, planned: true }]).run)).toBe("due=true\nmissed=\n");
    // its night taken by a run that planned in it
    const taken = github(DISPATCHED, [{ ...before, planned: true }, { id: 8, created: "2026-12-13T02:01:00Z", event: "workflow_dispatch", planned: true }]);
    expect(ask("workflow_dispatch", 1, actor, trigger, taken.run)).toBe("due=false\nmissed=\n");
    // no run went past `due` the night before: that night is named
    expect(ask("workflow_dispatch", 1, actor, trigger, github(DISPATCHED, [{ ...before, planned: false }]).run)).toBe("due=true\nmissed=2026-12-12\n");
  });

  it("checks no cron line for the trigger's run, and still checks a scheduled run's, an empty one too", () => {
    expect(due(null, at(DISPATCHED), [])).toBe(true);
    expect(() => due("", at(DISPATCHED), [])).toThrow(/CRONS/);
  });

  it("takes its night once its plan step ran, and the scheduled runs after it stop at `due`", () => {
    const dispatched = { id: 8, created: DISPATCHED, event: "workflow_dispatch" };
    const later = (planned: boolean) => github("2026-12-13T09:17:00Z", [{ ...before, planned: true }, { ...dispatched, planned }]).run;
    expect(ask("schedule", 1, "ana", NIGHT, later(true), CRONS[0]!)).toBe("due=false\nmissed=\n");
    // a trigger's run that stopped before its plan step leaves the night to the schedule
    expect(ask("schedule", 1, "ana", NIGHT, later(false), CRONS[0]!)).toBe("due=true\nmissed=\n");
  });

  it("goes to the environment `release` on its first attempt, asking nothing, and says the trigger started it", () => {
    const { run, calls } = scripted([]);
    expect(go("workflow_dispatch", 1, "BeeverForge-Night", { repo: REPO, trigger: NIGHT, run })).toEqual({
      go: ENVIRONMENT,
      started: `by the night's trigger, BeeverForge-Night, the account the variable \`${TRIGGER_VARIABLE}\` names`,
    });
    expect(calls).toEqual([]);
  });

  it("treats a later attempt of the trigger's run, and a dispatch by any other account, as a person's start", () => {
    const starts = [[2, NIGHT], [3, "BeeverForge-Night"], [1, "bo"], [1, `${NIGHT}-2`]] as const;
    const { run } = scripted([
      [`gh api repos/${REPO}/collaborators/ana/permission`, json({ permission: "admin" })],
      [new RegExp(`^gh api repos/${REPO}/collaborators/[\\w-]+/permission$`), json({ permission: "write" })],
      [`gh api repos/${REPO}/environments/${BY_HAND}`, environment([team])],
    ]);
    for (const [attempt, actor] of [...starts, [1, "ana"] as const]) {
      expect(byTheTrigger("workflow_dispatch", attempt, actor, NIGHT), `attempt ${attempt} by ${actor}`).toBe(false);
      // always due, and asks nothing
      const asked = scripted([]);
      expect(ask("workflow_dispatch", attempt, actor, NIGHT, asked.run)).toBe("due=true\nmissed=\n");
      expect(asked.calls).toEqual([]);
    }
    // an admin goes straight; anybody else waits for a release manager, the account itself too
    expect(go("workflow_dispatch", 1, "ana", { repo: REPO, trigger: NIGHT, run })).toMatchObject({ go: ENVIRONMENT, started: expect.stringContaining("ana, an admin") });
    for (const [attempt, actor] of starts) {
      expect(go("workflow_dispatch", attempt, actor, { repo: REPO, trigger: NIGHT, run }), `attempt ${attempt} by ${actor}`).toMatchObject({ go: BY_HAND });
    }
  });

  it.each([OWN_TOKEN, " GitHub-Actions[bot] "])("stops every run, a night's too, while the variable names the workflow's own token: %j", (trigger) => {
    const { run, calls } = scripted([]);
    const starts = [["workflow_dispatch", 1, OWN_TOKEN], ["workflow_dispatch", 1, "ana"], ["workflow_dispatch", 2, OWN_TOKEN], ["schedule", 1, "ana"]] as const;
    for (const [event, attempt, actor] of starts) {
      expect(() => byTheTrigger(event, attempt, actor, trigger)).toThrow(Stop);
      expect(() => ask(event, attempt, actor, trigger, run, CRONS[0]!)).toThrow(new RegExp(`\`${TRIGGER_VARIABLE}\` names \`github-actions\\[bot\\]\``, "i"));
      expect(() => go(event, attempt, actor, { repo: REPO, trigger, run })).toThrow(Stop);
    }
    expect(calls).toEqual([]);
  });

  // The trigger is a GitHub App of its own (#319): GitHub names a dispatch it sends `<app-slug>[bot]`.
  it.each([
    ["beeverforge-nightly[bot]", "beeverforge-nightly[bot]"],
    ["BeeverForge-Nightly[bot]", "beeverforge-nightly[bot]"],
    ["beeverforge-nightly[bot]", " BeeverForge-NIGHTLY[bot] "],
  ])("takes the bot of the trigger's App for the trigger: %s, the variable %j", (actor, trigger) => {
    expect(byTheTrigger("workflow_dispatch", 1, actor, trigger)).toBe(true);
    // `go`: the environment `release`, asking nothing
    const asked = scripted([]);
    expect(go("workflow_dispatch", 1, actor, { repo: REPO, trigger, run: asked.run })).toEqual({
      go: ENVIRONMENT,
      started: `by the night's trigger, ${actor}, the account the variable \`${TRIGGER_VARIABLE}\` names`,
    });
    expect(asked.calls).toEqual([]);
    // `due`: held to its night, dispatched at 02:05 in Lisbon in winter and in summer
    const nights = [
      [DISPATCHED, "2026-12-12T16:26:00Z", "2026-12-13T02:01:00Z"],
      ["2026-07-10T01:05:00Z", "2026-07-09T15:37:00Z", "2026-07-10T01:01:00Z"],
    ] as const;
    for (const [created, earlier, taker] of nights) {
      const nightBefore = { id: 7, created: earlier, event: "schedule", planned: true };
      expect(ask("workflow_dispatch", 1, actor, trigger, github(created, [nightBefore]).run), created).toBe("due=true\nmissed=\n");
      const taken = github(created, [nightBefore, { id: 8, created: taker, event: "workflow_dispatch", planned: true }]);
      expect(ask("workflow_dispatch", 1, actor, trigger, taken.run), created).toBe("due=false\nmissed=\n");
    }
  });

  it("takes no other bot for the trigger's App, and the variable still never names the workflow's own token", () => {
    const app = "beeverforge-nightly[bot]";
    for (const actor of ["beeverforge-release[bot]", OWN_TOKEN, "beeverforge-nightly"]) expect(byTheTrigger("workflow_dispatch", 1, actor, app), actor).toBe(false);
    expect(byTheTrigger("workflow_dispatch", 2, app, app)).toBe(false);
    const { run, calls } = scripted([]);
    expect(() => byTheTrigger("workflow_dispatch", 1, app, OWN_TOKEN)).toThrow(Stop);
    expect(() => ask("workflow_dispatch", 1, app, OWN_TOKEN, run)).toThrow(/`NIGHTLY_TRIGGER` names `github-actions\[bot\]`/);
    expect(() => go("workflow_dispatch", 1, app, { repo: REPO, trigger: OWN_TOKEN, run })).toThrow(Stop);
    expect(calls).toEqual([]);
  });

  it("stops when nothing says which event started the run", () => {
    const { run, calls } = scripted([]);
    expect(() => ask("", 1, NIGHT, NIGHT, run)).toThrow(/event that started this run is missing/);
    expect(calls).toEqual([]);
  });
});

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────

describe("the plan", () => {
  const someone: Commit = { sha: "a1", author: "Ana", subject: "The floor shows the queue (#300)" };

  it("finds the highest final tag, and no candidate", () => {
    expect(lastFinal(["v0.9.0", "v0.10.0", "v0.10.1-rc.1", "v0.2.11", "nightly", " v0.10.0\n"])).toEqual([0, 10, 0]);
    expect(lastFinal(["v1.0.0-rc.1"])).toBeNull();
  });

  it("releases the next patch of the last final tag when anything merged since", () => {
    expect(plan("0.1.0", ["v0.1.0"], [someone])).toEqual({ release: true, reason: "1 merge since v0.1.0", version: "0.1.1", previous: "v0.1.0", tag: "v0.1.1" });
    expect(plan("0.1.2-dev.0", ["v0.1.0", "v0.1.1"], [someone])).toMatchObject({ version: "0.1.2", previous: "v0.1.1" });
    // whatever `main` carries: a development version of a minor is still the next patch
    expect(plan("0.2.0-dev.0", ["v0.1.1"], [someone])).toMatchObject({ version: "0.1.2" });
  });

  it("releases nothing when nothing merged but the release's own pull requests", () => {
    const found = plan("0.1.2-dev.0", ["v0.1.1"], []);
    expect(found).toMatchObject({ release: false, version: "", tag: "" });
    expect(found.reason).toContain("nothing merged since v0.1.1");
  });

  it("waits while a candidate is being tried", () => {
    expect(plan("0.2.0-rc.1", ["v0.1.1"], [someone])).toMatchObject({ release: false, reason: expect.stringContaining("candidate") });
    expect(plan("0.2.0-rc.2-dev.0", ["v0.1.1", "v0.2.0-rc.1"], [someone]).release).toBe(false);
  });

  it("stops on a release left half made: a final version declared, and no tag for it", () => {
    expect(() => plan("0.1.1", ["v0.1.0"], [someone])).toThrow(/declares 0\.1\.1, a final version, and there is no tag v0\.1\.1/);
  });

  it("stops when there is no final release to follow", () => {
    expect(() => plan("0.1.0-rc.1", ["v0.1.0-rc.1"], [someone])).toThrow(Stop);
  });

  it("leaves out the release's own pull requests, and only those", () => {
    const own = { sha: "b2", author: "beeverforge-release[bot]", subject: "The package declares 0.1.2-dev.0 (#301)" };
    const byAPerson = { sha: "c3", author: "Ana", subject: "The package declares 0.3.0 (#302)" };
    const anotherBot = { sha: "d4", author: "dependabot[bot]", subject: "Bump vite from 7.0.0 to 7.0.1 (#303)" };
    expect(merges([someone, own, byAPerson, anotherBot])).toEqual([someone, byAPerson, anotherBot]);
  });

  it("reads `main`'s first parents since the last release, oldest first", () => {
    const { run, calls } = scripted([["git log", "a1\tAna\tThe floor (#1)\nb2\tBo\tA subject\twith a tab (#2)\n"]]);
    expect(mergedCommits("v0.1.0", "HEAD", { run })).toEqual([
      { sha: "a1", author: "Ana", subject: "The floor (#1)" },
      { sha: "b2", author: "Bo", subject: "A subject\twith a tab (#2)" },
    ]);
    expect(calls[0]).toEqual(["git", "log", "--first-parent", "--reverse", "--format=%H%x09%an%x09%s", "v0.1.0..HEAD"]);
  });
});

describe("the freeze", () => {
  const asked = (answer: string | Error) => frozen({ repo: REPO, run: scripted([[RULESETS, answer]]).run });
  const found = plan("0.1.1", ["v0.1.1"], [{ sha: "a1", author: "Ana", subject: "The floor (#300)" }]);

  it("is on while the ruleset is enabled, and only then", () => {
    expect(asked(rulesets("active"))).toContain("releases are frozen: the ruleset `release freeze` is enabled");
    // the two other tag rulesets are always enabled, and freeze nothing
    expect(asked(rulesets("disabled"))).toBe("");
    expect(asked(rulesets("evaluate"))).toBe("");
  });

  it.each([
    [rulesets(null), /no tag ruleset `release freeze`/],
    [rulesets("active", "Release freeze (old)"), /no tag ruleset `release freeze`/],
    [rulesets("paused"), /is `paused`, which this script does not know/],
    [json([{ name: FREEZE, target: "tag" }]), /is `nothing`, which this script does not know/],
    ["not json", /could not be read/],
    [json({ message: "Not Found" }), /could not be read/],
    ["null", /could not be read/],
    [new Stop("`gh api` failed in 4 tries: unexpected EOF"), /could not be read .*unexpected EOF/],
  ])("stops the release on what it does not know, never reading it as off: %s", (answer, why) => {
    expect(() => asked(answer)).toThrow(Stop);
    expect(() => asked(answer)).toThrow(why);
  });

  it("makes a run release nothing, and say why, without failing it", () => {
    const held = unlessFrozen(found, { repo: REPO, run: scripted([[RULESETS, rulesets("active")]]).run });
    expect(held).toEqual({ release: false, reason: expect.stringContaining("releases are frozen"), version: "", previous: "v0.1.1", tag: "" });
  });

  it("changes nothing while it is off, and is not asked when there is nothing to release", () => {
    expect(unlessFrozen(found, { repo: REPO, run: scripted([thawed]).run })).toEqual(found);
    const quiet = plan("0.1.2-dev.0", ["v0.1.1"], []);
    const { run, calls } = scripted([]);
    expect(unlessFrozen(quiet, { repo: REPO, run })).toEqual(quiet);
    expect(calls).toEqual([]);
  });
});

// ── the version ──────────────────────────────────────────────────────────────────────────────────

describe("the version", () => {
  it("after a release is the next patch, as a development version", () => {
    expect(nextDevelopment("0.1.1")).toBe("0.1.2-dev.0");
    expect(nextDevelopment("1.9.9")).toBe("1.9.10-dev.0");
    expect(() => nextDevelopment("0.2.0-rc.1")).toThrow(Stop);
  });

  it("is written in both files, and nothing else is", () => {
    const root = folder();
    packageAt(root, "0.1.0");
    const before = ["package.json", "package-lock.json"].map((file) => readFileSync(join(root, file), "utf8").split("\n"));
    declare(root, "0.1.1");
    const after = ["package.json", "package-lock.json"].map((file) => readFileSync(join(root, file), "utf8").split("\n"));
    const changed = before.map((lines, file) => lines.flatMap((line, i) => (line === after[file]![i] ? [] : [`${line} -> ${after[file]![i]}`])));
    expect(changed).toEqual([['  "version": "0.1.0", ->   "version": "0.1.1",'], ['  "version": "0.1.0", ->   "version": "0.1.1",', '      "version": "0.1.0", ->       "version": "0.1.1",']]);
  });

  it("refuses a file npm did not write, and then writes neither", () => {
    const root = folder();
    packageAt(root, "0.1.0");
    const lock = readFileSync(join(root, "package-lock.json"), "utf8");
    writeFileSync(join(root, "package-lock.json"), lock.replace(/\n$/, ""));
    expect(() => declare(root, "0.1.1")).toThrow(/package-lock\.json is not written as npm writes it/);
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version).toBe("0.1.0");
  });

  it("refuses what is not a version", () => {
    const root = folder();
    packageAt(root, "0.1.0");
    expect(() => declare(root, "v0.1.1")).toThrow(Stop);
    expect(() => declare(root, "0.1")).toThrow(Stop);
  });

  it("can be written in this repository's own package files", () => {
    // The night declares a version here: a lockfile written by hand would stop it at 02:00.
    const root = folder();
    for (const file of ["package.json", "package-lock.json"]) writeFileSync(join(root, file), readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
    expect(() => declare(root, "0.0.1")).not.toThrow();
  });
});

// ── the pull request ─────────────────────────────────────────────────────────────────────────────

const ran = (name: string, id: number, conclusion: string | null = "success", started = "2026-07-10T01:20:00Z", status = "completed"): CheckRun => ({
  id,
  name,
  status,
  conclusion,
  started_at: started,
  details_url: `https://github.com/${REPO}/actions/runs/${id * 100}/job/${id}`,
});
/** The review's check, as the BVL's App writes it: `null` while it goes on. */
const reviewed = (conclusion: string | null, started = "2026-07-10T02:00:00Z", id = 90, app = REVIEW_APPS[0]!): CheckRun => ({
  id, name: REVIEW, status: conclusion === null ? "in_progress" : "completed", conclusion, started_at: started,
  details_url: `https://bvl.example.invalid/reviews/${id}`, app: { slug: app },
});
const everything = () => [ran("platform (ubuntu-latest)", 1), ran("e2e (windows-latest)", 2), ran("image", 3), ...EXPECTED.map((name, i) => ran(name, 10 + i))];

describe("a release's pull request's checks", () => {
  it("are green when every check passed and the review did", () => {
    expect(checks([...everything(), reviewed("success")])).toEqual({ state: "green", names: [], failed: [] });
  });

  it("wait for the expected check to exist, and for every run to finish", () => {
    expect(checks([ran("platform (ubuntu-latest)", 1), reviewed("success")])).toMatchObject({ state: "waiting", names: [...EXPECTED] });
    expect(checks([...everything(), ran("e2e (ubuntu-latest)", 4, null, "2026-07-10T01:20:00Z", "in_progress")])).toMatchObject({ state: "waiting", names: ["e2e (ubuntu-latest)"] });
  });

  it("wait for the review once every check passed", () => {
    expect(checks(everything())).toMatchObject({ state: "waiting", names: [REVIEW] });
    expect(checks([...everything(), reviewed(null)])).toMatchObject({ state: "waiting", names: [REVIEW] });
  });

  it("wait for the review that replaced a cancelled one", () => {
    const replaced = reviewed("cancelled", "2026-07-10T02:00:00Z", 90);
    expect(checks([...everything(), replaced])).toMatchObject({ state: "waiting", names: [REVIEW] });
    expect(checks([...everything(), replaced, reviewed("success", "2026-07-10T02:05:00Z", 91)]).state).toBe("green");
  });

  it("take the review from either App of the BVL, and the newest of the two", () => {
    const [before, after] = ["bvl-beeverforge", "beeverforge-verification-lab"];
    expect(REVIEW_APPS).toEqual([before, after]);
    for (const app of REVIEW_APPS) {
      expect(checks([...everything(), reviewed("success", "2026-07-10T02:00:00Z", 90, app)]).state, app).toBe("green");
      expect(checks([...everything(), reviewed("failure", "2026-07-10T02:00:00Z", 90, app)]).state, app).toBe("refused");
    }
    for (const [first, last] of [[before, after], [after, before]]) {
      const then = (conclusion: string | null) => reviewed(conclusion, "2026-07-10T03:00:00Z", 91, last);
      expect(checks([...everything(), then("success"), reviewed("failure", "2026-07-10T02:00:00Z", 90, first)]).state, last).toBe("green");
      expect(checks([...everything(), then("failure"), reviewed("success", "2026-07-10T02:00:00Z", 90, first)]).state, last).toBe("refused");
      expect(checks([...everything(), then(null), reviewed("success", "2026-07-10T02:00:00Z", 90, first)]).state, last).toBe("waiting");
    }
  });

  it("take the review from the BVL's Apps alone, whoever else names a check like it", () => {
    expect(checks([...everything(), reviewed("success", "2026-07-10T02:00:00Z", 90, "github-actions")])).toMatchObject({ state: "waiting", names: [REVIEW] });
    expect(checks([...everything(), reviewed("failure"), reviewed("success", "2026-07-10T03:00:00Z", 91, "github-actions")])).toMatchObject({ state: "refused", names: [REVIEW] });
    expect(checks([...everything(), reviewed("success"), reviewed("failure", "2026-07-10T03:00:00Z", 91, "github-actions")]).state).toBe("green");
  });

  it("are refused at once when the review did not pass, even while checks run", () => {
    // changes requested, inconclusive or unfinished, and the two that read nothing
    for (const conclusion of ["failure", "action_required", "skipped", "neutral"]) {
      expect(checks([ran("image", 3, null, "x", "in_progress"), reviewed(conclusion)]), conclusion).toMatchObject({ state: "refused", names: [REVIEW], failed: [] });
    }
    // the latest review is the one read
    expect(checks([...everything(), reviewed("failure", "2026-07-10T02:00:00Z", 90), reviewed("success", "2026-07-10T03:00:00Z", 91)]).state).toBe("green");
  });

  it("are red only when nothing is running, naming the failed runs", () => {
    const runs = [...everything(), ran("e2e (ubuntu-latest)", 4, "failure"), ran("image", 5, "cancelled", "2026-07-10T01:30:00Z"), reviewed("success")];
    expect(checks(runs)).toEqual({ state: "red", names: ["e2e (ubuntu-latest)", "image"], failed: [4, 5] });
  });

  it("read the latest run of a name: a failed check run again and passed is green", () => {
    const runs = [...everything(), ran("e2e (ubuntu-latest)", 4, "failure"), ran("e2e (ubuntu-latest)", 6, "success", "2026-07-10T01:50:00Z"), reviewed("success")];
    expect(checks(runs).state).toBe("green");
  });

  it("say what they contain, close the scope issue and nothing else", () => {
    for (const version of ["0.1.1", "0.1.2-dev.0"]) {
      const body = bodyOf(version, "41", "https://github.com/acme/panel/actions/runs/9");
      const closing = [...body.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+#(\d+)/gi)].map((found) => +found[1]!);
      expect(closing).toEqual([SCOPE]);
      expect(body).toContain("tracked in #41");
      expect(body).toContain(`\`${version}\``);
    }
  });
});

describe("waiting for the checks", () => {
  const timing = (sleeps: number[]) => {
    let now = 0;
    return { sleep: (seconds: number) => void sleeps.push((now += seconds)), clock: () => now, timeout: 100, poll: 10 };
  };
  /** Each round of the wait reads the head's check runs once; the last round is answered for ever
   *  after. */
  const answers = (...rounds: CheckRun[][]) => {
    let read = 0;
    return scripted([
      [/check-runs/, () => json({ check_runs: rounds[Math.min(read++, rounds.length - 1)]! })],
      ["gh run rerun", ""],
    ]);
  };

  it("ends when everything is green", () => {
    const sleeps: number[] = [];
    const { run } = answers(everything(), [...everything(), reviewed("success")]);
    waitGreen(7, "abc", { repo: REPO, run, ...timing(sleeps) });
    expect(sleeps).toEqual([10]);
  });

  it("stops when the review did not pass", () => {
    const { run } = answers([...everything(), reviewed("failure")]);
    expect(() => waitGreen(7, "abc", { repo: REPO, run, ...timing([]) })).toThrow(/review of #7 did not pass/);
  });

  it("runs a failed check again once, and passes when it passes then", () => {
    const failed = [...everything(), ran("e2e (windows-latest)", 4, "failure")];
    const again = [...failed, ran("e2e (windows-latest)", 8, "success", "2026-07-10T02:10:00Z")];
    const { run, lines } = answers([...failed, reviewed("success")], [...again, reviewed("success")]);
    waitGreen(7, "abc", { repo: REPO, run, ...timing([]) });
    expect(lines().filter((line) => line.startsWith("gh run rerun"))).toEqual([`gh run rerun 400 --repo ${REPO} --failed`]);
  });

  it("stops when a check fails again after its rerun", () => {
    const failed = [...everything(), ran("e2e (windows-latest)", 4, "failure")];
    const twice = [...failed, ran("e2e (windows-latest)", 8, "failure", "2026-07-10T02:10:00Z")];
    const { run, lines } = answers([...failed, reviewed("success")], [...twice, reviewed("success")]);
    expect(() => waitGreen(7, "abc", { repo: REPO, run, ...timing([]) })).toThrow(/failed again after one rerun: e2e \(windows-latest\)/);
    expect(lines().filter((line) => line.startsWith("gh run rerun"))).toHaveLength(1);
  });

  // #311: the BVL reviews once `check` has passed, and while it is red its own check stays queued,
  // with no verdict. So the rerun that turns `check` green is what gets the change reviewed, and no
  // answer given on the red attempt is left to stop the night.
  describe("whose review waited while `check` was red", () => {
    const waiting = { ...reviewed(null), status: "queued" };
    const red = [...everything(), ran("check", 20, "failure", "2026-07-10T01:30:00Z"), waiting];
    const green = [...everything(), ran("check", 21, "success", "2026-07-10T02:10:00Z")];
    const answered = (conclusion: string) => answers(red, [...green, waiting], [...green, reviewed(conclusion, "2026-07-10T02:20:00Z", 91)]);
    const once = [`gh run rerun 2000 --repo ${REPO} --failed`];

    it("merges what the rerun turned green, once the review passes", () => {
      const { run, lines } = answered("success");
      waitGreen(7, "abc", { repo: REPO, run, ...timing([]) });
      expect(lines().filter((line) => line.startsWith("gh run rerun"))).toEqual(once);
    });

    it("stops when the review refuses what the rerun turned green", () => {
      const { run, lines } = answered("failure");
      expect(() => waitGreen(7, "abc", { repo: REPO, run, ...timing([]) })).toThrow(/review of #7 did not pass/);
      expect(lines().filter((line) => line.startsWith("gh run rerun"))).toEqual(once);
    });
  });

  it("stops at its deadline, naming what it still waited for", () => {
    const { run } = answers(everything());
    expect(() => waitGreen(7, "abc", { repo: REPO, run, ...timing([]) })).toThrow(/within 100 seconds; still waited for: BVL PANEL Review/);
  });
});

describe("merging", () => {
  const green = [
    [/check-runs/, json({ check_runs: [...everything(), reviewed("success")] })],
  ] as [RegExp, string][];

  it.each([
    [rulesets("active"), /releases are frozen.*#7 is not merged/],
    [rulesets(null), /no tag ruleset/],
  ])("merges nothing when releases were frozen while a version that is tagged next was checked", (answer, why) => {
    const { run, lines } = scripted([...green, [RULESETS, answer]]);
    expect(() => merge(7, "head1", { repo: REPO, base: "base1", run })).toThrow(why);
    expect(lines().some((line) => line.includes("/merge"))).toBe(false);
  });

  it("merges the head by squash, titled as the pull request, when main is where it was built", () => {
    const { run, calls } = scripted([
      ...green,
      thawed,
      [`gh api repos/${REPO}/git/ref/heads/main`, json({ object: { sha: "base1" } })],
      [`gh api repos/${REPO}/pulls/7/merge`, json({ sha: "merged1" })],
      [`gh api repos/${REPO}/pulls/7`, json({ title: "The package declares 0.1.1" })],
    ]);
    expect(merge(7, "head1", { repo: REPO, base: "base1", run })).toBe("merged1");
    expect(calls.at(-1)).toEqual(["gh", "api", `repos/${REPO}/pulls/7/merge`, "-X", "PUT", "-f", "merge_method=squash", "-f", "sha=head1", "-f", "commit_title=The package declares 0.1.1 (#7)"]);
  });

  it("merges nothing when main moved under a version that is tagged next", () => {
    const { run, lines } = scripted([...green, thawed, [`gh api repos/${REPO}/git/ref/heads/main`, json({ object: { sha: "base2" } })]]);
    expect(() => merge(7, "head1", { repo: REPO, base: "base1", run })).toThrow(Moved);
    expect(lines().some((line) => line.includes("/merge"))).toBe(false);
  });

  it("does not ask where main is for a development version, nor whether releases are frozen", () => {
    const { run, lines } = scripted([...green, [`gh api repos/${REPO}/pulls/7/merge`, json({ sha: "merged1" })], [`gh api repos/${REPO}/pulls/7`, json({ title: "t" })]]);
    merge(7, "head1", { repo: REPO, run });
    expect(lines().some((line) => line.includes("heads/main") || line.includes("rulesets"))).toBe(false);
  });

  it("merges nothing that is not green any more", () => {
    const { run } = scripted([[/check-runs/, json({ check_runs: [...everything(), reviewed("failure")] })]]);
    expect(() => merge(7, "head1", { repo: REPO, run })).toThrow(/not green at head1 any more/);
  });
});

describe("opening", () => {
  const git = (root: string, declared: string, freeze: string = rulesets("disabled")) =>
    scripted([
      [RULESETS, freeze],
      ["gh api /users/beeverforge-release[bot]", json({ id: 99 })],
      ["git rev-parse origin/main", "base1\n"],
      ["git rev-parse HEAD", "head1\n"],
      ["git checkout", () => (packageAt(root, declared), "")],
      [/^git (config|fetch|add|commit|push)/, ""],
      ["gh auth setup-git", ""],
      [`gh api repos/${REPO}/pulls?head=acme:version/`, "[]"],
      [`gh api repos/${REPO}/pulls -f`, json({ number: 12 })],
    ]);

  it("declares the version on its own branch, as the App, and opens the pull request", () => {
    const root = folder();
    const { run, calls, lines } = git(root, "0.1.0");
    expect(open("0.1.1", { repo: REPO, issue: "41", author: "beeverforge-release", root, run })).toEqual({ number: 12, head: "head1", base: "base1" });
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version).toBe("0.1.1");
    expect(lines()).toContain("git config user.email 99+beeverforge-release[bot]@users.noreply.github.com");
    expect(lines()).toContain("git checkout --quiet -B version/0.1.1 origin/main");
    expect(lines()).toContain("git add -- package.json package-lock.json");
    expect(lines()).toContain("git push --quiet --force origin HEAD:refs/heads/version/0.1.1");
    const created = calls.find((command) => command.join(" ").startsWith(`gh api repos/${REPO}/pulls -f`))!;
    expect(created).toContain("title=The package declares 0.1.1");
    expect(created).toContain("head=version/0.1.1");
    expect(created.find((word) => word.startsWith("body="))).toContain(`Closes #${SCOPE}`);
  });

  it("brings a pull request a stopped run left up to date", () => {
    const root = folder();
    const { run, lines } = scripted([
      thawed,
      ["git rev-parse origin/main", "base1\n"],
      ["git rev-parse HEAD", "head2\n"],
      ["git checkout", () => (packageAt(root, "0.1.0"), "")],
      [/^git (fetch|add|commit|push)/, ""],
      [`gh api repos/${REPO}/pulls?head=acme:version/0.1.1`, json([{ number: 12 }])],
      [`gh api repos/${REPO}/pulls/12 -X PATCH`, json({ number: 12 })],
    ]);
    expect(open("0.1.1", { repo: REPO, root, run }).number).toBe(12);
    expect(lines().some((line) => line.startsWith(`gh api repos/${REPO}/pulls -f`))).toBe(false);
  });

  it("opens nothing when releases were frozen since the plan, and touches no branch", () => {
    const { run, lines } = git(folder(), "0.1.0", rulesets("active"));
    expect(() => open("0.1.1", { repo: REPO, run })).toThrow(/releases are frozen.*pull request of 0\.1\.1 is not opened/);
    expect(lines()).toEqual([RULESETS]);
  });

  it("opens the next development version while releases are frozen: its release is out already", () => {
    const root = folder();
    const { run, lines } = git(root, "0.1.1", rulesets("active"));
    expect(open("0.1.2-dev.0", { repo: REPO, root, run }).number).toBe(12);
    expect(lines()).not.toContain(RULESETS);
  });

  it("opens nothing when main declares that version already", () => {
    const root = folder();
    const { run, lines } = git(root, "0.1.2-dev.0");
    expect(() => open("0.1.2-dev.0", { repo: REPO, root, run })).toThrow(/declares 0\.1\.2-dev\.0 already/);
    expect(lines().some((line) => line.startsWith("git push"))).toBe(false);
  });
});

// ── what it waits for ────────────────────────────────────────────────────────────────────────────

describe("main's CI and the publication", () => {
  const clock = () => {
    let now = 0;
    return { sleep: (seconds: number) => void (now += seconds), clock: () => now, timeout: 60, poll: 30 };
  };
  const listing = (...runs: object[]) => json(runs);

  it("is green CI on the commit, waited for while it runs", () => {
    let asked = 0;
    const { run } = scripted([["gh run list", () => (asked++ ? listing({ databaseId: 5, status: "completed", conclusion: "success", url: "u5" }) : listing({ databaseId: 5, status: "in_progress", conclusion: "", url: "u5" }))]]);
    expect(ciGreen("abc", { repo: REPO, run, ...clock() })).toBe("u5");
  });

  it("stops on a red CI, naming the jobs that did not pass", () => {
    const { run } = scripted([
      ["gh run list", listing({ databaseId: 4, status: "completed", conclusion: "success", url: "old", attempt: 1 }, { databaseId: 5, status: "completed", conclusion: "cancelled", url: "u5", attempt: 1 })],
      ["gh run view 5", json({ jobs: [{ name: "check", conclusion: "failure" }, { name: "image", conclusion: "success" }, { name: "e2e (windows-latest)", conclusion: "cancelled" }] })],
    ]);
    expect(() => ciGreen("abc", { repo: REPO, run, ...clock() })).toThrow("Not passed: check, e2e (windows-latest). u5");
  });

  describe("red the first time", () => {
    const ci = (attempt: number, conclusion: string, status = "completed") => ({ databaseId: 5, status, conclusion, url: "u5", attempt });
    const RERUN = `gh run rerun 5 --repo ${REPO} --failed`;
    /** GitHub's listing of CI, one answer for each time it is asked; the last is given for ever after. */
    const listings = (...rounds: object[]) => answering("", ...rounds);
    const answering = (rerun: string | Error, ...rounds: object[]) => {
      let asked = 0;
      const { run, lines } = scripted([
        ["gh run list", () => listing(rounds[Math.min(asked++, rounds.length - 1)]!)],
        ["gh run rerun", rerun],
        ["gh run view 5", json({ jobs: [{ name: "stage (5/6)", conclusion: "failure" }, { name: "check", conclusion: "failure" }, { name: "image", conclusion: "success" }] })],
      ]);
      return { run, reruns: () => lines().filter((line) => line.startsWith("gh run rerun")) };
    };

    it("runs its failed jobs again once, and is green when they pass", () => {
      const { run, reruns } = listings(ci(1, "failure"), ci(2, "", "in_progress"), ci(2, "success"));
      expect(ciGreen("abc", { repo: REPO, run, ...clock(), timeout: 600 })).toBe("u5");
      expect(reruns()).toEqual([RERUN]);
    });

    it("waits when GitHub still lists the failure the rerun replaces, and asks for no second one", () => {
      const { run, reruns } = listings(ci(1, "failure"), ci(1, "failure"), ci(1, "failure"), ci(2, "success"));
      expect(ciGreen("abc", { repo: REPO, run, ...clock(), timeout: 600 })).toBe("u5");
      expect(reruns()).toEqual([RERUN]);
    });

    it("stops when it fails again, naming the jobs", () => {
      const { run, reruns } = listings(ci(1, "failure"), ci(2, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...clock(), timeout: 600 })).toThrow("nothing is released from it. Not passed, after a rerun: check, stage (5/6). u5");
      expect(reruns()).toEqual([RERUN]);
    });

    it("is not run a third time when somebody ran it again already", () => {
      const { run, reruns } = listings(ci(2, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...clock() })).toThrow(/after a rerun: check, stage \(5\/6\)/);
      expect(reruns()).toEqual([]);
    });

    it("still says that CI is red, and which jobs, when GitHub refuses the rerun", () => {
      const { run, reruns } = answering(new Stop("`gh run rerun 5` failed: HTTP 403"), ci(1, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...clock(), timeout: 600 })).toThrow(
        "`main`'s CI is not green on abc, so nothing is released from it. Not passed: check, stage (5/6). u5 They could not be run again: `gh run rerun 5` failed: HTTP 403",
      );
      expect(reruns()).toEqual([RERUN]);
    });

    it("waits for the rerun somebody started a moment before, which is why its own was refused", () => {
      const refusal = new Stop("`gh run rerun 5` failed: the run is already running");
      const green = answering(refusal, ci(1, "failure"), ci(2, "", "in_progress"), ci(2, "success"));
      expect(ciGreen("abc", { repo: REPO, run: green.run, ...clock(), timeout: 600 })).toBe("u5");
      const red = answering(refusal, ci(1, "failure"), ci(2, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run: red.run, ...clock(), timeout: 600 })).toThrow(/after a rerun: check, stage \(5\/6\)\. u5$/);
    });

    it("runs again a CI that ran out of time, and not one that somebody cancelled", () => {
      const timedOut = listings(ci(1, "timed_out"), ci(2, "success"));
      expect(ciGreen("abc", { repo: REPO, run: timedOut.run, ...clock(), timeout: 600 })).toBe("u5");
      expect(timedOut.reruns()).toEqual([RERUN]);
      const cancelled = listings(ci(1, "cancelled"));
      expect(() => ciGreen("abc", { repo: REPO, run: cancelled.run, ...clock(), timeout: 600 })).toThrow(/Not passed: check, stage \(5\/6\)\. u5$/);
      expect(cancelled.reruns()).toEqual([]);
    });

    it("starts no rerun it has no time to wait for, and names the jobs", () => {
      // 60 seconds, asked every 30: the failure is first seen as they end
      const { run, reruns } = listings(ci(1, "", "in_progress"), ci(1, "", "in_progress"), ci(1, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...clock() })).toThrow(/is not green on abc.*Not passed: check, stage \(5\/6\)\. u5$/);
      expect(reruns()).toEqual([]);
    });

    it("names the jobs and the refusal when the time ends right after GitHub refused the rerun", () => {
      const { run } = answering(new Stop("HTTP 403"), ci(1, "", "in_progress"), ci(1, "failure"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...clock() })).toThrow(/Not passed: check, stage \(5\/6\)\. u5 They could not be run again: HTTP 403$/);
    });

    it("has one deadline for both attempts, so that the wait never outlasts its job", () => {
      const time = clock();
      const { run, reruns } = listings(ci(1, "", "in_progress"), ci(1, "failure"), ci(2, "", "in_progress"));
      expect(() => ciGreen("abc", { repo: REPO, run, ...time })).toThrow(/did not finish within 60 seconds, its rerun included\. u5/);
      expect(time.clock()).toBe(60);
      expect(reruns()).toEqual([RERUN]);
    });
  });

  it("stops when no CI run is found for the commit", () => {
    const { run } = scripted([["gh run list", "[]"]]);
    expect(() => ciGreen("abc", { repo: REPO, run, ...clock() })).toThrow(/no CI run was found for abc/);
  });

  it("is a release workflow that passed for the tag, and the release Latest", () => {
    const { run } = scripted([
      ["gh run list", listing({ databaseId: 9, status: "completed", conclusion: "success", url: "u9" })],
      [`gh api repos/${REPO}/releases/latest`, json({ tag_name: "v0.1.1" })],
    ]);
    expect(published("v0.1.1", { repo: REPO, run, ...clock() })).toBe("u9");
    expect(() => published("v0.1.2", { repo: REPO, run, ...clock() })).toThrow(/Latest is v0\.1\.1/);
  });

  it("says the version is used up when the release workflow failed", () => {
    const { run } = scripted([["gh run list", listing({ databaseId: 9, status: "completed", conclusion: "failure", url: "u9" })]]);
    expect(() => published("v0.1.1", { repo: REPO, run, ...clock() })).toThrow(/used up: never push it again/);
  });
});

describe("a command", () => {
  it.each([
    [["gh", "api", "repos/a/b/pulls/1"], true],
    [["gh", "run", "list", "--repo", "a/b"], true],
    [["git", "fetch", "origin", "main"], true],
    [["git", "push", "origin", "v0.1.1"], true],
    [["gh", "api", "repos/a/b/pulls", "-f", "title=x"], false],
    [["gh", "api", "repos/a/b/pulls/1/merge", "-X", "PUT"], false],
    [["gh", "run", "rerun", "5", "--failed"], false],
    [["git", "commit", "-m", "x"], false],
  ])("is tried again only when running it twice does nothing more: %j", (command, expected) => {
    expect(again(command as string[])).toBe(expected);
  });

  it("that reads is tried four times, 15, 30 and 60 seconds apart, and then stops", () => {
    const waits: number[] = [];
    let tries = 0;
    const run = commandWith(() => (tries++, { status: 1, stdout: "", stderr: "connection reset" }), (seconds) => waits.push(seconds));
    expect(() => run(["gh", "api", "repos/a/b"])).toThrow("`gh api repos/a/b` failed in 4 tries: connection reset");
    expect([tries, waits]).toEqual([4, [15, 30, 60]]);
  });

  it("that writes is tried once", () => {
    let tries = 0;
    const run = commandWith(() => (tries++, { status: 1, stdout: "", stderr: "422" }), () => undefined);
    expect(() => run(["gh", "api", "repos/a/b/pulls", "-f", "title=x"])).toThrow("failed: 422");
    expect(tries).toBe(1);
  });

  it("gives what it printed once a try passes", () => {
    let tries = 0;
    const run = commandWith(() => (tries++ ? { status: 0, stdout: "ok", stderr: "" } : { status: 128, stdout: "", stderr: "dropped" }), () => undefined);
    expect(run(["git", "fetch", "origin"])).toBe("ok");
  });
});

describe("the command line", () => {
  it("says why it stopped in the step's output, on one line", () => {
    const output = join(folder(), "output");
    writeFileSync(output, "");
    expect(main(["next-dev", "0.2.0-rc.1"], { GITHUB_OUTPUT: output })).toBe(1);
    expect(readFileSync(output, "utf8")).toBe("stopped=`0.2.0-rc.1` is not a final version (x.y.z)\n");
  });

  it("asks GitHub nothing without a repository", () => {
    expect(main(["ci", "abc"], {})).toBe(1);
  });

  // `gh` and `git` are shell scripts here, which Windows does not run.
  it.skipIf(process.platform === "win32").each([
    ["active", 0, /^release=false\nversion=\ntag=\nprevious=v0\.1\.0\nreason=releases are frozen/],
    ["disabled", 0, /^release=true\nversion=0\.1\.1\ntag=v0\.1\.1\n/],
    [null, 1, /^$/],
  ])("plans with the freeze as GitHub says it: %s", (enforcement, code, printed) => {
    const root = folder();
    packageAt(root, "0.1.1-dev.0");
    const answer = join(root, "rulesets.json");
    writeFileSync(answer, rulesets(enforcement));
    writeFileSync(join(root, "gh"), `#!/bin/sh\n[ "gh $*" = "${RULESETS}" ] && exec cat "${answer}"\nexit 64\n`, { mode: 0o755 });
    writeFileSync(join(root, "git"), `#!/bin/sh\nif [ "$1" = tag ]; then echo v0.1.0; else printf 'a1\\tAna\\tThe floor (#1)\\n'; fi\n`, { mode: 0o755 });
    const script = fileURLToPath(new URL("./nightly-release.ts", import.meta.url));
    const done = spawnSync(process.execPath, [script, "plan"], { cwd: root, encoding: "utf8", env: { ...process.env, PATH: `${root}:${process.env.PATH}`, GITHUB_REPOSITORY: REPO, GITHUB_OUTPUT: "" } });
    expect(done.status, done.stderr).toBe(code);
    expect(done.stdout).toMatch(printed);
  });

  it("knows no command it does not list", () => {
    expect(main(["release-everything"], {})).toBe(2);
  });

  it("says the attempt a go was decided in, beside the go", () => {
    const said: string[] = [];
    const write = vi.spyOn(process.stdout, "write").mockImplementation((text) => (said.push(String(text)), true));
    try {
      // the first attempt of a scheduled run asks GitHub nothing
      expect(main(["go", "--event", "schedule", "--attempt", "1", "--actor", "x"], { GITHUB_REPOSITORY: REPO })).toBe(0);
    } finally {
      write.mockRestore();
    }
    expect(said.join("")).toBe(`go=${ENVIRONMENT}\nstarted=by itself\nattempt=1\n`);
  });

  /** What `main` prints to the step's output, and its exit code. */
  const printed = (argv: string[], env: NodeJS.ProcessEnv) => {
    const said: string[] = [];
    const write = vi.spyOn(process.stdout, "write").mockImplementation((text) => (said.push(String(text)), true));
    try {
      return { code: main(argv, env), said: said.join("") };
    } finally {
      write.mockRestore();
    }
  };

  it("reads the night's trigger from `--trigger`, and its first attempt asks GitHub nothing", () => {
    const argv = ["go", "--event", "workflow_dispatch", "--attempt", "1", "--actor", "Night", "--trigger", "night"];
    expect(printed(argv, { GITHUB_REPOSITORY: REPO })).toEqual({
      code: 0,
      said: `go=${ENVIRONMENT}\nstarted=by the night's trigger, Night, the account the variable \`${TRIGGER_VARIABLE}\` names\nattempt=1\n`,
    });
  });

  it("reads an empty `--trigger` and `--schedule` as none: a dispatch is due, and asks GitHub nothing", () => {
    const argv = ["due", "--event", "workflow_dispatch", "--attempt", "1", "--actor", "night", "--trigger", "", "--schedule", "", "--run", "9"];
    expect(printed(argv, { GITHUB_REPOSITORY: REPO })).toEqual({ code: 0, said: "due=true\nmissed=\n" });
  });

  it("stops `due` before asking GitHub anything while the variable names the workflow's own token", () => {
    const output = join(folder(), "output");
    writeFileSync(output, "");
    const argv = ["due", "--event", "schedule", "--attempt", "1", "--actor", "ana", "--trigger", OWN_TOKEN, "--schedule", CRONS[0]!, "--run", "9"];
    expect(main(argv, { GITHUB_REPOSITORY: REPO, GITHUB_OUTPUT: output })).toBe(1);
    expect(readFileSync(output, "utf8")).toMatch(/^stopped=the repository variable `NIGHTLY_TRIGGER` names `github-actions\[bot\]`/);
  });
});

// ── the workflow ─────────────────────────────────────────────────────────────────────────────────

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
}
interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  environment?: string;
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  "timeout-minutes"?: number;
  steps: Step[];
}
const needs = (job: Job) => [job.needs ?? []].flat();
const nightly = parse(readFileSync(new URL(`../.github/workflows/${WORKFLOW_FILE}`, import.meta.url), "utf8")) as {
  on: { schedule: { cron: string }[]; workflow_dispatch: unknown };
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};
const APP = "actions/create-github-app-token@";

describe("the workflow", () => {
  it("asks for the runs the script knows, and can be started by hand", () => {
    expect(nightly.on.schedule.map((line) => line.cron)).toEqual([...CRONS]);
    expect("workflow_dispatch" in nightly.on).toBe(true);
  });

  it("has the plan job and step `due` looks for", () => {
    const planJob = Object.values(nightly.jobs).filter((job) => job.name === PLAN_JOB);
    expect(planJob).toHaveLength(1);
    expect(planJob[0]!.steps.filter((step) => step.name === PLAN_STEP)).toHaveLength(1);
  });

  it("gives `due` and `go` the night's trigger, and lets the script alone decide which run is held to its night", () => {
    const steps = nightly.jobs.plan!.steps;
    const step = (id: string) => steps.find((one) => one.id === id)!;
    const variable = `\${{ vars.${TRIGGER_VARIABLE} }}`;
    const started = '--event "$GITHUB_EVENT_NAME" --attempt "$GITHUB_RUN_ATTEMPT" --actor "$GITHUB_TRIGGERING_ACTOR" --trigger "$TRIGGER"';
    // the step is the script and nothing else: no shell lets a run around `due`
    expect(step("due").run!.trim()).toBe(`node scripts/nightly-release.ts due ${started} --schedule "$SCHEDULE" --run "$GITHUB_RUN_ID" | tee -a "$GITHUB_OUTPUT"`);
    expect(step("due").if).toBeUndefined();
    expect(step("due").env).toEqual({ SCHEDULE: "${{ github.event.schedule }}", TRIGGER: variable });
    expect(step("go").run!.trim()).toBe(`node scripts/nightly-release.ts go ${started} | tee -a "$GITHUB_OUTPUT"`);
    expect(step("go").env).toEqual({ TRIGGER: variable });
    // and nothing plans before `due` said yes
    expect(steps.findIndex((one) => one.id === "due")).toBeLessThan(steps.findIndex((one) => one.name === PLAN_STEP));
    expect(steps.find((one) => one.name === PLAN_STEP)!.if).toBe("steps.due.outputs.due == 'true'");
  });

  it("runs in this repository only, and grants nothing by default", () => {
    expect(nightly.jobs.plan!.if).toBe("github.repository == 'BeeverForge/beeverforge-panel'");
    expect(nightly.permissions).toEqual({});
    for (const [name, job] of Object.entries(nightly.jobs)) expect(job.permissions, name).toBeDefined();
  });

  it("may run `main`'s CI again in the job that asks whether it is green, which has the time for it", () => {
    const { plan: job } = nightly.jobs;
    expect(job!.steps.find((step) => step.id === "ci")!.run).toBe('node scripts/nightly-release.ts ci "$SHA"');
    expect(job!.permissions).toEqual({ contents: "read", actions: "write", issues: "write" });
    // `ciGreen` waits an hour at most, its rerun included
    expect(job!["timeout-minutes"]).toBeGreaterThan(60);
  });

  it("reads the App's key only in the jobs of the environment deployed from main", () => {
    const text = (job: Job) => JSON.stringify(job);
    const holders = Object.entries(nightly.jobs).filter(([, job]) => text(job).includes("RELEASE_APP_PRIVATE_KEY")).map(([name]) => name);
    expect(holders).toEqual(["version", "tag", "after"]);
    for (const name of holders) {
      const job = nightly.jobs[name]!;
      expect(job.environment, name).toBe(ENVIRONMENT);
      for (const step of job.steps.filter((one) => JSON.stringify(one).includes("RELEASE_APP_PRIVATE_KEY"))) expect(step.uses, name).toMatch(new RegExp(`^${APP}`));
    }
  });

  it("lets only a night and an admin's start through without a release manager", () => {
    expect(nightly.jobs.go!.environment).toBe(`\${{ needs.plan.outputs.go == '${ENVIRONMENT}' && '${ENVIRONMENT}' || '${BY_HAND}' }}`);
    expect(nightly.jobs.go!.steps.some((step) => step.uses)).toBe(false);
    expect(nightly.jobs.version!.needs).toEqual(["plan", "go", "track"]);
  });

  it("holds every job that writes to the attempt its go was decided in, before it writes", () => {
    // The go is decided by `plan`'s step `go`, which reads who started the run, and it says the
    // attempt it decided in. The job `go` is no proof: re-run alone, it passes on `plan`'s reused
    // answer, so nothing may take the attempt from it.
    const decided = nightly.jobs.plan!.outputs?.attempt?.match(/^\$\{\{ steps\.([\w-]+)\.outputs\.attempt \}\}$/)?.[1];
    expect(nightly.jobs.plan!.steps.find((step) => step.id === decided)?.run).toContain(
      'node scripts/nightly-release.ts go --event "$GITHUB_EVENT_NAME" --attempt "$GITHUB_RUN_ATTEMPT" --actor "$GITHUB_TRIGGERING_ACTOR" --trigger "$TRIGGER" | tee -a "$GITHUB_OUTPUT"',
    );
    expect(nightly.jobs.go!.outputs).toBeUndefined();
    const writers = Object.entries(nightly.jobs).filter(([name, job]) => name === "track" || JSON.stringify(job).includes("RELEASE_APP_PRIVATE_KEY"));
    expect(writers.map(([name]) => name)).toEqual(["track", "version", "tag", "after"]);
    for (const [name, job] of writers) {
      expect(needs(job), name).toEqual(expect.arrayContaining(["plan", "go"]));
      const asked = job.steps.findIndex((step) => /node scripts\/nightly-release\.ts rerun\b/.test(step.run ?? ""));
      // the first step that writes: an App token, or the tracking issue
      const writes = job.steps.findIndex((step) => step.uses?.startsWith(APP) || /gh issue (create|comment)/.test(step.run ?? ""));
      expect(asked, name).toBeGreaterThanOrEqual(0);
      expect(asked, name).toBeLessThan(writes);
      const step = job.steps[asked]!;
      expect(step.run).toBe('node scripts/nightly-release.ts rerun --attempt "$GITHUB_RUN_ATTEMPT" --given "$GIVEN" --actor "$GITHUB_TRIGGERING_ACTOR"');
      expect(step.env?.GIVEN, name).toBe("${{ needs.plan.outputs.attempt }}");
      expect(step.if, name).toBeUndefined();
    }
  });

  it("opens the tracking issue only once the release has its go", () => {
    const opens = Object.entries(nightly.jobs).filter(([, job]) => job.steps.some((step) => /gh issue create[^\n]*--title "Release \$VERSION"/.test(step.run ?? "")));
    expect(opens.map(([name]) => name)).toEqual(["track"]);
    expect(needs(opens[0]![1])).toContain("go");
    // and a go refused, or a tracking issue that could not be opened, is said where a night that
    // could not start is
    expect(needs(nightly.jobs["not-started"]!)).toEqual(["plan", "go", "track"]);
    expect(nightly.jobs["not-started"]!.if).toBe("failure()");
  });

  it("starts only from a CI that a later merge to main cannot cancel", () => {
    const ci = parse(readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8")) as { concurrency: { group: string; "cancel-in-progress": string } };
    // a push's run has a group of its own; a pull request's newer push replaces its run
    expect(ci.concurrency.group).toBe("ci-${{ github.event.pull_request.number || github.run_id }}");
    expect(ci.concurrency["cancel-in-progress"]).toBe("${{ github.event_name == 'pull_request' }}");
  });

  it("opens and merges with a token made just before, and waits with the workflow's own", () => {
    for (const job of Object.values(nightly.jobs)) {
      job.steps.forEach((step, index) => {
        const verb = /node scripts\/nightly-release\.ts (open|wait|merge|push)\b/.exec(step.run ?? "")?.[1];
        if (!verb) return;
        const token = step.env?.GH_TOKEN ?? "";
        if (verb === "wait") {
          expect(token, step.id).toBe("${{ github.token }}");
          return;
        }
        const made = /^\$\{\{ steps\.([\w-]+)\.outputs\.token \}\}$/.exec(token)?.[1];
        expect(made, step.id).toBeDefined();
        const maker = job.steps.findIndex((one) => one.id === made);
        expect(job.steps[maker]!.uses, step.id).toMatch(new RegExp(`^${APP}`));
        // nothing that waits stands between the token and its use
        expect(job.steps.slice(maker + 1, index).some((one) => /nightly-release\.ts (wait|published)|release-version/.test(one.run ?? "")), step.id).toBe(false);
      });
    }
  });

  it("names only commands the script has", () => {
    const used = Object.values(nightly.jobs).flatMap((job) => job.steps.flatMap((step) => [...(step.run ?? "").matchAll(/node scripts\/nightly-release\.ts ([\w-]+)/g)].map((found) => found[1]!)));
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((name) => !COMMANDS.includes(name))).toEqual([]);
  });

  it("builds the version pull request again once when main moved, and exits on the script's code", () => {
    const merges = nightly.jobs.version!.steps.filter((step) => /nightly-release\.ts merge/.test(step.run ?? ""));
    expect(merges.map((step) => step.id)).toEqual(["merge", "merge-again"]);
    for (const step of merges) {
      expect(step.run).toContain('--base "$BASE"');
      expect(step.run).toContain(`"$code" -eq ${MOVED}`);
    }
    expect(nightly.jobs.after!.steps.find((step) => /nightly-release\.ts merge/.test(step.run ?? ""))!.run).not.toContain("--base");
  });

  it("asks the release-version check before the tag, which cannot be moved or deleted", () => {
    const step = nightly.jobs.tag!.steps.find((one) => /git tag -a/.test(one.run ?? ""))!;
    expect(step.run!.indexOf('node scripts/release-version.mjs "$TAG"')).toBeGreaterThanOrEqual(0);
    expect(step.run!.indexOf("release-version.mjs")).toBeLessThan(step.run!.indexOf("git tag -a"));
  });
});

// ── the review of the release's own pull requests (#349) ────────────────────────────────────────

const RELEASE_BOT = "beeverforge-release[bot]";

// THE FILES AS THE RELEASE WRITES THEM, ON EVERY MACHINE: Git for Windows checks text out with CRLF
// (`core.autocrlf=true`), and `declare` then refuses a package.json npm did not write, as it
// should. The 11 tests here that build a repository failed so on windows-latest (#350's first CI
// run).
function gitIn(root: string, ...args: string[]): string {
  const done = spawnSync("git", ["-c", `user.name=${RELEASE_BOT}`, "-c", `user.email=1+${RELEASE_BOT}@users.noreply.github.com`, "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: root, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
  return done.stdout.trim();
}

function committed(root: string, message: string) {
  gitIn(root, "add", "-A");
  gitIn(root, "commit", "-q", "-m", message);
}

/** A file of the package, changed by `edit` and written as npm writes it. */
function rewritten(root: string, file: string, edit: (json: Record<string, Record<string, unknown>>) => void) {
  const json = JSON.parse(readFileSync(join(root, file), "utf8"));
  edit(json);
  writeFileSync(join(root, file), `${JSON.stringify(json, null, 2)}\n`);
}

/** The release's own pull requests as `open` writes them, with `declare`, and pull requests that
 *  hold more or less, in one repository:
 *    · `main`, which declares 0.1.4-dev.0; `main-moved`, one commit past it;
 *    · `version/0.1.4`, the version pull request, and `version/0.1.5-dev.0` on it;
 *    · `more/…`, the version pull request and one commit more (`more/submodule` adds a submodule
 *      and a `.gitmodules` that says to ignore it), and `fewer/lock`, which leaves the lockfile out. */
function releases(): string {
  const root = folder();
  gitIn(root, "init", "-q", "-b", "main");
  packageAt(root, "0.1.4-dev.0");
  writeFileSync(join(root, "app.ts"), "export const answer = 42;\n");
  committed(root, "the panel, before its release");
  gitIn(root, "switch", "-q", "-c", "main-moved");
  writeFileSync(join(root, "later.ts"), "export const later = true;\n");
  committed(root, "merged after the version branch was made");
  gitIn(root, "switch", "-q", "-c", "version/0.1.4", "main");
  declare(root, "0.1.4");
  committed(root, "The package declares 0.1.4");
  gitIn(root, "switch", "-q", "-c", "version/0.1.5-dev.0");
  declare(root, "0.1.5-dev.0");
  committed(root, "The package declares 0.1.5-dev.0");
  const more = (branch: string, change: () => void) => {
    gitIn(root, "switch", "-q", "-c", branch, "version/0.1.4");
    change();
    committed(root, `The package declares 0.1.4, and ${branch}`);
  };
  more("more/code", () => writeFileSync(join(root, "app.ts"), "export const answer = 43;\n"));
  more("more/dependency", () => rewritten(root, PACKAGE_FILE, (json) => void (json.dependencies!["left-pad"] = "^1.3.0")));
  more("more/lock", () => rewritten(root, LOCK_FILE, (json) => void ((json.packages!["node_modules/react"] as Record<string, string>).version = "19.0.1")));
  gitIn(root, "switch", "-q", "-c", "fewer/lock", "main");
  declare(root, "0.1.4");
  gitIn(root, "checkout", "main", "--", LOCK_FILE);
  committed(root, "The package declares 0.1.4, with the lockfile left behind");
  gitIn(root, "switch", "-q", "-c", "more/submodule", "version/0.1.4");
  writeFileSync(join(root, ".gitmodules"), '[submodule "lib"]\n\tpath = lib\n\turl = https://example.invalid/lib.git\n\tignore = all\n');
  gitIn(root, "add", "--", ".gitmodules");
  gitIn(root, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},lib`);
  gitIn(root, "commit", "-q", "-m", "The package declares 0.1.4, and a submodule to be ignored");
  gitIn(root, "switch", "-q", "--detach", "main");
  return root;
}

const PACKAGE_FILE = "package.json";
const LOCK_FILE = "package-lock.json";

describe("the review of one of the release's own pull requests", () => {
  const own = (root: string, head: string, { base = "main", title = "The package declares 0.1.4", branch = "version/0.1.4" } = {}) =>
    ownPullRequest(title, branch, gitIn(root, "rev-parse", base), gitIn(root, "rev-parse", head), { root });

  it("finds nothing more in the version pull request the release writes", () => {
    expect(own(releases(), "version/0.1.4")).toEqual({ version: "0.1.4", problems: [] });
  });

  it("finds nothing more in the development version's", () => {
    expect(own(releases(), "version/0.1.5-dev.0", { base: "version/0.1.4", title: "The package declares 0.1.5-dev.0", branch: "version/0.1.5-dev.0" })).toEqual({ version: "0.1.5-dev.0", problems: [] });
  });

  it("reads a version pull request main moved past from its merge base, as GitHub compares it", () => {
    expect(own(releases(), "version/0.1.4", { base: "main-moved" }).problems).toEqual([]);
  });

  it.each([
    ["more/code", "it changes `app.ts`, which the release does not write"],
    ["more/dependency", "`package.json` changes more than its version, or sets it to another version than 0.1.4"],
    ["more/lock", "`package-lock.json` changes more than its version, or sets it to another version than 0.1.4"],
    ["fewer/lock", "it does not change `package-lock.json`, where the release writes 0.1.4"],
  ])("names what %s holds more or less", (head, said) => {
    expect(own(releases(), head).problems).toEqual([said]);
  });

  it("names a submodule its own .gitmodules says to ignore, standing at its head as the review's checkout does", () => {
    const root = releases();
    gitIn(root, "switch", "-q", "--detach", "more/submodule");
    expect(own(root, "more/submodule").problems).toEqual(["it adds `.gitmodules`, which the release does not write", "it adds `lib`, which the release does not write"]);
  });

  it("names each file of a pull request that says another version than it writes", () => {
    expect(own(releases(), "version/0.1.4", { title: "The package declares 0.1.5", branch: "version/0.1.5" })).toEqual({
      version: "0.1.5",
      problems: ["`package.json` changes more than its version, or sets it to another version than 0.1.5", "`package-lock.json` changes more than its version, or sets it to another version than 0.1.5"],
    });
  });

  it("names a branch that is not its version's", () => {
    expect(own(releases(), "version/0.1.4", { branch: "fix/the-version" }).problems).toEqual(["its branch is `fix/the-version`, where the release writes `version/0.1.4`"]);
  });

  it.each(["Fix the version", "The package declares 0.1.4-rc.1", "The package declares 0.1.4 (#347)"])("reads nothing for a title that is not a release's own: %s", (title) => {
    const { run, calls } = scripted([]);
    expect(ownPullRequest(title, "version/x", "a".repeat(40), "b".repeat(40), { run }).problems).toEqual([
      `its title, ${JSON.stringify(title)}, is not \`The package declares x.y.z\` or \`The package declares x.y.z-dev.0\``,
    ]);
    expect(calls).toEqual([]);
  });

  it.each([
    ["main", "b".repeat(40)],
    ["a".repeat(40), "--output=x"],
    ["A".repeat(40), "b".repeat(40)],
  ])("asks git nothing about a base %s or a head %s that is not a commit id", (base, head) => {
    const { run, calls } = scripted([]);
    expect(() => ownPullRequest("The package declares 0.1.4", "version/0.1.4", base, head, { run })).toThrow(/have to be commit ids/);
    expect(calls).toEqual([]);
  });

  it("reports what was read, and each thing it found", () => {
    const passed = ownReport("0.1.4", []);
    expect(passed.verdict).toBe("pass");
    expect(passed.report.startsWith(`**Verdict: pass.** One of the release's own pull requests, which holds exactly what #${SCOPE} lists for \`0.1.4\``)).toBe(true);
    expect(passed.report).toContain("without the model");
    expect(passed.report).toContain("CI is not read here");
    const refused = ownReport("0.1.4", ["one thing", "another"]);
    expect(refused.verdict).toBe("changes_requested");
    expect(refused.report).toContain("This one does not:\n\n- one thing\n- another\n\n");
  });

  it("writes the verdict and the report as the review's outputs: key=value lines, the report one line of JSON", () => {
    const root = releases();
    const said: string[] = [];
    const write = vi.spyOn(process.stdout, "write").mockImplementation((text) => (said.push(String(text)), true));
    try {
      expect(main(["own", "--root", root, "--title", "The package declares 0.1.4", "--branch", "version/0.1.4", "--base", gitIn(root, "rev-parse", "main"), "--head", gitIn(root, "rev-parse", "version/0.1.4")], {})).toBe(0);
    } finally {
      write.mockRestore();
    }
    const [verdictLine, reportLine, ...rest] = said.join("").split("\n");
    expect(verdictLine).toBe("verdict=pass");
    expect(JSON.parse(reportLine!.replace(/^report=/, ""))).toBe(ownReport("0.1.4", []).report);
    expect(rest).toEqual([""]);
  });
});

interface ReviewStep extends Omit<Step, "with"> { with?: Record<string, string | boolean | number> }
const review = parse(readFileSync(new URL("../.github/workflows/opus-semantic-review.yml", import.meta.url), "utf8")) as {
  env: Record<string, string>;
  jobs: Record<string, { outputs: Record<string, string>; steps: ReviewStep[] }>;
};
const reviewStep = (name: string) => review.jobs.review!.steps.find((step) => step.name === name)!;

describe("the review's workflow, for one of the release's own pull requests", () => {
  it("knows the release App's bot by its name", () => {
    expect(review.env.RELEASE_APP).toBe(RELEASE_BOT);
  });

  it("checks it with this workflow's own script before the model is installed, and takes its verdict", () => {
    const names = review.jobs.review!.steps.map((step) => step.name ?? "");
    const order = ["Read the PR tree", "Is this one of the release's own pull requests", "Read the release's script from this workflow's commit", "Set up the Node the release's script runs on", "Check the release's own pull request by its contents", "Install verified Claude Code", "Review with Opus"].map((name) => names.indexOf(name));
    expect(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1]!))).toBe(true);
    expect(reviewStep("Read the PR tree").with?.["fetch-depth"]).toBe(0);
    expect(reviewStep("Read the release's script from this workflow's commit").with).toEqual({
      path: "trusted", "sparse-checkout": "scripts/nightly-release.ts\n.nvmrc\n", "sparse-checkout-cone-mode": false, "persist-credentials": false,
    });
    expect(reviewStep("Set up the Node the release's script runs on").uses).toMatch(/^actions\/setup-node@[0-9a-f]{40}$/);
    expect(reviewStep("Set up the Node the release's script runs on").with).toEqual({ "node-version-file": "trusted/.nvmrc" });
    for (const name of ["Read the release's script from this workflow's commit", "Set up the Node the release's script runs on", "Check the release's own pull request by its contents"]) {
      expect(reviewStep(name).if).toBe("steps.own.outputs.own == 'true'");
    }
    for (const name of ["Install verified Claude Code", "Review with Opus"]) {
      expect(reviewStep(name).if).toBe("steps.need.outputs.needed == 'true' && steps.own.outputs.own != 'true'");
    }
    expect(review.jobs.review!.outputs.verdict).toBe("${{ steps.contents.outputs.verdict || steps.opus.outputs.verdict }}");
    expect(review.jobs.review!.outputs.report).toBe("${{ steps.contents.outputs.report || steps.opus.outputs.report }}");
  });
});

// The two steps' own scripts, run by bash as the runner runs them. Linux only, which is where the
// workflow runs: a Windows machine's `bash` may be anything.
describe.skipIf(process.platform === "win32")("the review's steps, for one of the release's own pull requests", () => {
  /** A step's script, with `gh api` answering pull request 9 from `pull`, its outputs read back. */
  function ran(name: string, env: Record<string, string>, pull?: unknown) {
    const work = folder();
    const answer = join(work, "pull.json");
    writeFileSync(answer, JSON.stringify(pull ?? {}));
    const output = join(work, "github-output");
    writeFileSync(output, "");
    const done = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", `gh() { cat "$ANSWER"; }\n${reviewStep(name).run}`], {
      cwd: env.CWD ?? work,
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: work, RUNNER_TEMP: work, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: REPO, PR_NUMBER: "9", RELEASE_APP: review.env.RELEASE_APP!, ANSWER: answer, ...env },
    });
    const outputs = Object.fromEntries(readFileSync(output, "utf8").split("\n").filter(Boolean).map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
    return { done, outputs };
  }

  const pull = (more: { login?: string; type?: string; branch?: string; into?: string; repo?: string; head?: string } = {}) => ({
    number: 9, title: "The package declares 0.1.4",
    user: { login: more.login ?? RELEASE_BOT, type: more.type ?? "Bot" },
    head: { ref: more.branch ?? "version/0.1.4", sha: more.head ?? "c".repeat(40), repo: { full_name: more.repo ?? REPO } },
    base: { ref: more.into ?? "main", sha: "d".repeat(40) },
  });
  const isItOwn = (more: Parameters<typeof pull>[0] = {}) => ran("Is this one of the release's own pull requests", { HEAD_SHA: "c".repeat(40), DEFAULT_BRANCH: "main" }, pull(more));

  it("says one of the release's own is, with what the check reads", () => {
    const { done, outputs } = isItOwn();
    expect(done.status, done.stderr).toBe(0);
    expect(outputs).toEqual({ own: "true", title: "The package declares 0.1.4", branch: "version/0.1.4", base: "d".repeat(40) });
  });

  it.each([
    ["a person's", { login: "ana", type: "User" }],
    ["not a bot", { type: "User" }],
    ["the factory's", { login: "beeverforge-oss[bot]" }],
    ["not a version branch", { branch: "fix/the-version" }],
    ["into a release branch", { into: "release/0.1" }],
    ["from a fork", { repo: "someone/fork" }],
  ])("leaves %s pull request to the model", (_who, more) => {
    const { done, outputs } = isItOwn(more);
    expect(done.status, done.stderr).toBe(0);
    expect(outputs).toEqual({ own: "false" });
  });

  it("reviews nothing of a pull request that moved", () => {
    const { done, outputs } = isItOwn({ head: "e".repeat(40) });
    expect(done.status).toBe(1);
    expect(done.stdout).toContain("The PR changed while the review was starting.");
    expect(outputs).toEqual({});
  });

  it.each([
    ["version/0.1.4", "pass"],
    ["more/code", "changes_requested"],
  ])("checks %s with the script beside the checkout: %s", (head, verdict) => {
    const work = folder();
    const source = releases();
    mkdirSync(join(work, "trusted", "scripts"), { recursive: true });
    copyFileSync(new URL("./nightly-release.ts", import.meta.url), join(work, "trusted", "scripts", "nightly-release.ts"));
    symlinkSync(source, join(work, "source"));
    const { done, outputs } = ran("Check the release's own pull request by its contents", {
      CWD: work, HEAD_SHA: gitIn(source, "rev-parse", head), TITLE: "The package declares 0.1.4", BRANCH: "version/0.1.4", BASE_SHA: gitIn(source, "rev-parse", "main"),
    });
    expect(done.status, done.stderr).toBe(0);
    expect(outputs.verdict).toBe(verdict);
    expect(JSON.parse(outputs.report!).startsWith(`**Verdict: ${verdict === "pass" ? "pass" : "changes requested"}.**`)).toBe(true);
    expect(done.stdout).toContain(`#9 is one of the release's own pull requests: verdict=${verdict}`);
  });
});
