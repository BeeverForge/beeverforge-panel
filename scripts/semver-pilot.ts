// Report-only pilot (#477). Nothing here can declare, approve or tag a release.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { byTheTrigger, command, lastFinal, mergedCommits, merges, type Commit, type Run } from "./nightly-release.ts";

const repo = "BeeverForge/beeverforge-panel";
const url = "https://github.com/" + repo;
const day = 86_400_000;
const impacts = ["none", "patch", "minor", "major", "review"] as const;
type Impact = typeof impacts[number];

export function pilotDay(start: string, now: number): number {
  const elapsed = now - Date.parse(start);
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(start) && elapsed >= 0 && elapsed < 7 * day
    ? Math.floor(elapsed / day) + 1 : 0;
}

interface Assessment {
  impact: Impact;
  reason: string;
  milestone?: boolean;
  migration?: string;
}
interface Comment { user: { login: string }; body: string }
interface Pull { number: number; merged_at: string | null; merge_commit_sha: string; head: { sha: string }; base: { ref: string } }
const review = (reason: string): Assessment => ({ impact: "review", reason });

/** The machine-readable line immediately after the trusted review header, never PR labels. */
export function assessment(head: string, comments: Comment[]): Assessment {
  const marker = "<!-- beeverforge-opus-semantic-review -->";
  const reviews = comments.filter(c => c.user.login === "github-actions[bot]" && c.body.startsWith(marker));
  if (reviews.length !== 1) return review("Missing or conflicting Opus reviews");
  const lines = reviews[0]!.body.split(/\r?\n/);
  if (lines[1] !== "## Opus semantic review — Passed" ||
      !lines[3]?.startsWith("Commit: `" + head + "` · [Actions run](" + url + "/actions/runs/")) {
    return review("No passing review for the merged PR head");
  }
  if (lines[5] !== "**SemVer simulation**" || lines[6] !== "```json" || lines[8] !== "```") {
    return review("No pilot assessment for this head");
  }
  try {
    const { impact, confidence, reason, migration } = JSON.parse(lines[7]!);
    if (!impacts.includes(impact) || typeof reason !== "string" || !reason.trim() || reason.length > 300 ||
        typeof migration !== "string" || migration.length > 300) return review("Invalid Opus assessment");
    if (confidence !== "high") return review("Uncertain " + impact + " · " + reason);
    return { impact, reason, migration };
  } catch {
    return review("Unreadable Opus assessment");
  }
}

export function inspect(commit: Commit, run: Run = command) {
  const ref = commit.sha.slice(0, 12);
  const api = (path: string, ...args: string[]) => JSON.parse(run(["gh", "api", "repos/" + repo + path, ...args]));
  try {
    const pulls: Pull[] = api("/commits/" + commit.sha + "/pulls");
    const matches = pulls.filter(p => p.base.ref === "main" && p.merge_commit_sha === commit.sha && p.merged_at);
    if (matches.length !== 1) return { ref, ...review("No unique merged PR for this commit") };
    const pr = matches[0]!;
    const comments: Comment[] = api("/issues/" + pr.number + "/comments?per_page=100", "--paginate", "--slurp").flat();
    const original = assessment(pr.head.sha, comments);
    const id = { ref: "#" + pr.number, head: pr.head.sha };
    // Only the most recent explicit decision by a current maintainer for this exact head counts.
    for (const comment of comments.reverse()) {
      const match = /^\/semver ([a-f0-9]{40}) (major|minor|milestone|patch|none|review) ([^\r\n]{1,300})$/u.exec(comment.body.trim());
      if (!match || match[1] !== pr.head.sha || !match[3]!.trim()) continue;
      const login = comment.user.login;
      const role = api("/collaborators/" + encodeURIComponent(login) + "/permission");
      if (!["admin", "maintain"].includes(role.role_name)) continue;
      const milestone = match[2] === "milestone";
      return { ...id, impact: milestone ? "minor" as const : match[2] as Impact, milestone,
        reason: login + " chose " + match[2] + " · " + match[3] + " (Opus: " + original.impact + " · " + original.reason + ")",
        migration: original.migration };
    }
    return { ...id, ...original };
  } catch {
    return { ref, ...review("GitHub evidence unavailable") };
  }
}

export function recommend(previous: string, entries: Assessment[]) {
  const last = lastFinal([previous]);
  if (!last) throw new Error("Missing final tag");
  const [major, minor, patch] = last;
  const has = (impact: Impact) => entries.some(e => e.impact === impact);
  const approval = has("major");
  if (has("review")) return { bump: "review", proposal: "Maintainer review needed", approval };
  if (approval && major > 0) return { bump: "major", proposal: "v" + (major + 1) + ".0.0", approval };
  if (approval || entries.some(e => e.impact === "minor" && (major > 0 || e.milestone))) {
    return { bump: "minor", proposal: "v" + major + "." + (minor + 1) + ".0", approval };
  }
  if (has("minor") || has("patch")) return { bump: "patch", proposal: "v" + major + "." + minor + "." + (patch + 1), approval };
  return { bump: "none", proposal: "Skip release", approval };
}

const plain = (s: string) => s.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/[<>`*_~[\]\\@|!#]/gu, " ").replace(/\s+/gu, " ").trim();

export function report(night: number, previous: string, planned: string, sha: string, runUrl: string,
                       entries: (Assessment & { ref: string; head?: string })[], hold = "") {
  const { bump, proposal, approval } = recommend(previous, entries);
  const title = "Panel · SemVer simulation · Day " + night + "/7";
  const decision = previous + " → " + proposal + " (" + bump + ") · Current plan: " + (planned || plain(hold) || "no release");
  const gate = approval ? "Breaking change. A release manager would need to approve. No approval requested."
    : "Simulation only. Release and approval rules are unchanged.";
  const sorted = [...entries].sort((a, b) => impacts.indexOf(b.impact) - impacts.indexOf(a.impact));
  const rows = sorted.map(e => e.ref + " · " + e.impact + " · " + plain(e.reason) +
    (e.migration ? " · Migration: " + plain(e.migration) : ""));
  const compare = url + "/compare/" + previous + "..." + sha;
  const summary = ["## " + title, decision, gate, "[Changes through " + sha.slice(0, 12) + "](" + compare + ")",
    ...rows.map((row, i) => "- " + row.replace(/^#(\d+)/, "[#$1](" + url + "/pull/$1)") + (sorted[i]!.head ? " · `" + sorted[i]!.head + "`" : ""))].join("\n\n") + "\n";
  const block = (text: string) => ({ type: "TextBlock", wrap: true, text });
  const card = { type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null,
    content: { type: "AdaptiveCard", version: "1.4", body: [
      { ...block(title), weight: "Bolder", size: "Medium" }, block(decision), block(gate),
      block(impacts.map(i => i + ": " + entries.filter(e => e.impact === i).length).join(" · ")),
      ...rows.slice(0, 5).map(row => block(row.slice(0, 450))),
      block("[All results](" + runUrl + ") · [Compare](" + compare + ")"),
    ] } }] };
  return { summary, card };
}

export function simulate(night: number, env: NodeJS.ProcessEnv, run: Run = command) {
  const previous = env.PREVIOUS!;
  if (!lastFinal([previous])) throw new Error("No final version in the nightly plan");
  const entries = merges(mergedCommits(previous, "HEAD", { run })).map(c => inspect(c, run));
  return report(night, previous, env.PLANNED!, env.SHA!, env.RUN!, entries, env.PLAN_REASON);
}

export function automatic(env: NodeJS.ProcessEnv) {
  return env.GITHUB_RUN_ATTEMPT === "1" && env.GITHUB_REF === "refs/heads/main" && env.GITHUB_REPOSITORY === repo &&
    (env.GITHUB_EVENT_NAME === "schedule" || byTheTrigger(env.GITHUB_EVENT_NAME ?? "", 1, env.GITHUB_ACTOR ?? "", env.TRIGGER ?? ""));
}

// Never log the webhook, redirect the request or echo a response body.
export async function notify(webhook: string | undefined, card: unknown, send = fetch) {
  if (!webhook?.startsWith("https://")) throw new Error("Configure NIGHTLY_TEAMS_WEBHOOK");
  try {
    const response = await send(webhook, {
      method: "POST", redirect: "error", headers: { "content-type": "application/json" },
      body: JSON.stringify(card), signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return;
  } catch { /* The URL can appear in the error. */ }
  throw new Error("Teams did not accept the simulation. Check the workflow run history in Teams.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const night = pilotDay(env.PILOT_START ?? "", Date.now());
  const mode = process.argv[2];
  if (mode === "test") {
    if (!night) throw new Error("The seven-day simulation is inactive");
    const sample = report(night, "v0.1.8", "v0.1.9", env.GITHUB_SHA!, env.RUN!,
      [{ ref: "TEST", impact: "major", reason: "Synthetic breaking change to verify approval routing. No action required." }]);
    sample.card.attachments[0]!.content.body[0]!.text = "TEST · Panel SemVer simulation · No release";
    appendFileSync(env.GITHUB_STEP_SUMMARY!, "Synthetic notification test only.\n");
    await notify(env.NIGHTLY_TEAMS_WEBHOOK, sample.card);
  } else if (night && automatic(env) && mode === "notify") {
    await notify(env.NIGHTLY_TEAMS_WEBHOOK, JSON.parse(readFileSync(env.RUNNER_TEMP + "/semver.json", "utf8")));
  } else if (night && automatic(env) && mode === "plan") {
    const result = simulate(night, env);
    appendFileSync(env.GITHUB_STEP_SUMMARY!, result.summary);
    writeFileSync(env.RUNNER_TEMP + "/semver.json", JSON.stringify(result.card));
    appendFileSync(env.GITHUB_OUTPUT!, "ready=true\n");
  }
}
