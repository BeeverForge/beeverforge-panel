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
function comment(value: unknown = major, login = "github-actions[bot]") {
  return { user: { login }, body: [
    "<!-- beeverforge-opus-semantic-review -->", "## Opus semantic review — Passed", "",
    "Commit: `" + head + "` · [Actions run](" + run + ")", "", "**SemVer simulation**",
    "```json", JSON.stringify(value), "```", "", "Review text",
  ].join("\n") };
}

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
    expect(simulation.permissions).toEqual({ contents: "read", "pull-requests": "read" });
    expect(simulation.steps[0].with.ref).toBe("${{ needs.plan.outputs.sha }}");
    expect(simulation.steps.at(-1).env).toEqual({ NIGHTLY_TEAMS_WEBHOOK: "${{ secrets.NIGHTLY_TEAMS_WEBHOOK }}" });
    expect(JSON.stringify(others)).not.toMatch(/NIGHTLY_TEAMS_WEBHOOK|needs.simulation|"simulation"/);
  });
});

describe("review evidence", () => {
  it("requires a single passing bot assessment bound to the exact PR head", () => {
    expect(assessment(head, [comment()])).toMatchObject({ impact: "major", migration: "Upgrade core" });
    for (const comments of [[], [comment(), comment()], [comment(major, "author")], [comment(null)],
      [comment({ ...major, confidence: "low" })], [comment({ ...major, impact: "fast" })],
      [{ ...comment(), body: comment().body.replace("Passed", "Inconclusive") }]]) {
      expect(assessment(head, comments).impact).toBe("review");
    }
    expect(assessment(sha, [comment()]).impact).toBe("review");
  });

  it("checks the actual squash merge and records only current maintainer decisions", () => {
    const override = { user: { login: "Alice" }, body: "/semver " + head + " milestone New default UI" };
    const check = (role: string, text = override.body, pr = pull) => inspect(commit, args => {
      const path = args[2]!;
      if (path.endsWith(sha + "/pulls")) return JSON.stringify([pr]);
      if (path.includes("/12/comments")) return JSON.stringify([[comment()], [{ ...override, body: text }]]);
      if (path.endsWith("/Alice/permission")) return JSON.stringify({ role_name: role });
      throw new Error("unexpected request");
    });
    const result = check("maintain");
    expect(result).toMatchObject({ ref: "#12", impact: "minor", milestone: true });
    expect(result.reason).toContain("Opus: major");
    expect(check("write").impact).toBe("major");
    expect(check("admin", override.body.replace(head, sha)).impact).toBe("major");
    expect(check("admin", undefined, { ...pull, merge_commit_sha: head }).impact).toBe("review");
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
    if (args[2]?.includes("/12/comments")) return JSON.stringify([[comment()]]);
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
