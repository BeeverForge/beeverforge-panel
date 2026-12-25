// The two reads of the tasks that went badly (`/api/v1/tasks/{project}` and `/{ref}`, #19), with
// invented records: the rig runs no worker, so it has none. One task of each kind the panel draws
// apart: repaired, parked with nothing else recorded, a review that judged nothing, and one with
// the criteria its review used. What nothing recorded is `null`, as the core answers it.
import { Refused } from "./factory.ts";

interface Card {
  ref: string;
  title: string;
}

const REASONS = ["repair", "intervention", "inconclusive_review", "cost"];
const NO_CRITERIA = { recorded: false, id: null, version: null, hash: null, source: null, said: "This attempt recorded no review criteria. The configuration in force now is not shown in its place." };
const CRITERIA = { recorded: true, id: "review", version: "3", hash: "9f2c41d07a", source: "https://example.invalid/repo/blob/9f2c41d07a/rubric.yaml", said: "The criteria this attempt recorded." };

const ago = (days: number, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString();

/** The project's four tasks, on its own cards where it has them, so that "Open the card" opens one. */
function invented(cards: Card[]) {
  const card = (i: number) => cards[i] ?? { ref: String(901 + i), title: `Invented task ${i + 1}` };
  return [
    {
      ...card(0), state: "merged", repairs: 2, interventions: 0, inconclusive_reviews: 0, cost_usd: 4.82, unpriced_passes: 0, days: 1,
      journal: "read", pr: 41,
      reviews: [
        {
          verdict: "changes requested (score 58)", inconclusive: false, cost_usd: 0.21, criteria: CRITERIA,
          findings: [
            { severity: "high", description: "The export leaves out the lines reconciled on a Sunday.", file: "reports/export.py", line: 42, criterion: "Every reconciled line of the week is in the file", in_scope: true },
            { severity: "low", description: "A helper's name no longer says what it returns.", file: "reports/dates.py", line: null, criterion: null, in_scope: false },
          ],
        },
        { verdict: "approved (score 91)", inconclusive: false, cost_usd: 0.12, criteria: NO_CRITERIA, findings: [] },
      ],
      gates: [{ result: "tests: FAIL", command: "npm test", exit_code: 1 }, { result: "tests: PASS", command: "npm test", exit_code: 0 }],
      parks: [],
      attempts: [{ state: "merged", repair_passes: 2, review_rounds: 2, recoveries: 0, total_cost_usd: 4.82, wall_s: 1860 }],
    },
    {
      ...card(1), state: "on_hold", repairs: null, interventions: 1, inconclusive_reviews: null, cost_usd: null, unpriced_passes: 1, days: 3,
      journal: "absent", pr: null, reviews: null, gates: null,
      parks: [{ by: "pipeline", note: "The gate failed and the card waits for a person.", cause: "gate_failed" }],
      attempts: [],
    },
    {
      ...card(2), state: "awaiting_your_merge", repairs: 0, interventions: null, inconclusive_reviews: 1, cost_usd: 1.4, unpriced_passes: 1, days: 6,
      journal: "read", pr: 44,
      reviews: [{ verdict: "the review did not complete", inconclusive: true, cost_usd: null, criteria: NO_CRITERIA, findings: [] }],
      gates: [],
      parks: [],
      attempts: [{ state: "awaiting_your_merge", repair_passes: 0, review_rounds: 1, recoveries: null, total_cost_usd: 1.4, wall_s: null }],
    },
    {
      ...card(3), state: "merged", repairs: 1, interventions: 2, inconclusive_reviews: null, cost_usd: 9.05, unpriced_passes: 0, days: 40,
      journal: "unreadable", pr: 37, reviews: null, gates: null,
      parks: [{ by: null, note: null, cause: null }],
      attempts: [{ state: "merged", repair_passes: 1, review_rounds: null, recoveries: 1, total_cost_usd: 9.05, wall_s: 4200 }],
    },
  ];
}
type Task = ReturnType<typeof invented>[number];

function why(t: Task, minRepairs: number, minCost: number | null) {
  const out: { reason: string; said: string }[] = [];
  if (t.repairs !== null && t.repairs >= minRepairs) out.push({ reason: "repair", said: `${t.repairs} repair pass(es)` });
  if (t.interventions) out.push({ reason: "intervention", said: `${t.interventions} park(s), resumption(s) or adjustment(s)` });
  if (t.inconclusive_reviews) out.push({ reason: "inconclusive_review", said: `${t.inconclusive_reviews} review(s) that judged nothing` });
  if (minCost !== null && t.cost_usd !== null && t.cost_usd >= minCost) out.push({ reason: "cost", said: `recorded cost of US$ ${t.cost_usd.toFixed(2)}, at or above the ${minCost.toFixed(2)} asked for` });
  return out;
}

const head = (project: string, t: Task) => ({
  ref: t.ref,
  title: t.title,
  state: t.state,
  pr_url: t.pr === null ? null : `https://example.invalid/${encodeURIComponent(project)}/pull/${t.pr}`,
  repairs: t.repairs,
  interventions: t.interventions,
  inconclusive_reviews: t.inconclusive_reviews,
  cost_usd: t.cost_usd,
  unpriced_passes: t.unpriced_passes,
});

export function taskList(project: string, cards: Card[], query: URLSearchParams) {
  const until = new Date(query.get("until") || Date.now());
  const since = new Date(query.get("since") || until.getTime() - 30 * 86_400_000);
  const reason = query.get("reason") ?? "";
  const minRepairs = Number(query.get("min_repairs") ?? 1);
  const minCost = query.get("min_cost") === null ? null : Number(query.get("min_cost"));
  const limit = Number(query.get("limit") ?? 50);
  const cursor = query.get("cursor") ?? "";
  if (!(since <= until)) throw new Refused(400, "since and until must be ISO-8601 times, since not after until");
  if (reason && !REASONS.includes(reason)) throw new Refused(400, `reason must be one of ${REASONS.join(", ")}`);
  if (reason === "cost" && minCost === null) throw new Refused(400, "reason=cost needs min_cost, the cost a task is listed from");
  if (!(minRepairs >= 1) || (minCost !== null && !(minCost > 0)) || !(limit >= 1 && limit <= 200)) throw new Refused(400, "min_repairs, min_cost or limit is out of range");
  if (cursor && !/^\d{1,9}$/.test(cursor)) throw new Refused(400, `that cursor is not one this read gave: '${cursor}'`);
  const window = invented(cards)
    .map((t) => ({ t, at: ago(t.days) }))
    .filter(({ at }) => new Date(at) >= since && new Date(at) <= until);
  const found = window
    .map(({ t, at }) => ({ ...head(project, t), last_recorded: at, why: why(t, minRepairs, minCost) }))
    .filter((t) => t.why.length && (!reason || t.why.some((w) => w.reason === reason)));
  const page = found.slice(Number(cursor || 0), Number(cursor || 0) + limit);
  const after = Number(cursor || 0) + page.length;
  const lacking = (key: "repairs" | "interventions" | "inconclusive_reviews" | "cost_usd") => window.filter(({ t }) => t[key] === null).length;
  return {
    project,
    store: "read",
    since: since.toISOString(),
    until: until.toISOString(),
    tasks: page,
    total: found.length,
    in_window: window.length,
    not_recorded: { repairs: lacking("repairs"), interventions: lacking("interventions"), inconclusive_reviews: lacking("inconclusive_reviews"), cost_usd: lacking("cost_usd") },
    next_cursor: after < found.length ? String(after) : "",
    said: {
      title: `${project} — tasks that went badly, from ${since.toISOString().slice(0, 10)} to ${until.toISOString().slice(0, 10)}`,
      scope: "A task is read here when something was recorded about it in the window, and its numbers cover its whole record. A task missing from the list is not shown to be fine: see how many have a fact that was not recorded.",
      not_recorded: "not recorded",
    },
  };
}

export function taskDetail(project: string, cards: Card[], ref: string) {
  const t = invented(cards).find((one) => one.ref === ref);
  if (!t) throw new Refused(404, `nothing is recorded about card ${ref}`);
  const at = ago(t.days);
  const read = t.journal === "read";
  return {
    ...head(project, t),
    project,
    store: "read",
    why: why(t, 1, null),
    journal: t.journal,
    acceptance: null,
    reviews: (t.reviews ?? []).map((r, i) => ({ ts: ago(t.days, 2 - i), findings_count: r.findings.length, ...r })),
    reviews_total: read ? (t.reviews ?? []).length : null,
    gates: (t.gates ?? []).map((g, i) => ({ ts: ago(t.days, 2 - i), ...g })),
    gates_total: read ? (t.gates ?? []).length : null,
    parks: t.parks.map((p) => ({ ts: at, ...p })),
    parks_total: t.parks.length,
    attempts: t.attempts.map((a) => ({ ts: at, ...a })),
    attempts_total: t.attempts.length,
    said: {
      not_recorded: "not recorded",
      acceptance: "The result per acceptance criterion and the review's dimensions are not in the records; the pull request carries the review.",
      criteria: NO_CRITERIA.said,
      ...(read ? {} : { journal: t.journal === "absent" ? "No journal of this task is here, so its reviews and gate results are not recorded." : "The journal of this task could not be read, so its reviews and gate results are unknown." }),
    },
  };
}
