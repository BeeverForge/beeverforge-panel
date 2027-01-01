// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { assessment, automatic, inspect, notify, pilotDay, recommend, report, simulate } from "./semver-pilot.ts";

const head = "b".repeat(40);
const sha = "a".repeat(40);
const repo = "BeeverForge/beeverforge-panel";
const run = "https://github.com/" + repo + "/actions/runs/10";
const commit = { sha, author: "A", subject: "Do something (#123)" };
const pull = { number: 12, merge_commit_sha: sha, merged_at: "2026-01-02", head: { sha: head }, base: { ref: "main" } };
const major = { impact: "major", confidence: "high", reason: "Incompatible API", migration: "Upgrade core" } as const;
const minor = { ...major, impact: "minor" } as const;
const patch = { ...major, impact: "patch" } as const;
/** The first three lines of a check's summary, COPIED FROM WHAT THE BVL'S OWN CODE PRINTED for this
 *  head and pull request. Never built from their fields here: a writer made beside the reader would
 *  agree with its mistakes. */
const line = (said: string) => `<!-- bvl:impact\n{"format":1,"commit":"${head}","pull_request":12,${said}}\n-->`;
const says = {
  major: line(String.raw`"impact":"major","confidence":"high","reason":"The panel asks for core 0.5.","migration":"Update the core to 0.5 first."`),
  minor: line(String.raw`"impact":"minor","confidence":"high","reason":"It adds the page \u002fp\u002f\u007bproject\u007d\u002fnotes.","migration":null`),
  unsure: line(String.raw`"impact":"review","confidence":"medium","reason":"Not sure, it may be minor\u003a It adds a page, or only moves one.","migration":null`),
  quoting: line(String.raw`"impact":"patch","confidence":"high","reason":"It says \u0022\u002d\u002d\u003e \u003c\u0021\u002d\u002d bvl\u003aimpact\u0022 as text.","migration":null`),
  longest: line(String.raw`"impact":"none","confidence":"high","reason":"${"\\ud83e\\uddab".repeat(299)}\u2026","migration":null`),
};
/** What follows the line, and all there was before the BVL said it. */
const words = "Commit `" + head.slice(0, 12) + "` · [Open the full review](https://bvl.example.invalid/reviews/1)\n\nIt does what was agreed.";
/** The BVL's check on the merged head, a pass, with this at the beginning of its summary. */
function check(said: string, other: object = {}) {
  return { id: 90, name: "BVL PANEL Review", status: "completed", conclusion: "success", app: { id: 6363720 },
    output: { summary: said ? said + "\n\n" + words : words }, ...other };
}
const read = (...checks: ReturnType<typeof check>[]) => assessment(head, 12, checks);

describe("seven days alongside the nightly plan", () => {
  it("is off by default, starts inclusively and stops after exactly 168 hours", () => {
    const start = "2026-12-23T23:00:00Z";
    const now = Date.parse(start);
    expect(pilotDay("", now)).toBe(0);
    expect(pilotDay("invalid", now)).toBe(0);
    expect(pilotDay(start, now - 1)).toBe(0);
    expect(pilotDay(start, now)).toBe(1);
    expect(pilotDay(start, now + 604799999)).toBe(7);
    expect(pilotDay(start, now + 604800000)).toBe(0);
  });

  it("accepts only first attempts by the scheduler or the named trigger on panel main", () => {
    const env = { GITHUB_REPOSITORY: repo, GITHUB_REF: "refs/heads/main", GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_ACTOR: "night[bot]", TRIGGER: "night[bot]" };
    expect(automatic(env)).toBe(true);
    expect(automatic({ ...env, GITHUB_EVENT_NAME: "schedule" })).toBe(true);
    expect(automatic({ ...env, GITHUB_ACTOR: "admin" })).toBe(false);
    expect(automatic({ ...env, GITHUB_RUN_ATTEMPT: "2" })).toBe(false);
    expect(automatic({ ...env, GITHUB_REF: "refs/heads/topic" })).toBe(false);
    expect(automatic({ ...env, GITHUB_REPOSITORY: "someone/fork" })).toBe(false);
  });

  it("has no release consumers, writes or release credentials", () => {
    const workflow = parse(readFileSync(new URL("../.github/workflows/nightly-release.yml", import.meta.url), "utf8"));
    const { simulation, ...others } = workflow.jobs;
    expect(simulation.needs).toBe("plan");
    expect(simulation["continue-on-error"]).toBe(true);
    expect(simulation.permissions).toEqual({ contents: "read", "pull-requests": "read", checks: "read" });
    expect(simulation.steps[0].with.ref).toBe("${{ needs.plan.outputs.sha }}");
    expect(simulation.steps.at(-1).env).toEqual({ NIGHTLY_TEAMS_WEBHOOK: "${{ secrets.NIGHTLY_TEAMS_WEBHOOK }}" });
    expect(JSON.stringify(others)).not.toMatch(/NIGHTLY_TEAMS_WEBHOOK|needs.simulation|"simulation"/);
  });
});

describe("what the BVL's check on the merged head says", () => {
  it("is the assessment, with its reason and what somebody who updates has to do", () => {
    expect(read(check(says.major))).toEqual({ impact: "major", reason: "The panel asks for core 0.5.", migration: "Update the core to 0.5 first." });
  });

  it("has its escaped words read, and none of them can end the line", () => {
    expect(read(check(says.minor))).toMatchObject({ impact: "minor", reason: "It adds the page /p/{project}/notes." });
    expect(read(check(says.quoting))).toMatchObject({ impact: "patch", reason: 'It says "--> <!-- bvl:impact" as text.' });
  });

  it("may be as long as the BVL lets it be, which counts characters and not halves of them", () => {
    expect(read(check(says.longest))).toMatchObject({ impact: "none", reason: "🦫".repeat(299) + "…" });
  });

  it("may have nothing to do before updating, and the report then says nothing of it", () => {
    const found = read(check(says.minor));
    expect(found).toMatchObject({ impact: "minor", migration: null });
    const { summary } = report(1, "v0.1.8", "v0.1.9", sha, run, [{ ref: "#12", ...found }]);
    expect(summary).toContain("minor · It adds the page /p/{project}/notes.");
    expect(summary).not.toMatch(/Migration|null/);
  });

  it("is a maintainer's to settle when the BVL is not sure, in the BVL's words", () => {
    expect(read(check(says.unsure))).toMatchObject({ impact: "review", reason: "Not sure, it may be minor: It adds a page, or only moves one." });
    // The BVL never writes this one. A level it is not sure of is still not taken.
    expect(read(check(says.minor.replace('"high"', '"medium"')))).toMatchObject({ impact: "review", reason: expect.stringContaining("Uncertain minor") });
  });

  // Each part of what the BVL's API page tells a program to check, on its own: everything else is right.
  it("counts only from the BVL's App, by its number, and under the review's name", () => {
    const none = { impact: "review", reason: "No BVL PANEL Review by the BVL's App on the merged head" };
    expect(read()).toEqual(none);
    expect(read(check(says.major, { app: { id: 15368, slug: "bvl-beeverforge" } }))).toEqual(none);
    expect(read(check(says.major, { app: null }))).toEqual(none);
    expect(read(check(says.major, { name: "BVL OSS Review" }))).toEqual(none);
    // A newer one of another App neither speaks for the BVL nor hides what it said.
    expect(read(check(says.minor), check(says.major, { id: 91, app: { id: 15368 } })).impact).toBe("minor");
  });

  it("counts from either App of the BVL, and the newest of the two", () => {
    const before = { id: 6363720 }, after = { id: 6446546 };
    for (const app of [before, after]) expect(read(check(says.major, { app })).impact).toBe("major");
    for (const [first, last] of [[before, after], [after, before]]) {
      const older = check(says.major, { app: first });
      expect(read(check(says.minor, { id: 91, app: last }), older).impact).toBe("minor");
      expect(read(check(says.minor, { id: 91, app: last, conclusion: "failure" }), older).impact).toBe("review");
    }
  });

  it("is the newest check's, whatever the order they come in", () => {
    const older = check(says.major), newer = check(says.minor, { id: 91 });
    expect(read(older, newer).impact).toBe("minor");
    expect(read(newer, older).impact).toBe("minor");
    // The older pass is not gone back to.
    for (const now of [{ conclusion: "failure" }, { status: "in_progress", conclusion: null }]) {
      expect(read(check(says.major, { id: 91, ...now }), older).impact).toBe("review");
    }
  });

  it.each<[string, string | null, string]>([
    ["in_progress", null, "in_progress"], ["queued", null, "queued"], ["in_progress", "success", "in_progress"],
    ...["failure", "neutral", "skipped", "cancelled", "action_required"].map((ended): [string, string, string] => ["completed", ended, ended]),
  ])("counts only from a check that finished and passed: %s, %s", (status, conclusion, named) => {
    expect(read(check(says.major, { status, conclusion }))).toEqual({ impact: "review",
      reason: "The BVL's newest check on the merged head is " + named + ", not a success" });
  });

  it("is looked for in the first three lines of the summary and nowhere else", () => {
    const silent = { impact: "review", reason: "The BVL's check does not begin with what the change does to the version" };
    // A pull request reviewed before the BVL said it.
    expect(read(check(""))).toEqual(silent);
    // A finding that quotes the line, whole.
    expect(read(check(words + "\n\n```text\n" + says.major + "\n```"))).toEqual(silent);
    expect(read(check("\n" + says.major))).toEqual(silent);
    expect(read(check(" " + says.major))).toEqual(silent);
    expect(read(check(says.major.replace("bvl:impact", "bvl:impact -->")))).toEqual(silent);
    expect(read(check(says.major.replace(/-->$/, "--> and more")))).toEqual(silent);
    expect(read(check(says.major.replace(/\n-->$/, "")))).toEqual(silent);
    expect(read(check("", { output: { summary: null } }))).toEqual(silent);
    // The line at the beginning is the one read, whatever is quoted after it.
    expect(read(check(says.minor + "\n\n" + says.major)).impact).toBe("minor");
  });

  it.each([
    ["another form", '"format":1', '"format":2', "The BVL's line is not in form 1"],
    ["a form that is no number", '"format":1', '"format":"1"', "The BVL's line is not in form 1"],
    ["another commit", head, sha, "The BVL's line is of another commit"],
    ["the short form of the commit", head, head.slice(0, 12), "The BVL's line is of another commit"],
    ["another pull request", '"pull_request":12', '"pull_request":13', "The BVL's line is of another pull request"],
    ["no JSON", '"format":1,', '"format":1,,', "The BVL's line cannot be read"],
    ["a level there is not", '"major"', '"breaking"', "The BVL's line has a field that is not in its form"],
    ["a confidence there is not", '"high"', '"sure"', "The BVL's line has a field that is not in its form"],
    ["an empty reason", "The panel asks for core 0.5.", " ", "The BVL's line has a field that is not in its form"],
    ["a reason past its length", "The panel asks for core 0.5.", "x".repeat(301), "The BVL's line has a field that is not in its form"],
    ["a migration that is no text", '"Update the core to 0.5 first."', "7", "The BVL's line has a field that is not in its form"],
    ["no migration field", ',"migration":"Update the core to 0.5 first."', "", "The BVL's line has a field that is not in its form"],
  ])("is not taken from a line with %s", (_what, right, wrong, reason) => {
    expect(says.major).toContain(right);
    expect(read(check(says.major.replace(right, wrong)))).toEqual({ impact: "review", reason });
  });
});

describe("a merged pull request", () => {
  const override = "/semver " + head + " milestone New default UI";
  const checksOf = "repos/" + repo + "/commits/" + head + "/check-runs?check_name=BVL%20PANEL%20Review&filter=all&per_page=100";
  /** GitHub's answers about #12, with the checks of its head in pages. */
  const inspected = ({ role = "maintain", text = override, pr = pull, pages = [[check(says.major)]] as ReturnType<typeof check>[][] | null } = {}) =>
    inspect(commit, args => {
      const path = args[2]!;
      if (path.endsWith(sha + "/pulls")) return JSON.stringify([pr]);
      if (path.includes("/12/comments")) return JSON.stringify([[{ user: { login: "Bob" }, body: "Nice" }], [{ user: { login: "Alice" }, body: text }]]);
      if (path === checksOf && args.includes("--paginate") && args.includes("--slurp") && pages) return JSON.stringify(pages.map(check_runs => ({ total_count: 9, check_runs })));
      if (path.endsWith("/Alice/permission")) return JSON.stringify({ role_name: role });
      throw new Error("unexpected request: " + path);
    });

  it("has the assessment of every check its head had, however many pages they fill", () => {
    expect(inspected({ text: "Thanks" })).toEqual({ ref: "#12", head, impact: "major", reason: "The panel asks for core 0.5.", migration: "Update the core to 0.5 first." });
    expect(inspected({ text: "Thanks", pages: [[check(says.major)], [check(says.minor, { id: 91 })]] }).impact).toBe("minor");
    expect(inspected({ text: "Thanks", pages: [[]] })).toMatchObject({ ref: "#12", impact: "review", reason: expect.stringContaining("No BVL PANEL Review") });
  });

  it("is what a current maintainer chose for that exact head, and what the BVL said is still named", () => {
    const result = inspected();
    expect(result).toMatchObject({ ref: "#12", impact: "minor", milestone: true, migration: "Update the core to 0.5 first." });
    expect(result.reason).toBe("Alice chose milestone · New default UI (BVL: major · The panel asks for core 0.5.)");
    expect(inspected({ role: "write" }).impact).toBe("major");
    expect(inspected({ role: "admin", text: override.replace(head, sha) }).impact).toBe("major");
  });

  it("is what a maintainer chose where the BVL said nothing, or its check cannot be read", () => {
    expect(inspected({ pages: [[check("")]] })).toMatchObject({ impact: "minor", reason: expect.stringContaining("(BVL: review · The BVL's check does not begin with") });
    expect(inspected({ pages: null })).toMatchObject({ impact: "minor", reason: expect.stringContaining("(BVL: review · The BVL's checks could not be read)") });
    expect(inspected({ pages: null, text: "Thanks" })).toMatchObject({ ref: "#12", impact: "review", reason: "The BVL's checks could not be read" });
  });

  it("is a maintainer's to settle when it is not the one that merged as this commit, or GitHub does not answer", () => {
    expect(inspected({ role: "admin", pr: { ...pull, merge_commit_sha: head } }).impact).toBe("review");
    expect(inspect(commit, () => { throw new Error("offline"); }).impact).toBe("review");
  });
});

it("distinguishes beta milestones from compatible changes and never promotes beta to stable", () => {
  expect(recommend("v0.1.8", [patch, minor]).proposal).toBe("v0.1.9");
  expect(recommend("v0.1.8", [{ ...minor, milestone: true }])).toMatchObject({ proposal: "v0.2.0", approval: false });
  expect(recommend("v0.1.8", [major, minor])).toMatchObject({ proposal: "v0.2.0", approval: true });
  expect(recommend("v1.4.7", [major, minor, patch])).toMatchObject({ proposal: "v2.0.0", approval: true });
  expect(recommend("v1.4.7", [patch, minor]).proposal).toBe("v1.5.0");
  expect(recommend("v1.4.7", [patch]).proposal).toBe("v1.4.8");
  expect(recommend("v1.4.7", [{ ...major, impact: "none" }]).bump).toBe("none");
  expect(recommend("v1.4.7", []).bump).toBe("none");
  expect(recommend("v1.4.7", [major, { ...patch, impact: "review" }])).toMatchObject({ bump: "review", approval: true });
});

it("keeps the actual hold reason and simulated major gate together, excluding release merges", () => {
  const env = { PREVIOUS: "v0.1.8", PLANNED: "", SHA: sha, RUN: run, PLAN_REASON: "a candidate is being tried" };
  const result = simulate(1, env, args => {
    if (args[0] === "git" && args.at(-1) === "v0.1.8..HEAD") {
      return head + "\tbeeverforge-release[bot]\tThe package declares 0.1.9-dev.0 (#4)\n" + sha + "\tAda\tA change (#12)";
    }
    if (args[2]?.endsWith(sha + "/pulls")) return JSON.stringify([pull]);
    if (args[2]?.includes("/12/comments")) return JSON.stringify([[]]);
    if (args[2]?.includes(head + "/check-runs")) return JSON.stringify([{ check_runs: [check(says.major)] }]);
    throw new Error("unexpected request");
  });
  for (const text of [result.summary, JSON.stringify(result.card)]) {
    expect(text).toContain("a candidate is being tried");
    expect(text).toContain("A release manager would need to approve");
    expect(text).toContain("v0.2.0");
    expect(text).not.toContain("GitHub evidence unavailable");
  }
  expect(simulate(1, { ...env, PLAN_REASON: "no changes" }, () => "").summary).toContain("no changes");
});

it("posts a bounded Teams card with a comparison, full summary and simulated gate", async () => {
  const { summary, card } = report(3, "v0.1.8", "v0.1.9", sha, run, [
    ...Array.from({ length: 10 }, (_, i) => ({ ...patch, ref: "#" + i })),
    { ...major, ref: "#42", reason: "<tag>\n[link](anything)" },
  ]);
  expect(summary).toContain("#9");
  expect(summary).not.toContain("<tag>");
  expect(card.attachments[0]!.content.type).toBe("AdaptiveCard");
  const body = JSON.stringify(card);
  expect(body).toContain("v0.2.0");
  expect(body).toContain("v0.1.9");
  expect(body).toContain("No approval requested");
  expect(body).toContain("#42");
  expect(body).not.toContain("#9");
  const webhook = "https://example.invalid/secret";
  const send = vi.fn(async () => new Response(null, { status: 202 }));
  await notify(webhook, card, send);
  expect(send).toHaveBeenCalledWith(webhook, expect.objectContaining({ method: "POST", redirect: "error", body }));
  await expect(notify("", card, send)).rejects.toThrow("Configure");
  await expect(notify(webhook, card, async () => new Response(webhook, { status: 400 }))).rejects.toThrow("Teams did not accept");
  await expect(notify(webhook, card, async () => { throw new Error(webhook); })).rejects.toThrow(/^Teams did not accept/);
});
