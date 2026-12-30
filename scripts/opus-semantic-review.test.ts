// @vitest-environment node
// The Opus review's model step, run by bash as the runner runs it, on a checkout of one commit and
// with a stand-in for `claude` (#348). Linux only, which is where the workflow runs: a Windows
// machine's `bash` may be anything.
//
// On 2026-12-15 the review of the version pull request (#347) ended with "Claude Code could not
// finish the review" and nothing else, and the night's release stopped on it. Now the step says
// what Claude Code said, on one line, with no credential in it.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step { name?: string; run?: string }
interface Workflow { env: { REVIEW_MARKER: string }; jobs: Record<string, { steps: Step[] }> }

const workflow = parse(readFileSync(new URL("../.github/workflows/opus-semantic-review.yml", import.meta.url), "utf8")) as Workflow;

function step(job: string, name: string): string {
  const found = workflow.jobs[job]?.steps.find((each) => each.name?.startsWith(name));
  if (!found?.run) throw new Error(`the job ${job} has no step named ${name}`);
  return found.run;
}

/** The credential the step holds, in a shape the `sk-ant-` pattern does not catch, so that only
 *  the step's own withholding of it keeps it out of the log. */
const TOKEN = `oauth-${"c0ffee".repeat(8)}`;
/** A credential of another shape, which only the pattern withholds. */
const OTHER_KEY = `sk-ant-api03-${"Zx9_".repeat(10)}`;
/** What `claude` 2.1.328 printed with no credential, as beeverforge-oss recorded it. */
const NOT_LOGGED_IN = readFileSync(new URL("fixtures/claude-2.1.328-not-logged-in.json", import.meta.url), "utf8");
/** A finished answer to the step's first call, which picks the files the review reads. */
const SELECTION = JSON.stringify({ type: "result", subtype: "success", is_error: false, modelUsage: { "claude-opus-5-5": {} }, result: "", structured_output: { paths: [] } });

/** A `claude` that reads its prompt and answers its first `FAKE_FROM - 1` calls with
 *  `FAKE_SELECTION` and an exit of 0, and every later one with `FAKE_STDOUT`, `FAKE_STDERR` and
 *  `FAKE_EXIT`. */
const FAKE_CLAUDE = `#!/bin/sh
cat > /dev/null
here="$(dirname "$0")"
calls=$(( $(cat "$here/claude-calls" 2>/dev/null || echo 0) + 1 ))
echo "$calls" > "$here/claude-calls"
if [ "$calls" -lt "\${FAKE_FROM:-1}" ]; then printf '%s' "$FAKE_SELECTION"; exit 0; fi
printf '%s' "$FAKE_STDOUT"
printf '%s' "$FAKE_STDERR" >&2
exit "$FAKE_EXIT"
`;

const made: string[] = [];
afterEach(() => {
  for (const where of made.splice(0)) rmSync(where, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const done = spawnSync("git", ["-c", "user.name=Ana", "-c", "user.email=ana@example.invalid", ...args], { cwd, encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout.trim();
}

interface Answer { stdout?: string; stderr?: string; exit?: number; atCall?: number; start?: string }

/** The step `Review with Opus`, whole, with a `claude` that answers its call number `atCall` and
 *  every one after it with `stdout`, `stderr` and `exit`. */
function reviewWithOpus({ stdout = "", stderr = "", exit = 1, atCall = 1, start = "" }: Answer) {
  const work = mkdtempSync(join(tmpdir(), "panel-review-"));
  made.push(work);
  const source = join(work, "source");
  mkdirSync(source);
  git(source, "init", "-q", "-b", "main");
  writeFileSync(join(source, "README.md"), "# panel\n");
  git(source, "add", "-A");
  git(source, "commit", "-q", "-m", "first");
  mkdirSync(join(work, "context"));
  writeFileSync(join(work, "context", "changed-files.json"), "[]");
  writeFileSync(join(work, "context", "issue-1.json"), JSON.stringify({ trusted_author: true }));
  const temp = join(work, "runner-temp");
  mkdirSync(temp);
  writeFileSync(join(temp, "claude"), FAKE_CLAUDE);
  chmodSync(join(temp, "claude"), 0o755);
  const output = join(work, "github-output");
  writeFileSync(output, "");
  const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", step("review", "Review with Opus")], {
    cwd: work,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH, HOME: work, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: "acme/panel",
      PR_NUMBER: "9", HEAD_SHA: git(source, "rev-parse", "HEAD"), CLAUDE_CODE_OAUTH_TOKEN: TOKEN,
      PILOT_START: start, FAKE_FROM: String(atCall), FAKE_SELECTION: SELECTION, FAKE_STDOUT: stdout, FAKE_STDERR: stderr, FAKE_EXIT: String(exit),
    },
  });
  return { run, temp, output: readFileSync(output, "utf8"), calls: () => readFileSync(join(temp, "claude-calls"), "utf8").trim() };
}

/** The one error the step wrote, after checking it stopped and wrote exactly one. */
function theError(run: ReturnType<typeof spawnSync>): string {
  const out = String(run.stdout);
  expect(run.status, out + String(run.stderr)).not.toBe(0);
  const errors = out.split("\n").filter((line) => line.startsWith("::error::"));
  expect(errors, out + String(run.stderr)).toHaveLength(1);
  return errors[0]!;
}

describe.skipIf(process.platform === "win32")("Opus during the SemVer pilot", () => {
  const start = new Date(Date.now() - 60000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const answer = (reason: string) => JSON.stringify({
    ...JSON.parse(SELECTION),
    structured_output: { verdict: "changes_requested", report: "Needs tests",
      semver: { impact: "minor", confidence: "high", reason, migration: "" } },
  });

  it("adds a single machine-readable line only during the week and preserves the verdict", () => {
    const stdout = answer("new\ncontrol");
    const result = reviewWithOpus({ stdout, exit: 0, atCall: 2, start });
    expect(result.run.status, result.run.stderr).toBe(0);
    expect(result.output).toContain("verdict=changes_requested\n");
    const report = JSON.parse(result.output.split("report=")[1]!);
    expect(JSON.parse(report.split("\n")[2])).toEqual(JSON.parse(stdout).structured_output.semver);
    expect(report.endsWith("Needs tests")).toBe(true);
    const expired = reviewWithOpus({ stdout, exit: 0, atCall: 2, start: "2020-01-01T00:00:00Z" });
    expect(expired.output).toBe('verdict=changes_requested\nreport="Needs tests"\n');
  });

  // NOTHING READS THIS LINE NOW: the simulation takes the BVL's (`semver-pilot.ts`). The workflow is kept
  // as the way back, so what it writes is held here, where a reader made again for it would look.
  it("publishes the assessment under its header, for the reviewed commit, on a first comment and an edit", () => {
    const response = JSON.parse(answer("A new feature"));
    response.structured_output.verdict = "pass";
    const { run, output, temp } = reviewWithOpus({ stdout: JSON.stringify(response), exit: 0, atCall: 2, start });
    expect(run.status, run.stderr).toBe(0);
    expect(output).toContain("verdict=pass\n");
    const head = "b".repeat(40);
    // Stub only GitHub's network boundary. Exercise creation and the edit on a new head.
    const publish = `gh() {
      case "$*" in
        *"/pulls/9"*) echo "$HEAD_SHA" ;;
        *"--paginate"*) echo "$COMMENTS" ;;
        *"/statuses/"*) return 0 ;;
        *"body=@"*) echo "$*" > "$RUNNER_TEMP/request" ;;
        *) exit 99 ;;
      esac
    }
    ` + step("publish", "Update the PR");
    const user = { login: "github-actions[bot]" };
    const previous = { id: 8, user, body: workflow.env.REVIEW_MARKER };
    for (const comments of [[], [previous]]) {
      const result = spawnSync("bash", ["-eo", "pipefail", "-c", publish], {
        cwd: temp, encoding: "utf8",
        env: {
          PATH: process.env.PATH, RUNNER_TEMP: temp, HEAD_SHA: head, PR_NUMBER: "9", REVIEW_RESULT: "success",
          REPORT_JSON: output.split("report=")[1]!.trim(), VERDICT: "pass", REVIEW_MARKER: workflow.env.REVIEW_MARKER,
          GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "BeeverForge/beeverforge-panel",
          GITHUB_RUN_ID: "10", COMMENTS: JSON.stringify(comments),
        },
      });
      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(join(temp, "request"), "utf8")).toContain(comments.length ? "PATCH" : "POST");
      const body = readFileSync(join(temp, "review.md"), "utf8");
      const lines = body.split("\n");
      expect(lines.slice(0, 7)).toEqual([
        workflow.env.REVIEW_MARKER, "## Opus semantic review — Passed", "",
        "Commit: `" + head + "` · [Actions run](https://github.com/BeeverForge/beeverforge-panel/actions/runs/10)", "",
        "**SemVer simulation**", "```json",
      ]);
      expect(JSON.parse(lines[7]!)).toEqual(response.structured_output.semver);
      expect(lines.slice(8, 11)).toEqual(["```", "", "Needs tests"]);
    }
  });

  it("checks the new fields for credentials before exporting them", () => {
    const result = reviewWithOpus({ stdout: answer(TOKEN), exit: 0, atCall: 2, start });
    expect(result.run.status).not.toBe(0);
    expect(result.output).toBe("");
    expect(result.run.stderr).toContain("credential-like");
    expect(result.run.stderr).not.toContain(TOKEN);
  });
});

describe.skipIf(process.platform === "win32")("a review Claude Code could not finish", () => {
  it("says what 2.1.328 answers with no credential: its result and why it ended", () => {
    const said = theError(reviewWithOpus({ stdout: NOT_LOGGED_IN }).run);
    expect(said.startsWith("::error::Claude Code could not finish the review: ")).toBe(true);
    expect(said).toContain("Not logged in · Please run /login");
    expect(said).toContain("terminal_reason api_error");
    expect(said).toContain("models none");
    expect(said.endsWith("Check the subscription and Opus access.")).toBe(true);
  });

  it.each([
    ["on stderr", "", "Error: OAuth token has expired. Please obtain a new token.\n", "Error: OAuth token has expired. Please obtain a new token."],
    ["an answer that is not JSON", "Invalid API key · Fix external API key\n", "", "Invalid API key · Fix external API key"],
  ])("says what it wrote %s", (_where, stdout, stderr, reason) => {
    expect(theError(reviewWithOpus({ stdout, stderr }).run)).toContain(`: ${reason}. Check the subscription and Opus access.`);
  });

  it("writes no credential, by its value or by its shape", () => {
    const answer = JSON.stringify({ type: "result", is_error: true, result: `API Error: 401 for ${TOKEN}` });
    const { run } = reviewWithOpus({ stdout: answer, stderr: `key ${OTHER_KEY} refused\n` });
    const said = theError(run);
    expect(said).toContain("API Error: 401 for [credential withheld]");
    expect(said).toContain("key [credential withheld] refused");
    expect(String(run.stdout) + String(run.stderr)).not.toContain(TOKEN);
    expect(String(run.stdout) + String(run.stderr)).not.toContain(OTHER_KEY);
  });

  it("writes nothing that can start a workflow command", () => {
    const { run } = reviewWithOpus({ stderr: "first\n::add-mask::x\n::set-output name=a::b\r\x1b[2Kend\n" });
    const said = theError(run);
    expect(said).toContain("first ::add-mask::x ::set-output name=a::b");
    expect(said).not.toContain("\x1b");
    expect(String(run.stdout).split("\n").filter((line) => line.startsWith("::"))).toEqual([said]);
  });

  it("cuts what it said at 300 characters", () => {
    expect(theError(reviewWithOpus({ stderr: "x".repeat(5000) }).run)).toContain(`: ${"x".repeat(300)}. Check the subscription`);
  });

  it("names the model of a finished answer that is not Opus's, and not its text", () => {
    const answer = JSON.stringify({ type: "result", subtype: "success", is_error: false, modelUsage: { "claude-sonnet-5-5": {} }, result: "THE MODEL'S TEXT" });
    const said = theError(reviewWithOpus({ stdout: answer, exit: 0 }).run);
    expect(said.startsWith("::error::Claude Code answered, but not with a finished answer by Opus")).toBe(true);
    expect(said).toContain("models claude-sonnet-5-5");
    expect(said).toContain("subtype success");
    expect(said).not.toContain("THE MODEL'S TEXT");
  });

  it("says why on the second call too, the review after the one that picks its files", () => {
    const { run, calls } = reviewWithOpus({ stdout: NOT_LOGGED_IN, atCall: 2 });
    expect(theError(run)).toContain("Not logged in · Please run /login");
    expect(calls()).toBe("2");
  });

  it("says so when the answer has no verdict the review can publish", () => {
    const answer = JSON.stringify({ type: "result", subtype: "success", is_error: false, modelUsage: { "claude-opus-5-5": {} }, result: "", structured_output: { verdict: "maybe", report: "fine" } });
    const said = theError(reviewWithOpus({ stdout: answer, exit: 0, atCall: 2 }).run);
    expect(said.startsWith("::error::Opus answered, but not with a verdict and a report the review can publish: subtype success; models claude-opus-5-5.")).toBe(true);
    expect(said).toContain("gh workflow run opus-semantic-review.yml -f pr=9");
  });
});
