// What the nightly release decides, and the version it writes (#217).
//
// `.github/workflows/nightly-release.yml` releases `main` every night, as docs/RELEASING.md says:
// the next patch of the last final tag, when anything merged since it. This file is every decision
// of that workflow, each a function a test can ask, and every call to GitHub or git goes through
// one `run` a test replaces:
//
//   due        does this run take tonight: the night's first after 02:00 in Lisbon, or a person's
//   plan       is there a release, which version, and since which release: none while the ruleset
//              `release freeze` is on
//   go         whose go the run has: the night's, an admin's, or a release manager's to wait for
//   rerun      a job that writes has a go decided in this attempt of the run
//   ci         `main`'s CI is green on the commit the release starts from, a red one run again once
//   open       one of the release's own pull requests, opened or brought up to date
//   wait       every check of its head passed, and the review did
//   merge      merged, unless `main` moved under a version that is tagged next
//   push       a tag pushed, trying again what the network drops
//   published  `release.yml` published the tag, and the release is Latest
//   next-dev   the development version `main` declares after a release
//   declare    a version written in package.json and package-lock.json
//
// THE CORE'S DESIGN (`scripts/nightly_release.py` in beeverforge-oss), with what the panel has. No
// fragments and no CHANGELOG.md: GitHub's generated notes list what merged. No hotfix kind: with no
// fragment, nothing says that a patch carries only fixes. No upgrade rehearsal: the panel's image
// holds no state to upgrade.
//
// WHY `open`, `wait` AND `merge` ARE THREE COMMANDS where the core has one. The release App's token
// lasts one hour, and a pull request's checks here can last longer: CI runs the browser suite on
// Windows, and the review starts when CI's `check` passed. So the workflow waits with its own
// token, and makes an App token just before opening and just before merging. Neither can be the
// workflow's own token: a pull request it opens starts no CI, and a merge it makes starts no CI on
// `main`, which the next night's plan then finds missing.
//
// A COMMAND THAT STOPS SAYS WHY TWICE: as an error in the run's log, and as the step's output
// `stopped`, which the workflow writes in an issue. A red run alone says that a night did not
// release, and not why.
//
// Node's own modules only, run by Node's type stripping (`node scripts/nightly-release.ts`): the
// plan runs before anything is installed.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Where the package declares its version: both files, the same version. */
export const PACKAGE = "package.json";
export const LOCK = "package-lock.json";

/** The hour of the nightly release, where the maintainers live. */
export const ZONE = "Europe/Lisbon";
export const HOUR = 2;

/** The workflow's one cron line: minute 17 of every hour from 01:00 to 09:00 UTC. GitHub starts a
 *  scheduled run late when it is busy, or never (the core's #906), so the night asks nine times
 *  and the first run after 02:00 in Lisbon takes it. Since the night's trigger (#307) these runs
 *  are its fallback. A test holds this to the workflow. */
export const CRONS: readonly string[] = ["17 1-9 * * *"];

/** The repository variable that names the night's trigger's account, and the actor of a dispatch
 *  made with a workflow's own token, which it may never name (`byTheTrigger`). A test holds the
 *  variable to the workflow. */
export const TRIGGER_VARIABLE = "NIGHTLY_TRIGGER";
export const OWN_TOKEN = "github-actions[bot]";

/** The workflow's file, and the job and step `due` looks for in its runs: a run whose plan step
 *  ran went past `due` and took its night. A test holds the three to the workflow. */
export const WORKFLOW_FILE = "nightly-release.yml";
export const PLAN_JOB = "what tonight releases";
export const PLAN_STEP = "is there a release, and which";

export const CI_WORKFLOW = "ci.yml";
export const RELEASE_WORKFLOW = "release.yml";

/** The check `main`'s ruleset requires from the BeeverForge Verification Lab (BVL), and the GitHub Apps
 *  that may write it: a check of that name from anybody else is not the review.
 *
 *  TWO APPS, WHILE THE REVIEWS MOVE from one installation of the BVL to the other, each with an App of
 *  its own. The ruleset names one of them, and GitHub merges on that one alone: a release has to go out
 *  the night before the ruleset changes and the night after. */
export const REVIEW = "BVL PANEL Review";
export const REVIEW_APPS: readonly string[] = ["bvl-beeverforge", "beeverforge-verification-lab"];
/** The check a release's pull request waits for BY NAME, so it is not called green before CI has
 *  started: `ci.yml`'s `check`, which passes only when every job of CI did. */
export const EXPECTED: readonly string[] = ["check"];
/** The conclusions of a check that did not fail. */
export const PASSED: readonly string[] = ["success", "skipped", "neutral"];

/** `merge` exits with this when `main` moved while the version pull request was checked. */
export const MOVED = 3;

/** The environment that holds the App's key, which a night and an admin's start go straight to,
 *  and the one where any other start waits for the team below (docs/RELEASING.md, "One-time setup"). */
export const ENVIRONMENT = "release";
export const BY_HAND = "release-by-hand";
export const MANAGERS = "release-managers";

/** The tag ruleset that stops every release while it is enabled, whoever starts it. */
export const FREEZE = "release freeze";

/** The issue that says what a release's own pull requests may contain. Each names it with a closing
 *  word, because that is how the review finds the scope it reads a pull request against, and nobody
 *  writes an issue at 02:00. The first merge closes it; a closed issue stays their scope. */
export const SCOPE = 218;

const FINAL_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const FINAL = /^(\d+)\.(\d+)\.(\d+)$/;
const CANDIDATE = /^\d+\.\d+\.\d+-rc\.\d+/;
/** A version the package may declare: a final, a candidate, or a development version. */
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** The release's own pull requests, which the App opens and merges by squash. */
const OWN = /^The package declares \S+ \(#\d+\)$/;

/** The release cannot be made, and somebody has to look: the run fails with this text. */
export class Stop extends Error {}
/** `main` moved while the version pull request was checked: nothing merged. */
export class Moved extends Error {}

/** Runs a command and gives what it printed; a failure is a `Stop`. */
export type Run = (command: string[]) => string;

// ── the night ────────────────────────────────────────────────────────────────────────────────────

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** The date and time Lisbon's clocks show at `t`. */
function wall(t: number) {
  const parts = Object.fromEntries(wallClock.formatToParts(new Date(t)).map((part) => [part.type, part.value]));
  return { year: +parts.year!, month: +parts.month!, day: +parts.day!, hour: +parts.hour!, minute: +parts.minute!, second: +parts.second! };
}

/** How far Lisbon's clocks are ahead of UTC at `t`: none in winter, an hour in summer. */
function offset(t: number): number {
  const w = wall(t);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(t / 1000) * 1000;
}

/** When it is 02:00 in Lisbon on a date. That happens once on every date: the clocks move at 01:00
 *  UTC, so in spring 02:00 is the first minute of summer time, and in autumn the hour that repeats
 *  is the one before it. */
function twoOClock(year: number, month: number, day: number): number {
  const guess = Date.UTC(year, month - 1, day, HOUR);
  const first = guess - offset(guess);
  return guess - offset(first);
}

/** The start of the night `now` is in: the last 02:00 in Lisbon at or before it. */
export function nightOf(now: Date): Date {
  const w = wall(now.getTime());
  const today = twoOClock(w.year, w.month, w.day);
  if (today <= now.getTime()) return new Date(today);
  const before = new Date(Date.UTC(w.year, w.month - 1, w.day - 1));
  return new Date(twoOClock(before.getUTCFullYear(), before.getUTCMonth() + 1, before.getUTCDate()));
}

/** The date of a night, as Lisbon names it. */
function nightDate(night: Date): string {
  const w = wall(night.getTime());
  return `${w.year}-${String(w.month).padStart(2, "0")}-${String(w.day).padStart(2, "0")}`;
}

/** Whether a run created at `now` takes its night: no run in `taken`, the times other runs of this
 *  workflow went past `due`, is in the same night. `schedule` is the cron line that started a
 *  scheduled run, and has to be one `CRONS` knows; the night's trigger's run has none (`null`). */
export function due(schedule: string | null, now: Date, taken: Date[]): boolean {
  if (schedule !== null && !CRONS.includes(schedule)) {
    throw new Stop(
      `the cron line \`${schedule}\` is not one this script knows (${CRONS.join(", ")}): the workflow's schedule and \`CRONS\` in scripts/nightly-release.ts changed apart`,
    );
  }
  const night = nightOf(now).getTime();
  return !taken.some((when) => night <= when.getTime());
}

/** The night before `now`'s, when no run in `taken` went past `due` in it: a night GitHub started
 *  no run of, or none that could ask. */
export function missed(now: Date, taken: Date[]): string | null {
  const tonight = nightOf(now).getTime();
  const before = nightOf(new Date(tonight - 1000));
  if (taken.some((when) => before.getTime() <= when.getTime() && when.getTime() < tonight)) return null;
  return nightDate(before);
}

/** What `due` writes for a run held to its night: whether it releases, and the night before it
 *  missed, if any. */
export function verdict(schedule: string | null, now: Date, taken: Date[]): string {
  if (!due(schedule, now, taken)) return "due=false\nmissed=\n";
  return `due=true\nmissed=${missed(now, taken) ?? ""}\n`;
}

/** Whether this run is the night's trigger's (#307, #319): the first attempt of a
 *  `workflow_dispatch` whose actor is the login `trigger`, the repository variable
 *  `NIGHTLY_TRIGGER`, names: the bot of the trigger's GitHub App, `<app-slug>[bot]`.
 *
 *  GITHUB'S SCHEDULER IS LATE, OR ABSENT: it has created one of the nine scheduled runs a night, 7
 *  to 14 hours late, and on some days none. So a scheduled function (`beeverforge-infra`,
 *  `distribution/aws`) calls `workflow_dispatch` at 02:05 in Lisbon as a GitHub App of its own,
 *  whose one permission is `Actions: Read and write`, and that run is the night's as a scheduled
 *  run's first attempt is: `due` holds it to one run a night, and `go` lets it through.
 *
 *  A DISPATCH IS ANYBODY'S WHO CAN WRITE HERE, and only the actor's login tells the App from a
 *  person. The login is a variable: empty until an admin names the App's bot, and empty is no
 *  trigger, so every run decides what it decided before. Only an admin can set a repository
 *  variable, the role whose start is a go anyway.
 *
 *  THE FIRST ATTEMPT ONLY: a run started again is the start of whoever started it again, as a
 *  scheduled run started again is.
 *
 *  IN ANY LETTER CASE: GitHub's logins are, and the variable may be typed as a profile shows it.
 *
 *  NEVER THE WORKFLOW'S OWN TOKEN. `github-actions[bot]` is the actor of a dispatch made with any
 *  workflow's `GITHUB_TOKEN`, which a workflow pushed to any branch can make: naming it would let
 *  anybody who can write here start a night that waits for nobody. So every run stops while the
 *  variable names it, the night's included: the mistake is said on the first night, in the issue a
 *  night that could not start writes in, and not found when somebody's workflow uses it. */
export function byTheTrigger(event: string, attempt: number, actor: string, trigger: string): boolean {
  const named = trigger.trim().toLowerCase();
  if (named === OWN_TOKEN) {
    throw new Stop(
      `the repository variable \`${TRIGGER_VARIABLE}\` names \`${trigger.trim()}\`, the actor of a dispatch made with any workflow's own token, so any workflow could start a night that waits for nobody. Nothing is released until an admin sets it to the bot of the night's trigger's App, \`<app-slug>[bot]\`, or empties it (docs/RELEASING.md, "One-time setup")`,
    );
  }
  return event === "workflow_dispatch" && attempt === 1 && named !== "" && actor.trim().toLowerCase() === named;
}

/** What `due` writes for this run.
 *
 *  A SCHEDULED RUN AND THE NIGHT'S TRIGGER'S RUN ARE HELD TO THEIR NIGHT: the first of them created
 *  after 02:00 in Lisbon takes it, and names a night before that no run took. A scheduled run's
 *  cron line has to be one `CRONS` knows; the trigger's run has none. A run a person started is
 *  always due, and asks nothing: they chose when.
 *
 *  THIS RUN IS PLACED BY WHEN IT WAS CREATED, as `wentPast` places every other one: a run created
 *  at 01:17 in Lisbon that waits past 02:00 for a runner is the night before's. */
export function tonight(
  event: string,
  attempt: number,
  actor: string,
  { trigger = "", schedule = "", runId, repo, run = command }: { trigger?: string; schedule?: string; runId: number; repo: string; run?: Run },
): string {
  if (!event) throw new Stop("the event that started this run is missing, so nothing says whether it is held to a night");
  const triggered = byTheTrigger(event, attempt, actor, trigger);
  if (event !== "schedule" && !triggered) return "due=true\nmissed=\n";
  const created = createdAt(runId, { repo, run });
  const since = nightOf(new Date(nightOf(created).getTime() - 1000));
  return verdict(triggered ? null : schedule, created, wentPast(since, runId, { repo, run }));
}

interface Step {
  name?: string;
  status?: string;
  conclusion?: string | null;
}

/** When GitHub created a run of this repository. */
export function createdAt(runId: number, { repo, run = command }: { repo: string; run?: Run }): Date {
  const found: { created_at: string } = JSON.parse(run(["gh", "api", `repos/${repo}/actions/runs/${runId}`]));
  return new Date(found.created_at);
}

function wentPastStep(step: Step): boolean {
  if (step.status === "in_progress") return true;
  return step.status === "completed" && step.conclusion != null && step.conclusion !== "skipped";
}

/** When each run of this workflow created since `since`, other than this one, went past `due`: its
 *  plan step ran, in any attempt, whatever started it: the schedule, the night's trigger or a
 *  person. A run that stopped at `due` did not take its night. A night has nine scheduled runs at
 *  most, the trigger's and a few by hand, and `since` is one night back, so one page of a hundred
 *  holds them. */
export function wentPast(since: Date, thisRun: number, { repo, run = command }: { repo: string; run?: Run }): Date[] {
  const after = since.toISOString().replace(/\.\d{3}Z$/, "Z");
  const listed: { workflow_runs?: { id: number; created_at: string }[] } = JSON.parse(
    run(["gh", "api", `repos/${repo}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=100&created=%3E%3D${after}`]),
  );
  const found: Date[] = [];
  for (const other of listed.workflow_runs ?? []) {
    if (other.id === thisRun) continue;
    const jobs: { jobs?: { name?: string; steps?: Step[] }[] } = JSON.parse(
      run(["gh", "api", `repos/${repo}/actions/runs/${other.id}/jobs?filter=all&per_page=100`]),
    );
    const planned = (jobs.jobs ?? [])
      .filter((job) => job.name === PLAN_JOB)
      .some((job) => (job.steps ?? []).some((step) => step.name === PLAN_STEP && wentPastStep(step)));
    if (planned) found.push(new Date(other.created_at));
  }
  return found.sort((a, b) => a.getTime() - b.getTime());
}

// ── the go ───────────────────────────────────────────────────────────────────────────────────────

interface Reviewer {
  type?: string;
  reviewer?: { slug?: string; login?: string };
}

/** Whose go the run has: the environment the job `go` names, and how the run started.
 *
 *  THE NIGHT STARTS ITSELF: the first attempt of a scheduled run is nobody's start. A scheduled run
 *  somebody starts AGAIN is that person's: `due` does not count the run it is asked in, so the run
 *  would release in the middle of the afternoon.
 *
 *  THE NIGHT'S TRIGGER STARTS IT TOO: the first attempt of its dispatch (`byTheTrigger`) is the
 *  night's, as a scheduled run's is, and asks nothing. Any later attempt of it, and a dispatch by
 *  anybody else, is the start of whoever made it, as below.
 *
 *  AN ADMIN'S START IS A GO: the ruleset `release tag creation` lets the admin role tag by hand.
 *
 *  ANYBODY ELSE'S START WAITS FOR A RELEASE MANAGER. Being able to write here is not being allowed
 *  to tag, and the App would tag for whoever started the run. The workflow's token cannot read a
 *  team's members, so GitHub asks the team: the job `go` names `release-by-hand`, whose required
 *  reviewers are the team. A role that cannot be read is not an admin's.
 *
 *  THAT ENVIRONMENT IS READ BEFORE ANY JOB NAMES IT. GitHub creates an environment a job names and
 *  nobody made, with no rule at all, and the wait for a go would be no wait. */
export function go(event: string, attempt: number, actor: string, { repo, trigger = "", run = command }: { repo: string; trigger?: string; run?: Run }) {
  // Asked first: a variable that names the workflow's own token stops every run, a night's too.
  const triggered = byTheTrigger(event, attempt, actor, trigger);
  if (event === "schedule" && attempt === 1) return { go: ENVIRONMENT, started: "by itself" };
  if (triggered) return { go: ENVIRONMENT, started: `by the night's trigger, ${actor}, the account the variable \`${TRIGGER_VARIABLE}\` names` };
  let admin = false;
  try {
    const role: { permission?: string } = JSON.parse(run(["gh", "api", `repos/${repo}/collaborators/${actor}/permission`]));
    admin = role?.permission === "admin";
  } catch {
    admin = false;
  }
  if (admin) return { go: ENVIRONMENT, started: `by hand, by ${actor}, an admin of this repository` };
  const cannot = `${actor} started this release by hand and is not an admin of this repository, so it waits for a release manager's go in the environment \`${BY_HAND}\`; but that environment `;
  const setup = `. Nothing is released (docs/RELEASING.md, "One-time setup")`;
  let rules: { protection_rules?: { type?: string; reviewers?: Reviewer[] }[] | null };
  try {
    rules = JSON.parse(run(["gh", "api", `repos/${repo}/environments/${BY_HAND}`]));
  } catch (error) {
    throw new Stop(`${cannot}could not be read (${said(error)})${setup}`);
  }
  const asked = (rules?.protection_rules ?? [])
    .filter((rule) => rule.type === "required_reviewers")
    .flatMap((rule) => rule.reviewers ?? [])
    .map((reviewer) => `${reviewer.type} ${reviewer.reviewer?.slug ?? reviewer.reviewer?.login}`)
    .sort();
  if (!asked.length) throw new Stop(`${cannot}asks nobody for a review, and would let anybody through${setup}`);
  if (asked.length !== 1 || asked[0] !== `Team ${MANAGERS}`) {
    throw new Stop(`${cannot}asks ${asked.join(", ")} for a review, and not the team \`${MANAGERS}\` alone${setup}`);
  }
  return { go: BY_HAND, started: `by hand, by ${actor}: a release manager lets it through, in the environment \`${BY_HAND}\`` };
}

/** Whether a job that writes has a go in this attempt of the run: what it says in the log, or a
 *  `Stop`. `given` is the attempt the go was DECIDED in: the attempt `plan`'s step `go` ran in,
 *  which read who started it and chose the environment the job `go` waits in.
 *
 *  A RE-RUN DOES NOT ASK FOR THE GO AGAIN (the reviews of #219). GitHub runs again only the jobs a
 *  person picks, or the ones that failed, and the jobs after them; a job before them is not run,
 *  and its outputs are reused, a night's `go=release` with them. Re-running failed `version` or
 *  `tag` jobs, or the job `go` alone, would then let the App merge and tag for anybody who can
 *  write here. The job `go` itself is no proof: run again alone, it goes straight through on the
 *  reused answer. So `given` is `plan`'s attempt, never the job `go`'s, and an attempt that did
 *  not decide its own go goes on only for an admin, whom the go lets straight through. Anybody
 *  else re-runs all jobs: `plan` asks who started it, and `go` waits for a release manager. A
 *  missing `given` is no go. */
export function rerunGo(attempt: number, given: number, actor: string, { repo, run = command }: { repo: string; run?: Run }): string {
  if (attempt === given) return `attempt ${attempt} decided its own go`;
  let admin = false;
  try {
    const role: { permission?: string } = JSON.parse(run(["gh", "api", `repos/${repo}/collaborators/${actor}/permission`]));
    admin = role?.permission === "admin";
  } catch {
    admin = false;
  }
  if (admin) return `attempt ${attempt} was started again by ${actor}, an admin of this repository, whose start is a go`;
  throw new Stop(
    `${actor} started attempt ${attempt} of this run again, and is not an admin of this repository; the go was decided in attempt ${given || "none"}, and re-running some of the jobs does not ask for it again. Nothing is written. Re-run all jobs instead, so a release manager is asked for the go (docs/RELEASING.md, "The night, by itself")`,
  );
}

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────

type Numbers = [number, number, number];

/** The highest final release among the tags, as numbers. A candidate is not a release. */
export function lastFinal(tags: string[]): Numbers | null {
  let last: Numbers | null = null;
  for (const tag of tags) {
    const found = FINAL_TAG.exec(tag.trim());
    if (!found) continue;
    const version: Numbers = [+found[1]!, +found[2]!, +found[3]!];
    if (!last || (version[0] - last[0] || version[1] - last[1] || version[2] - last[2]) > 0) last = version;
  }
  return last;
}

export interface Commit {
  sha: string;
  author: string;
  subject: string;
}

/** Every commit `main` took since `previous`, oldest first: its first parents, which are the
 *  squash merges of its pull requests. */
export function mergedCommits(previous: string, ref: string, { run = command }: { run?: Run } = {}): Commit[] {
  const printed = run(["git", "log", "--first-parent", "--reverse", "--format=%H%x09%an%x09%s", `${previous}..${ref}`]);
  return printed
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((parts) => parts.length >= 3)
    .map(([sha, author, ...subject]) => ({ sha: sha!, author: author!, subject: subject.join("\t") }));
}

/** The commits that are not the release's own: the App's "The package declares …". */
export function merges(commits: Commit[]): Commit[] {
  return commits.filter((commit) => !(commit.author.endsWith("[bot]") && OWN.test(commit.subject)));
}

export interface Plan {
  release: boolean;
  reason: string;
  version: string;
  previous: string;
  tag: string;
}

/** What tonight releases. `declared` is the version `main` declares, `tags` every tag of the
 *  repository, and `merged` what `main` took since the last release that is not the release's own. */
export function plan(declared: string, tags: string[], merged: Commit[]): Plan {
  const last = lastFinal(tags);
  if (!last) throw new Stop("the repository has no final release tag (vX.Y.Z), so there is no release to follow");
  const previous = `v${last.join(".")}`;
  const none = (reason: string): Plan => ({ release: false, reason, version: "", previous, tag: "" });
  if (FINAL.test(declared) && !tags.some((tag) => tag.trim() === `v${declared}`)) {
    throw new Stop(
      `\`main\` declares ${declared}, a final version, and there is no tag v${declared}: a release stopped after its version pull request merged. Finish it by hand (docs/RELEASING.md, "By hand", from the tag), or revert that pull request`,
    );
  }
  if (CANDIDATE.test(declared)) return none(`a candidate is being tried (\`main\` declares ${declared}), so the nightly release waits for its final`);
  if (!merged.length) return none(`nothing merged since ${previous} but the release's own pull requests`);
  // THE NIGHT IS NUMBERED AS A PATCH, whatever `main` carries (the core's #917): below 1.0 the
  // patch is the counter of the nights. A minor is a release made by hand.
  const version = `${last[0]}.${last[1]}.${last[2] + 1}`;
  const reason = `${merged.length} ${merged.length === 1 ? "merge" : "merges"} since ${previous}`;
  return { release: true, reason, version, previous, tag: `v${version}` };
}

/** Why nothing may be released now, or "": the tag ruleset `FREEZE` is enabled.
 *
 *  THE RULESET IS WHAT STOPS A RELEASE, this only reads it: enabled, it refuses every `v*` tag, the
 *  release App's too, and nobody bypasses it. A night that did not ask would merge its version pull
 *  request and fail at the tag, and `main` would declare a final version that has no tag.
 *
 *  WHAT IS NOT KNOWN IS NEVER "NOT FROZEN": rulesets that cannot be read, none of that name (it was
 *  renamed or deleted, and a renamed one still refuses the tag), or an enforcement this does not
 *  know, stops the release. Any token can read them: the repository is public. */
export function frozen({ repo, run = command }: { repo: string; run?: Run }): string {
  const setup = `so nothing says whether releases are frozen, and nothing is released (docs/RELEASING.md, "Freezing releases")`;
  let rulesets: { name?: string; target?: string; enforcement?: string }[];
  try {
    rulesets = JSON.parse(run(["gh", "api", `repos/${repo}/rulesets?targets=tag&per_page=100`]));
  } catch (error) {
    throw new Stop(`the repository's rulesets could not be read (${said(error)}), ${setup}`);
  }
  if (!Array.isArray(rulesets)) throw new Stop(`the repository's rulesets could not be read (GitHub's answer is not a list), ${setup}`);
  const found = rulesets.filter((one) => one?.name === FREEZE && one.target === "tag").map((one) => one.enforcement ?? "nothing");
  if (!found.length) throw new Stop(`the repository has no tag ruleset \`${FREEZE}\`, ${setup}`);
  if (found.includes("active")) {
    return `releases are frozen: the ruleset \`${FREEZE}\` is enabled, and refuses every release tag until an admin disables it (docs/RELEASING.md, "Freezing releases")`;
  }
  // `evaluate` only reports what the ruleset would have refused: it refuses nothing.
  const unknown = found.filter((one) => one !== "disabled" && one !== "evaluate");
  if (unknown.length) throw new Stop(`the ruleset \`${FREEZE}\` is \`${unknown.join(", ")}\`, which this script does not know, ${setup}`);
  return "";
}

/** The plan, unless releases are frozen. Asked only when there is something to release.
 *
 *  A FROZEN RUN ENDS GREEN, as one with nothing to release does: somebody decided it. Its plan step
 *  ran, so it took its night: lifting the freeze in the morning releases nothing by itself that day,
 *  and the next night does not name this one as missed. */
export function unlessFrozen(found: Plan, { repo, run = command }: { repo: string; run?: Run }): Plan {
  const why = found.release ? frozen({ repo, run }) : "";
  return why ? { release: false, reason: why, version: "", previous: found.previous, tag: "" } : found;
}

/** Stops a release that was frozen after its plan, before `what` writes anything more. */
function stopIfFrozen(what: string, repo: string, run: Run): void {
  const why = frozen({ repo, run });
  if (why) throw new Stop(`${why}. ${what}, and nothing was tagged: once it is lifted, start the release again`);
}

/** The version `main` declares after `version` is tagged from it: the next night's patch, as a
 *  development version, so a build of `main` never claims to be a release it is not. */
export function nextDevelopment(version: string): string {
  const found = FINAL.exec(version);
  if (!found) throw new Stop(`\`${version}\` is not a final version (x.y.z)`);
  return `${found[1]}.${found[2]}.${+found[3]! + 1}-dev.0`;
}

// ── the version ──────────────────────────────────────────────────────────────────────────────────

interface Lock {
  version?: string;
  packages?: Record<string, { version?: string }>;
}

/** Write `version` where the package declares it: `version` in package.json, and `version` and
 *  `packages[""].version` in package-lock.json, as `npm version <version> --no-git-tag-version`
 *  does. Both files are read first, and each must be written as npm writes it, so the change is
 *  those lines and nothing else. */
export function declare(root: string, version: string): void {
  if (!VERSION.test(version)) throw new Stop(`\`${version}\` is not a version the package can declare (x.y.z, x.y.z-rc.n or x.y.z-dev.n)`);
  const read = [PACKAGE, LOCK].map((file) => {
    const path = join(root, file);
    const text = readFileSync(path, "utf8");
    const json: Lock = JSON.parse(text);
    if (`${JSON.stringify(json, null, 2)}\n` !== text) {
      throw new Stop(`${file} is not written as npm writes it (two spaces, a newline at the end), so writing its version would change more than its version`);
    }
    return { path, json };
  });
  const [pkg, lock] = read as [{ path: string; json: Lock }, { path: string; json: Lock }];
  const itself = lock.json.packages?.[""];
  if (!itself) throw new Stop(`${LOCK} has no \`packages[""]\`, the package itself, to write the version in`);
  pkg.json.version = version;
  lock.json.version = version;
  itself.version = version;
  for (const { path, json } of read) writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);
}

/** The version package.json declares. */
export function declaredIn(text: string): string {
  const version = (JSON.parse(text) as Lock).version;
  if (!version) throw new Stop(`${PACKAGE} declares no version`);
  return version;
}

// ── the pull request's checks ────────────────────────────────────────────────────────────────────

export interface CheckRun {
  id: number;
  name: string;
  status?: string;
  conclusion?: string | null;
  started_at?: string | null;
  details_url?: string | null;
  app?: { slug?: string } | null;
}
export interface Checks {
  state: "waiting" | "green" | "red" | "refused";
  names: string[];
  failed: number[];
}

const later = (a: { started_at?: string | null; id: number }, b: { started_at?: string | null; id: number }) =>
  (a.started_at ?? "") > (b.started_at ?? "") || ((a.started_at ?? "") === (b.started_at ?? "") && a.id > b.id);

/** Whether a release's pull request may merge, from its head's check runs.
 *
 *  MORE THAN THE RULESET ASKS. `main` requires `check` and the review; a release also waits for
 *  every other check of its head, and for `EXPECTED` to exist before anything is called green.
 *
 *  THE LATEST RUN OF A NAME IS THE ONE READ: a check run again is listed twice.
 *
 *  `red` IS SAID ONLY WHEN NOTHING IS RUNNING, because a run still going cannot be run again, and
 *  `refused` at once: the review reads a head once. It ends as `failure` for changes requested and as
 *  `action_required` for an inconclusive review and for one that could not finish, and the release
 *  stops on each. `cancelled` is a review that a newer one of the same head replaced, so it is waited
 *  for. ONLY `success` IS A PASS: a review that was skipped, or that only comments, read nothing that
 *  lets a release through. */
export function checks(checkRuns: CheckRun[]): Checks {
  const latest = new Map<string, CheckRun>();
  let review: CheckRun | undefined;
  for (const run of checkRuns) {
    if (run.name === REVIEW) {
      if (REVIEW_APPS.includes(run.app?.slug ?? "") && (!review || later(run, review))) review = run;
      continue;
    }
    const held = latest.get(run.name);
    if (!held || later(run, held)) latest.set(run.name, run);
  }
  const verdict = review?.status === "completed" ? (review.conclusion ?? "") : "";
  if (verdict && verdict !== "success" && verdict !== "cancelled") return { state: "refused", names: [REVIEW], failed: [] };
  const unfinished = [...latest].filter(([, run]) => run.status !== "completed").map(([name]) => name).sort();
  unfinished.push(...EXPECTED.filter((name) => !latest.has(name)));
  if (unfinished.length) return { state: "waiting", names: unfinished, failed: [] };
  const red = [...latest].filter(([, run]) => !PASSED.includes(run.conclusion ?? ""));
  if (red.length) return { state: "red", names: red.map(([name]) => name).sort(), failed: red.map(([, run]) => run.id).sort((a, b) => a - b) };
  if (verdict !== "success") return { state: "waiting", names: [REVIEW], failed: [] };
  return { state: "green", names: [], failed: [] };
}

/** The description of a release's pull request. */
export function bodyOf(version: string, issue: string, where: string): string {
  const tracked = issue ? `, tracked in #${issue}` : "";
  const by = where ? ` Opened by the nightly release workflow: ${where}.` : "";
  // THE ONE CLOSING WORD OF THE DESCRIPTION, and never on the tracking issue, which the last job
  // closes after the tag.
  const scope = `Closes #${SCOPE}, the issue that says what a pull request of a release may contain: the review reads this one against it. The first release closed it, and it stays the scope of every such pull request.\n\n`;
  const lines =
    `- **Version:** \`version\` in \`${PACKAGE}\`, and \`version\` and \`packages[""].version\` in \`${LOCK}\`, set to \`${version}\`.\n` +
    `- **Nothing else changes.**\n`;
  if (!FINAL.test(version)) {
    return `The package declares \`${version}\`, the development version of the next night's patch${tracked} (docs/RELEASING.md, "Versions").${by}\n\n${scope}${lines}`;
  }
  return `Release ${version}${tracked}: the package declares \`${version}\`, and the merge commit is tagged \`v${version}\` (docs/RELEASING.md, "The night, by itself").${by}\n\n${scope}${lines}`;
}

// ── calls to GitHub and git ──────────────────────────────────────────────────────────────────────

/** The waits between the tries of a command the network can drop: four tries in all. */
export const WAITS: readonly number[] = [15, 30, 60];
/** What makes a `gh api` call one that writes. With none of them it is a GET. */
const WRITES = new Set(["-X", "--method", "-f", "--raw-field", "-F", "--field", "--input"]);

/** Whether a command can run twice with no other effect, so a dropped connection is worth a second
 *  try: it only reads, or it puts back what is there already. `git push` is one: the version branch
 *  is pushed by force with the same head, and a tag pushed already is found up to date. A command
 *  that writes is never run twice, as it could act twice. */
export function again(command: string[]): boolean {
  const [tool, verb, what] = command;
  if (tool === "git" && (verb === "fetch" || verb === "push")) return true;
  if (tool === "gh" && verb === "run" && (what === "list" || what === "view")) return true;
  return tool === "gh" && verb === "api" && !command.slice(2).some((word) => WRITES.has(word));
}

export type Spawn = (command: string[]) => { status: number | null; stdout: string; stderr: string };

const spawn: Spawn = ([file, ...args]) => {
  const done = spawnSync(file!, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: done.status, stdout: done.stdout ?? "", stderr: done.stderr ?? String(done.error ?? "") };
};

function pause(seconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);
}

const monotonic = () => performance.now() / 1000;

/** A `run` that runs `gh`, `git` or Node and gives what it printed. A command that fails stops the
 *  release with what it said, which never holds the token: that travels in the environment.
 *
 *  WHAT THE NETWORK DROPS IS TRIED AGAIN: a command `again` allows runs up to four times, 15, 30
 *  and 60 seconds apart, and each failed try is said in the log. At 02:00 nobody starts a run
 *  again, and one dropped connection would leave the night unreleased. */
export function commandWith(start: Spawn, wait: (seconds: number) => void): Run {
  return (command) => {
    const tries = again(command) ? WAITS.length + 1 : 1;
    const name = command.slice(0, 4).join(" ");
    let last = "";
    for (let tried = 1; tried <= tries; tried++) {
      const done = start(command);
      if (done.status === 0) return done.stdout;
      last = (done.stderr || done.stdout).trim().slice(-800);
      if (tried < tries) {
        const seconds = WAITS[tried - 1]!;
        console.error(`\`${name}\` failed (try ${tried} of ${tries}), trying again in ${seconds}s: ${last.slice(-300)}`);
        wait(seconds);
      }
    }
    throw new Stop(tries > 1 ? `\`${name}\` failed in ${tries} tries: ${last}` : `\`${name}\` failed: ${last}`);
  };
}

export const command: Run = commandWith(spawn, pause);

function said(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface Timing {
  sleep?: (seconds: number) => void;
  clock?: () => number;
  timeout?: number;
  poll?: number;
}

interface Listed {
  databaseId: number;
  status: string;
  conclusion: string;
  url: string;
  /** 1 for a run nobody ran again. */
  attempt: number;
}

/** The newest run of a workflow that `where` selects, or none yet. */
function listed(run: Run, repo: string, workflow: string, ...where: string[]): Listed | null {
  const found: Listed[] = JSON.parse(run(["gh", "run", "list", "--repo", repo, "--workflow", workflow, ...where, "--json", "databaseId,status,conclusion,url,attempt"]) || "[]");
  return found.reduce<Listed | null>((newest, one) => (!newest || one.databaseId > newest.databaseId ? one : newest), null);
}

/** How a CI run ends when a job of it failed or ran out of time, which is what a rerun can mend. One
 *  that somebody cancelled stays as they left it. */
const RED: readonly string[] = ["failure", "timed_out"];

/** The address of `main`'s CI run on `sha`, once it is green. A release starts from a commit whose
 *  CI passed, so anything else stops it, and the jobs that failed are named.
 *
 *  ONE RERUN, as a release's own pull request has (`waitGreen`) and as the core's night has: a test
 *  that fails now and then should not cost a night. It is one FOR THE COMMIT and not for each run of
 *  this workflow: only a CI still in its first attempt is run again, so one a person ran again, or an
 *  earlier run of this did, is taken at its word. The rerun has what is left of the same `timeout`,
 *  so that both fit in the job, and with nothing left of it none is started.
 *
 *  A RERUN GITHUB REFUSES DOES NOT HIDE WHY THE NIGHT STOPPED: CI is read once more, because somebody
 *  may have run it again a moment before, and the reason still names the jobs that failed. */
export function ciGreen(sha: string, { repo, run = command, sleep = pause, clock = monotonic, timeout = 3600, poll = 30 }: { repo: string; run?: Run } & Timing): string {
  const deadline = clock() + timeout;
  let reran = false;
  let refused = "";
  for (;;) {
    const found = listed(run, repo, CI_WORKFLOW, "--commit", sha, "--event", "push");
    const first = found?.attempt === 1;
    const late = clock() >= deadline;
    if (found && RED.includes(found.conclusion) && first && !refused && !late) {
      // Listed again after the rerun, it is the failure being replaced: GitHub can take a moment.
      if (!reran) {
        console.error(`\`main\`'s CI failed on ${sha}, so its failed jobs run again once: ${found.url}`);
        reran = true;
        try {
          run(["gh", "run", "rerun", String(found.databaseId), "--repo", repo, "--failed"]);
        } catch (error) {
          if (!(error instanceof Stop)) throw error;
          refused = error.message;
        }
      }
    } else if (found && found.status === "completed") {
      if (found.conclusion === "success") return found.url;
      const view: { jobs: { name: string; conclusion?: string }[] } = JSON.parse(run(["gh", "run", "view", String(found.databaseId), "--repo", repo, "--json", "jobs"]));
      const failed = view.jobs.filter((job) => !PASSED.includes(job.conclusion ?? "")).map((job) => job.name).sort();
      throw new Stop(`\`main\`'s CI is not green on ${sha}, so nothing is released from it. Not passed${first ? "" : ", after a rerun"}: ${failed.join(", ") || found.conclusion}. ${found.url}${first && refused ? ` They could not be run again: ${refused}` : ""}`);
    }
    if (late) {
      throw new Stop(found ? `\`main\`'s CI on ${sha} did not finish within ${timeout} seconds${reran ? ", its rerun included" : ""}. ${found.url}` : `no CI run was found for ${sha} on \`main\``);
    }
    sleep(poll);
  }
}

/** The address of the release workflow's run for `tag`, once it passed and the release is Latest.
 *  A release from `main` is the highest version, so it is Latest. */
export function published(tag: string, { repo, run = command, sleep = pause, clock = monotonic, timeout = 5400, poll = 30 }: { repo: string; run?: Run } & Timing): string {
  const deadline = clock() + timeout;
  let found: Listed | null = null;
  for (;;) {
    found = listed(run, repo, RELEASE_WORKFLOW, "--branch", tag, "--event", "push");
    if (found && found.status === "completed") {
      if (found.conclusion !== "success") {
        throw new Stop(
          `the release workflow did not pass for ${tag}. The tag exists, so that version is used up: never push it again (docs/RELEASING.md, "When a release goes wrong"). ${found.url}`,
        );
      }
      break;
    }
    if (clock() >= deadline) throw new Stop(`the release workflow for ${tag} did not finish within ${timeout} seconds. The tag exists: watch the workflow, and do not tag again`);
    sleep(poll);
  }
  const latest: { tag_name: string } = JSON.parse(run(["gh", "api", `repos/${repo}/releases/latest`]));
  if (latest.tag_name !== tag) throw new Stop(`the release workflow passed for ${tag}, and Latest is ${latest.tag_name}: ${found.url}`);
  return found.url;
}

function api<T>(run: Run, path: string, ...args: string[]): T {
  return JSON.parse(run(["gh", "api", path, ...args]) || "null") as T;
}

/** One of a release's own pull requests, opened, or brought up to date when a stopped run left it:
 *  its number, its head, and the `main` it was built on.
 *
 *  The branch is `version/<version>`, built on `origin/main` as it is fetched here and pushed over
 *  one a stopped run left. NOT `release/…`: those are release lines, and a ruleset keeps them.
 *
 *  THE TOKEN IS THE RELEASE APP'S (`GH_TOKEN`), and `author` is its slug: the commit is the App's,
 *  and `git` pushes with the token `gh` holds. */
export function open(
  version: string,
  { repo, issue = "", where = "", author = "", root = ".", run = command }: { repo: string; issue?: string; where?: string; author?: string; root?: string; run?: Run },
): { number: number; head: string; base: string } {
  const branch = `version/${version}`;
  const title = `The package declares ${version}`;
  // A FREEZE PUT ON SINCE THE PLAN, while the release waited for its go. Asked for a final alone: a
  // development version follows a release that is out already.
  if (FINAL.test(version)) stopIfFrozen(`The version pull request of ${version} is not opened`, repo, run);
  if (author) {
    const bot = `${author}[bot]`;
    run(["git", "config", "user.name", bot]);
    run(["git", "config", "user.email", `${api<{ id: number }>(run, `/users/${bot}`).id}+${bot}@users.noreply.github.com`]);
    run(["gh", "auth", "setup-git"]);
  }
  run(["git", "fetch", "--quiet", "origin", "main"]);
  const base = run(["git", "rev-parse", "origin/main"]).trim();
  run(["git", "checkout", "--quiet", "-B", branch, "origin/main"]);
  if (declaredIn(readFileSync(join(root, PACKAGE), "utf8")) === version) {
    throw new Stop(`\`main\` declares ${version} already, at ${base}: there is no pull request to open`);
  }
  declare(root, version);
  run(["git", "add", "--", PACKAGE, LOCK]);
  run(["git", "commit", "--quiet", "-m", title]);
  const head = run(["git", "rev-parse", "HEAD"]).trim();
  run(["git", "push", "--quiet", "--force", "origin", `HEAD:refs/heads/${branch}`]);

  const body = bodyOf(version, issue, where);
  const owner = repo.split("/")[0];
  const found = api<{ number: number }[] | null>(run, `repos/${repo}/pulls?head=${owner}:${branch}&base=main&state=open`);
  const pull = found?.length
    ? api<{ number: number }>(run, `repos/${repo}/pulls/${found[0]!.number}`, "-X", "PATCH", "-f", `title=${title}`, "-f", `body=${body}`)
    : api<{ number: number }>(run, `repos/${repo}/pulls`, "-f", `title=${title}`, "-f", `head=${branch}`, "-f", "base=main", "-f", `body=${body}`);
  console.error(`pull request #${pull.number}, head ${head}, on main at ${base}`);
  return { number: pull.number, head, base };
}

function headChecks(run: Run, repo: string, head: string): { runs: CheckRun[]; seen: Checks } {
  const runs = api<{ check_runs: CheckRun[] }>(run, `repos/${repo}/commits/${head}/check-runs?per_page=100`).check_runs;
  return { runs, seen: checks(runs) };
}

/** Wait until every check of a release's pull request passed and the review did. Read with the
 *  workflow's own token: the wait can outlast the App's.
 *
 *  ONE RERUN: a test that fails now and then should not cost a night. A check that fails again is a
 *  failure. */
export function waitGreen(number: number, head: string, { repo, run = command, sleep = pause, clock = monotonic, timeout = 5400, poll = 30 }: { repo: string; run?: Run } & Timing): void {
  const address = `https://github.com/${repo}/pull/${number}`;
  const deadline = clock() + timeout;
  let reran: number[] = [];
  for (;;) {
    const { runs, seen } = headChecks(run, repo, head);
    if (seen.state === "green") return;
    if (seen.state === "refused") throw new Stop(`the review of #${number} did not pass, so it is not merged: ${address}`);
    if (seen.state === "red" && !seen.failed.every((id) => reran.includes(id))) {
      if (reran.length) throw new Stop(`checks of #${number} failed again after one rerun: ${seen.names.join(", ")}. ${address}`);
      const workflows = [
        ...new Set(runs.filter((one) => seen.failed.includes(one.id)).flatMap((one) => /\/actions\/runs\/(\d+)/.exec(one.details_url ?? "")?.[1] ?? [])),
      ].sort();
      if (!workflows.length) throw new Stop(`checks of #${number} failed and are not runs this can start again: ${seen.names.join(", ")}. ${address}`);
      console.error(`failed, run again once: ${seen.names.join(", ")}`);
      for (const workflow of workflows) run(["gh", "run", "rerun", workflow, "--repo", repo, "--failed"]);
      reran = seen.failed;
    }
    if (clock() >= deadline) throw new Stop(`#${number} did not have every check green within ${timeout} seconds; still waited for: ${seen.names.join(", ")}. ${address}`);
    sleep(poll);
  }
}

/** Merge a release's pull request by squash, as the App: the sha it merged as.
 *
 *  `base` is the `main` the pull request was built on, given for a version that is tagged next.
 *  When `main` moved, nothing merges: the merge commit would hold changes no check ran on, and the
 *  tag would go on it. The workflow builds the pull request again from `main`, once. A development
 *  version is not tagged, so `main` may move under it.
 *
 *  NOR WHEN RELEASES WERE FROZEN WHILE THE CHECKS RAN, for a version that is tagged next: the tag
 *  would be refused after the merge. */
export function merge(number: number, head: string, { repo, base = "", run = command }: { repo: string; base?: string; run?: Run }): string {
  const { seen } = headChecks(run, repo, head);
  if (seen.state !== "green") throw new Stop(`#${number} is not green at ${head} any more (${seen.state}: ${seen.names.join(", ")}), so it is not merged`);
  if (base) {
    stopIfFrozen(`#${number} is not merged`, repo, run);
    const now = api<{ object: { sha: string } }>(run, `repos/${repo}/git/ref/heads/main`).object.sha;
    if (now !== base) throw new Moved(`main moved from ${base} to ${now} while #${number} was checked: it is not merged`);
  }
  const pull = api<{ title: string }>(run, `repos/${repo}/pulls/${number}`);
  const merged = api<{ sha: string }>(run, `repos/${repo}/pulls/${number}/merge`, "-X", "PUT", "-f", "merge_method=squash", "-f", `sha=${head}`, "-f", `commit_title=${pull.title} (#${number})`);
  console.error(`merged #${number} as ${merged.sha}`);
  return merged.sha;
}

// ── the review of the release's own pull requests ────────────────────────────────────────────────

/** The title `open` gives a release's own pull request, before its merge adds the number. */
const DECLARES = /^The package declares (\S+)$/;
/** The development version `nextDevelopment` writes. */
const DEVELOPMENT = /^\d+\.\d+\.\d+-dev\.0$/;
/** A commit id, and nothing git could read as a name or an option. */
const COMMIT = /^[0-9a-f]{40}$/;
/** What git's `--name-status` letters say a pull request did to a file. */
const DID: Record<string, string> = { A: "adds", C: "copies", D: "removes", M: "changes", R: "renames", T: "changes the type of", U: "leaves unmerged" };

/** The version one of the release's own pull requests declares, and one sentence for each thing it
 *  holds that `open` does not write: none when it holds exactly that (#349).
 *
 *  KEPT, AND NOT IN USE: only the Opus review's workflow calls it, and that is disabled. The BVL
 *  reviews these pull requests as it does any other (CONTRIBUTING.md, "Semantic review").
 *
 *  READ FROM ITS COMMITS, NOT FROM WHAT IT SAYS. The review used to ask the model whether such a
 *  pull request held what #218 lists, and the model's answer depends on things the pull request
 *  does not: on 2026-12-13 it was "inconclusive" for #328 because CI had not finished on the head,
 *  and on 2026-12-15 it could not be reached for #347. Either way a night stopped on a pull request
 *  the release had written itself. What #218 lists is exact, so it is checked here the way the
 *  release writes it: `package.json` and `package-lock.json` are what `declare` writes over them,
 *  and nothing else is added, changed or removed.
 *
 *  `base` and `head` are commit ids in the checkout at `root`, compared from their merge base, as
 *  GitHub compares a pull request. Every file is read from git's objects, never from the checkout's
 *  tree, so nothing the pull request wrote runs or decides what is read. */
export function ownPullRequest(
  title: string,
  branch: string,
  base: string,
  head: string,
  { root = ".", run = command }: { root?: string; run?: Run } = {},
): { version: string; problems: string[] } {
  const version = DECLARES.exec(title)?.[1] ?? "";
  if (!FINAL.test(version) && !DEVELOPMENT.test(version)) {
    return { version, problems: [`its title, ${JSON.stringify(title)}, is not \`The package declares x.y.z\` or \`The package declares x.y.z-dev.0\``] };
  }
  if (!COMMIT.test(base) || !COMMIT.test(head)) throw new Stop(`the base ${JSON.stringify(base)} and the head ${JSON.stringify(head)} have to be commit ids`);
  const problems: string[] = [];
  if (branch !== `version/${version}`) problems.push(`its branch is \`${branch}\`, where the release writes \`version/${version}\``);
  const git = ["git", "-C", root];
  const start = run([...git, "merge-base", base, head]).trim();
  const show = (commit: string, file: string) => run([...git, "cat-file", "blob", `${commit}:${file}`]);
  // `-z`: each status and each path end in a NUL, so the last of them is followed by nothing.
  const listed = run([...git, "diff", "--name-status", "--no-renames", "--ignore-submodules=none", "-z", start, head]).split("\0").slice(0, -1);
  const changed = new Map<string, string>();
  for (let at = 0; at + 1 < listed.length; at += 2) changed.set(listed[at + 1]!, listed[at]!);
  const writes = [PACKAGE, LOCK];
  for (const [file, did] of changed) {
    if (writes.includes(file) && did === "M") continue;
    problems.push(`it ${DID[did.charAt(0)] ?? "changes"} \`${file}\`, which the release does not write`);
  }
  for (const file of writes) if (!changed.has(file)) problems.push(`it does not change \`${file}\`, where the release writes ${version}`);

  const scratch = mkdtempSync(join(tmpdir(), "panel-own-"));
  try {
    for (const file of writes) writeFileSync(join(scratch, file), show(start, file));
    let declared = true;
    try {
      declare(scratch, version);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      declared = false;
      problems.push(`its base cannot have the version written as the release writes it: ${error.message}`);
    }
    for (const file of writes) {
      if (declared && changed.get(file) === "M" && readFileSync(join(scratch, file), "utf8") !== show(head, file)) {
        problems.push(`\`${file}\` changes more than its version, or sets it to another version than ${version}`);
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return { version, problems };
}

/** The review's verdict on one of the release's own pull requests, and its report, from what
 *  `ownPullRequest` found. */
export function ownReport(version: string, problems: string[]): { verdict: string; report: string } {
  const what = `what #${SCOPE} lists for \`${version}\`: \`version\` in \`${PACKAGE}\`, and \`version\` and \`packages[""].version\` in \`${LOCK}\`, set to that version.`;
  const read = "Read from its commits by `scripts/nightly-release.ts own`, without the model (#349). CI is not read here: the nightly release merges it only once every check of its head has passed.";
  if (!problems.length) return { verdict: "pass", report: `**Verdict: pass.** One of the release's own pull requests, which holds exactly ${what}\n\n${read}` };
  return {
    verdict: "changes_requested",
    report: `**Verdict: changes requested.** One of the release's own pull requests may hold only ${what} This one does not:\n\n${problems.map((problem) => `- ${problem}`).join("\n")}\n\n${read}`,
  };
}

// ── the command line ─────────────────────────────────────────────────────────────────────────────

function option(args: string[], name: string): string {
  const at = args.indexOf(name);
  return at >= 0 ? (args[at + 1] ?? "") : "";
}

function positional(args: string[], index: number, what: string): string {
  const values = args.filter((arg, at) => !arg.startsWith("--") && !(at > 0 && args[at - 1]!.startsWith("--")));
  const value = values[index];
  if (!value) throw new Stop(`${what} is missing`);
  return value;
}

/** The commands the workflow may name: a test holds every one it names to this list. */
export const COMMANDS: readonly string[] = ["due", "plan", "go", "rerun", "ci", "open", "wait", "merge", "push", "published", "next-dev", "declare", "own"];

const USAGE = `usage: node scripts/nightly-release.ts <command>
  due --event <e> --attempt <n> --actor <login> --trigger <login> [--schedule <cron>] --run <id>
                                       does this run take tonight
  plan                                 what tonight releases, as key=value lines: nothing while
                                       releases are frozen
  go --event <e> --attempt <n> --actor <login> --trigger <login>
  rerun --attempt <n> --given <n> --actor <login>   a job that writes has a go decided in this attempt
  ci <sha>                             main's CI is green on a commit; a red one is run again once
  open <version> [--issue <n>] [--as <app slug>]
  wait <pr> <head>                     every check of the head passed, and the review
  merge <pr> <head> [--base <sha>]     merged by squash; exits ${MOVED} when main moved from <base>
  push <ref>                           push a tag, trying again what the network drops
  published <tag>                      release.yml published the tag, and it is Latest
  next-dev <version>                   the development version after a release
  declare <version>                    write a version in package.json and package-lock.json
  own --title <t> --branch <b> --base <sha> --head <sha> [--root <dir>]
                                       the review of a release's own pull request, as key=value lines`;

export function main(argv: string[], env: NodeJS.ProcessEnv = process.env): number {
  const [name = "", ...args] = argv;
  const repo = env.GITHUB_REPOSITORY ?? "";
  const print = (text: string) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
  if (!COMMANDS.includes(name)) {
    console.error(USAGE);
    return 2;
  }
  try {
    if (["due", "plan", "go", "rerun", "ci", "open", "wait", "merge", "published"].includes(name) && !repo) {
      throw new Stop("GITHUB_REPOSITORY is not set, so there is no repository to ask");
    }
    switch (name) {
      case "due":
        print(
          tonight(option(args, "--event"), Number(option(args, "--attempt")), option(args, "--actor"), {
            trigger: option(args, "--trigger"),
            schedule: option(args, "--schedule"),
            runId: Number(option(args, "--run")),
            repo,
          }),
        );
        break;
      case "plan": {
        const tags = command(["git", "tag", "--list", "v*"]).split(/\s+/).filter(Boolean);
        const last = lastFinal(tags);
        const merged = last ? merges(mergedCommits(`v${last.join(".")}`, "HEAD")) : [];
        const found = unlessFrozen(plan(declaredIn(readFileSync(PACKAGE, "utf8")), tags, merged), { repo });
        print(
          [`release=${found.release}`, `version=${found.version}`, `tag=${found.tag}`, `previous=${found.previous}`, `reason=${found.reason}`].join("\n"),
        );
        break;
      }
      case "go": {
        const attempt = Number(option(args, "--attempt"));
        const found = go(option(args, "--event"), attempt, option(args, "--actor"), { repo, trigger: option(args, "--trigger") });
        // The attempt this go was decided in: every job that writes holds its own attempt to it.
        print(`go=${found.go}\nstarted=${found.started}\nattempt=${attempt}`);
        break;
      }
      case "rerun":
        print(rerunGo(Number(option(args, "--attempt")), Number(option(args, "--given")), option(args, "--actor"), { repo }));
        break;
      case "ci":
        print(ciGreen(positional(args, 0, "the commit"), { repo }));
        break;
      case "open": {
        const where = env.GITHUB_RUN_ID ? `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${repo}/actions/runs/${env.GITHUB_RUN_ID}` : "";
        const found = open(positional(args, 0, "the version"), { repo, issue: option(args, "--issue"), author: option(args, "--as"), where });
        print(`pr=${found.number}\nhead=${found.head}\nbase=${found.base}`);
        break;
      }
      case "wait":
        waitGreen(Number(positional(args, 0, "the pull request")), positional(args, 1, "its head"), {
          repo,
          timeout: Number(env.RELEASE_PR_TIMEOUT ?? 5400),
          poll: Number(env.RELEASE_PR_POLL ?? 30),
        });
        break;
      case "merge":
        print(merge(Number(positional(args, 0, "the pull request")), positional(args, 1, "its head"), { repo, base: option(args, "--base") }));
        break;
      case "push":
        command(["git", "push", "origin", positional(args, 0, "the ref")]);
        break;
      case "published":
        print(published(positional(args, 0, "the tag"), { repo }));
        break;
      case "next-dev":
        print(nextDevelopment(positional(args, 0, "the version")));
        break;
      case "declare":
        declare(".", positional(args, 0, "the version"));
        break;
      case "own": {
        // THE REPORT IS ONE LINE OF JSON, as the review's step outputs carry the model's.
        const found = ownPullRequest(option(args, "--title"), option(args, "--branch"), option(args, "--base"), option(args, "--head"), { root: option(args, "--root") || "." });
        const { verdict, report } = ownReport(found.version, found.problems);
        print(`verdict=${verdict}\nreport=${JSON.stringify(report)}`);
        break;
      }
    }
  } catch (error) {
    if (error instanceof Moved) {
      console.error(`::warning::${error.message}`);
      return MOVED;
    }
    if (!(error instanceof Stop)) throw error;
    console.error(`::error::${error.message}`);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `stopped=${error.message.split(/\s+/).join(" ")}\n`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
