// What a stage spec does to the core before the page is looked at: it puts a card on the board
// and has the worker pick it up, through `/api/act/*` as the panel's own buttons do. The requests go
// through the panel's address, so the proxy to the core is part of what is exercised.
import { expect, type APIRequestContext } from "@playwright/test";

/** What a card's text says to the scripted harness (stage/harness-scripted): the one line it reads. */
export function outcomeLine(outcome: string): string {
  return `scripted-outcome: ${outcome}`;
}

interface Outcome {
  ok: boolean;
  message: string;
  data: Record<string, unknown>;
}

export async function act(request: APIRequestContext, name: string, params: Record<string, unknown>): Promise<Outcome> {
  const response = await request.post(`/api/act/${name}`, { data: { params } });
  const outcome = (await response.json()) as Outcome;
  expect(response.ok() && outcome.ok, `${name}: ${outcome.message}`).toBe(true);
  return outcome;
}

export interface StagedCard {
  project: string;
  /** The card's number on the board, digits only, as the engine's jobs name it. */
  issue: string;
  /** The engine's state of the card's job, or "" while it has none. */
  state(): Promise<string>;
  /** Frees the lane: a job still at the merge gate is discarded, and any other job still holding it
   *  (parked, on hold, paused) is abandoned. A spec that failed before its card finished would
   *  otherwise hold the project's one lane, and the next spec's card would never start. */
  settle(): Promise<void>;
}

/** Files a card that asks the scripted harness for `outcome`, moves it to To do and scans the
 *  project until the worker has taken it: the poller's own tick is minutes away, `scan` is the same
 *  pickup on demand. */
export async function stageCard(
  request: APIRequestContext,
  card: { project: string; title: string; outcome: string },
): Promise<StagedCard> {
  const body = [
    "## Objective",
    "Add a marker file that shows the scripted harness ran.",
    outcomeLine(card.outcome),
    "",
    "## Acceptance criteria",
    "- scripted/out.txt exists",
    "- the file names the card",
  ].join("\n");
  const filed = await act(request, "card_create", { project: card.project, title: card.title, body });
  const issue = String(filed.data.issue).replace(/^#/, "");
  await act(request, "card_move", { project: card.project, issue, column: "TO-DO" });

  const state = async () => {
    const jobs = (await (await request.get("/api/v1/temporal/jobs")).json()) as { jobs: { project: string; issue: string; state: string }[] };
    return jobs.jobs.find((job) => job.project === card.project && job.issue === issue)?.state ?? "";
  };
  await expect
    .poll(async () => {
      if (await state()) return true;
      await act(request, "scan", { project: card.project });
      return Boolean(await state());
    }, { timeout: 60_000, message: `the worker never took ${card.project} #${issue}` })
    .toBe(true);
  const settle = async () => {
    const now = await state();
    if (now === "awaiting_your_merge") await act(request, "discard", { project: card.project, issue });
    // Best effort, and never an error of its own: this runs after a spec that may already have failed.
    else if (now && now !== "merged") await request.post("/api/act/skip", { data: { params: { project: card.project, issue } } });
  };
  return { project: card.project, issue, state, settle };
}
