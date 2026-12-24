// What a stage spec does to the core before the page is looked at: it puts a card on the board
// and has the worker pick it up, through `/api/act/*` as the panel's own buttons do. The requests go
// through the panel's address, so the proxy to the core is part of what is exercised.
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { test as base } from "../test";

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
  /** Frees the lane: a job still at the merge gate is discarded, one at the production gate is
   *  released, a running one is stopped, and any other job still holding it (parked, on hold,
   *  paused) is abandoned. A spec that failed before its card finished would otherwise hold the
   *  project's one lane, and the next spec's card would never start. */
  settle(): Promise<void>;
}

/** Who the stage lets approve a production release (scripts/stage.bash). */
export const APPROVER = { approver: "operator", password: "test-password" };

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
    // The core refuses to stop a job at the production gate: an answer is the one way out of it.
    else if (now === "awaiting_prod_approval") await request.post(`/api/temporal/approve/${card.project}/${issue}`, { data: { ...APPROVER, version: `0.0.${issue}` } });
    // A running job has no park to skip: it is stopped.
    else if (now === "running") await request.post("/api/act/stop", { data: { params: { project: card.project, issue, reason: "the spec ended" } } });
    else if (now && !ENDED.has(now)) await request.post("/api/act/skip", { data: { params: { project: card.project, issue } } });
  };
  return { project: card.project, issue, state, settle };
}

/** The states a job ends in: nothing is left holding the lane. */
const ENDED = new Set(["merged", "skipped", "done", "failed"]);

/** `test`, with the cards a spec files on the stage settled when it ends, whatever its verdict: a
 *  card left at a gate, parked or paused holds the project's one lane, and the next spec's card
 *  would never start. */
export const test = base.extend<{ stage: (card: { project: string; title: string; outcome: string }) => Promise<StagedCard> }>({
  // Playwright's second argument is named `provide` here: `use` reads as a React hook to the linter.
  stage: async ({ request }, provide) => {
    const filed: StagedCard[] = [];
    await provide(async (card) => {
      const staged = await stageCard(request, card);
      filed.push(staged);
      return staged;
    });
    for (const card of filed) await card.settle();
  },
});

export interface InboxItem {
  project: string;
  issue: string;
  kind: string;
  note?: string;
  review?: { word?: string; clause?: string };
  decision?: {
    context?: string;
    options?: { key: string; label: string; consequence?: string }[];
    advice?: { summary?: string; recommend?: string; rationale?: string; watch_outs?: string } | null;
  };
}

/** What the server's inbox says of a card: the words a page is expected to show, read from here and
 *  never restated by a spec. */
export async function inboxItem(request: APIRequestContext, card: StagedCard): Promise<InboxItem | undefined> {
  const items = (await (await request.get("/api/v1/inbox")).json()) as InboxItem[];
  return items.find((item) => item.project === card.project && item.issue === card.issue);
}

/** The card's ask in the Needs you column. */
export function askOf(page: Page, card: StagedCard): Locator {
  return page
    .getByRole("complementary", { name: "Needs you" })
    .locator("li")
    .filter({ has: page.getByRole("link", { name: new RegExp(`^${card.project} #${card.issue}\\b`) }) });
}

/** Presses an answer and returns what the panel sent the core and what the core said, after the
 *  panel has said it. `path` is the route the answer travels. */
export async function answered(page: Page, path: RegExp, press: () => Promise<void>): Promise<{ sent: unknown; said: { ok?: boolean; message?: string } }> {
  const response = page.waitForResponse((r) => r.request().method() === "POST" && path.test(new URL(r.url()).pathname));
  await press();
  const reply = await response;
  expect(reply.ok()).toBeTruthy();
  const said = (await reply.json()) as { ok?: boolean; message?: string };
  expect(said.ok).not.toBe(false);
  expect(said.message, "the core says what it did").toBeTruthy();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(said.message!);
  return { sent: reply.request().postDataJSON(), said };
}
