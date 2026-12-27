// What a stage spec does to the core before the page is looked at: it puts a card on the board
// and has the worker run it, through `/api/act/*` as the panel's own buttons do. The requests go
// through the panel's address, so the proxy to the core is part of what is exercised.
//
// THE STAGE HAS SIX LINES (scripts/stage.bash). `stage` and `release` are empty and pickup takes
// their cards; the other four are the synthetic world (stage/world), full of cards that never run:
// their pickup is off, so a spec that reads a world line finds it as the seed left it, and one that
// needs a run there starts a card of its own by name. `test`'s `stage` does either, and leaves the
// line as it found it.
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

/** A job as the engine lists it, in the fields a spec asks. */
interface Job {
  project: string;
  issue: string;
  /** Where it stands ("awaiting_your_merge", "on_hold", …). */
  state: string;
  /** "running" until the job has ended, whatever it waits for meanwhile. */
  status: string;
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
   *  project's one lane, and the next spec's card would never start. Then the card is closed, so the
   *  board has the cards it had; one that was merged stays in Done, as delivered work does. A card
   *  already settled is left alone. */
  settle(): Promise<void>;
}

/** What a spec asks for: a card of `project` whose text asks the scripted harness for `outcome`. */
interface CardToStage {
  project: string;
  title: string;
  outcome: string;
  /** Files it as the product role opens the card a person asked it for, and not on the board. The core
   *  lets the product room narrow what a stopped card must meet only on such a card. */
  filedBy?: "product role";
}

/** What `test` hands a spec as `stage`. */
export type Stage = (card: CardToStage) => Promise<StagedCard>;

/** The lines whose cards pickup takes. On the synthetic world's a card is started by name. */
const PICKED_UP = new Set(["stage", "release"]);

/** The engine's jobs. `jobs` is null when the engine did not answer the core in time, which happens
 *  while it is busy: that is a read to ask again, not a floor with no job. */
async function jobs(request: APIRequestContext): Promise<Job[]> {
  let read: Job[] | null = null;
  await expect
    .poll(async () => {
      read = ((await (await request.get("/api/v1/temporal/jobs")).json()) as { jobs: Job[] | null }).jobs;
      return read !== null;
    }, { timeout: 30_000, message: "the engine's jobs could not be read" })
    .toBe(true);
  return read!;
}

/** Who the stage lets approve a production release (scripts/stage.bash). */
export const APPROVER = { approver: "operator", password: "test-password" };

/** Files a card that asks the scripted harness for `outcome`, and has the worker take it. Where pickup
 *  is on, the card is moved to To do and the project scanned until it is taken: the poller's own tick
 *  is minutes away, `scan` is the same pickup on demand. On a line of the synthetic world it is
 *  started by name, which takes this card and no other. `filed` is handed the card as soon as it is on
 *  the board: one the worker never took has to be settled too, or it is taken later. */
async function stageCard(request: APIRequestContext, card: CardToStage, filed: (card: StagedCard) => void): Promise<StagedCard> {
  const body = [
    "## Objective",
    "Add a marker file that shows the scripted harness ran.",
    outcomeLine(card.outcome),
    "",
    "## Acceptance criteria",
    "- the change adds a file of the card's own",
    "- the file names the card",
  ].join("\n");
  const text = { project: card.project, title: card.title, body };
  const created = card.filedBy === "product role" ? await act(request, "product_file_ticket", { ...text, yes: true }) : await act(request, "card_create", text);
  const issue = String(created.data.issue ?? created.data.ref).replace(/^#/, "");
  const params = { project: card.project, issue };

  const job = async () => (await jobs(request)).find((one) => one.project === card.project && one.issue === issue);
  const state = async () => (await job())?.state ?? "";
  const staged = { ...params, state, settle: settler(request, params, job) };
  filed(staged);
  if (PICKED_UP.has(card.project)) {
    await act(request, "card_move", { ...params, column: "TO-DO" });
    await expect
      .poll(async () => {
        if (await state()) return true;
        await act(request, "scan", { project: card.project });
        return Boolean(await state());
      }, { timeout: 60_000, message: `the worker never took ${card.project} #${issue}` })
      .toBe(true);
  } else {
    // Refused while a card merged or stopped a moment ago still holds the lane, and asked again.
    let refused = "";
    await expect
      .poll(async () => {
        const said = (await (await request.post("/api/act/start", { data: { params: { ...params, durable: true } } })).json()) as Outcome;
        refused = said.ok ? "" : said.message;
        return refused;
      }, { timeout: 60_000, message: `${card.project} #${issue} never started` })
      .toBe("");
    await expect.poll(state, { timeout: 60_000 }).not.toBe("");
  }
  return staged;
}

/** What settles a card. Never an error of its own: it runs after a spec that may already have failed.
 *  ASKED UNTIL IT IS DONE. A read the core could not make once left a held card on its line, and the
 *  three specs after it that needed the line failed for it. */
function settler(request: APIRequestContext, params: { project: string; issue: string }, job: () => Promise<Job | undefined>) {
  const { project, issue } = params;
  const answer = (name: string, more = {}) => request.post(`/api/act/${name}`, { data: { params: { ...params, ...more } } });
  let settled = false;
  let answeredAt = 0;
  /** One step: true once the job has ended and its card is closed. */
  const step = async () => {
    const now = await job();
    if (now?.status !== "running") {
      if (now?.state === "merged" || now?.state === "done") return true;
      return (await answer("card_close", { reason: "the spec ended" })).ok();
    }
    // An answer takes a moment to end the job, and is given again only when it did not.
    if (Date.now() - answeredAt < 15_000) return false;
    answeredAt = Date.now();
    if (now.state === "awaiting_your_merge") await answer("discard");
    // The core refuses to stop a job at the production gate: an answer is the one way out of it.
    else if (now.state === "awaiting_prod_approval") await request.post(`/api/temporal/approve/${project}/${issue}`, { data: { ...APPROVER, version: `0.0.${issue}` } });
    // A running job has no park to skip: it is stopped.
    else if (now.state === "running") await answer("stop", { reason: "the spec ended" });
    else await answer("skip");
    return false;
  };
  return async () => {
    for (const until = Date.now() + 90_000; !settled && Date.now() < until; ) {
      settled = await step().catch(() => false);
      if (!settled) await new Promise((done) => setTimeout(done, 500));
    }
  };
}

/** `test`, with the cards a spec files on the stage settled when it ends, whatever its verdict: a
 *  card left at a gate, parked or paused holds the project's one lane, and the next spec's card
 *  would never start. */
export const test = base.extend<{ stage: Stage }>({
  // Playwright's second argument is named `provide` here: `use` reads as a React hook to the linter.
  stage: async ({ request }, provide) => {
    const filed: StagedCard[] = [];
    await provide((card) => stageCard(request, card, (staged) => filed.push(staged)));
    for (const card of filed) await card.settle();
  },
});

/** One card for every test of a `describe` that only reads it: staged before the first, waited for until
 *  it stands at `state`, and settled after the last. Called in the `describe`; what it returns gives
 *  the card inside a test. A card a test answers is staged by that test. */
export function stagedForAll(card: CardToStage, state: string): () => StagedCard {
  let request: APIRequestContext | undefined;
  let staged: StagedCard | undefined;
  test.beforeAll(async ({ playwright, baseURL }) => {
    // Of its own: the `request` of a hook ends with the hook, and the tests ask for the card's state.
    request = await playwright.request.newContext({ baseURL });
    await stageCard(request, card, (filed) => (staged = filed));
    await expect.poll(async () => staged!.state(), { timeout: 60_000 }).toBe(state);
  });
  test.afterAll(async () => {
    await staged?.settle();
    await request?.dispose();
  });
  return () => staged!;
}

export interface InboxItem {
  project: string;
  issue: string;
  kind: string;
  note?: string;
  pr_url?: string;
  review?: { word?: string; clause?: string };
  options?: { key: string; label: string; consequence?: string }[];
  decision?: {
    question?: string;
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

/** What a review found, as the core sends it. */
export interface Finding {
  severity: string;
  description: string;
  file?: string;
  line?: number;
}

interface JournalLine {
  kind: string;
  message: string;
  data?: { detail?: Finding[] };
}

/** What the run wrote in its journal, oldest first. */
export async function journal(request: APIRequestContext, card: StagedCard): Promise<JournalLine[]> {
  return (await request.get(`/api/jobs/${card.project}/${card.issue}/events`)).json() as Promise<JournalLine[]>;
}

/** Has the page's person be Ana, signed in and an approver. The stage's core signs nobody in and calls
 *  nobody an approver, so these two are answered for it; everything else it says of them is its own. */
export async function asAna(page: Page) {
  type Said = Record<string, unknown> & { actions?: Record<string, unknown> };
  const change = (path: string, more: (said: Said) => Said) =>
    page.route((url) => url.pathname === path, async (route) => {
      const said = (await (await route.fetch()).json()) as Said;
      await route.fulfill({ json: more(said) });
    });
  await change("/api/v1/whoami", (who) => ({ ...who, id: "ana", display: "Ana Lima", known: true, logout: "/auth/logout" }));
  await change("/api/v1/may", (may) => ({ ...may, actions: { ...may.actions, approve_prod: { allowed: true } } }));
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
