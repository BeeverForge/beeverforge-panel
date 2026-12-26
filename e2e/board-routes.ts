// The board's reads as a test matches them. One route, `/api/v1/board/<project>`, answers the board,
// a card (`?card=`) and a pull request (`?pr=`), so a test that changes one must not change the
// others by matching the path alone.
import type { Page, Request } from "@playwright/test";

/** A card on the board, as `/api/v1/board/<project>` lists it. */
export interface BoardCard {
  ref?: string;
  column?: string | null;
  title?: string;
  labels?: string[] | null;
  updated_at?: string | null;
}

/** The board read, in the fields these tests change (the panel's own is `src/api/types.ts`). */
export interface BoardRead {
  columns?: string[] | null;
  column_keys?: string[] | null;
  pickup_column?: string | null;
  backlog_column?: string | null;
  cards?: BoardCard[] | null;
  poll_seconds?: number | null;
  board?: boolean | null;
  card?: Record<string, unknown> | null;
  pr?: Record<string, unknown> | null;
}

const path = (project: string) => `/api/v1/board/${encodeURIComponent(project)}`;

/** The read of the board itself. */
export const boardRead = (project: string) => (url: URL) =>
  url.pathname === path(project) && !url.searchParams.has("card") && !url.searchParams.has("pr");

/** The read of one card on the board, or of any card when `ref` is not given. */
export const cardRead = (project: string, ref?: string) => (url: URL) =>
  url.pathname === path(project) && url.searchParams.has("card") && (ref === undefined || url.searchParams.get("card") === ref);

/** The read of one pull request on the board. */
export const prRead = (project: string, ref: string) => (url: URL) => url.pathname === path(project) && url.searchParams.get("pr") === ref;

export const isBoardRead = (project: string) => (request: Request) => request.method() === "GET" && boardRead(project)(new URL(request.url()));

/** Holds back the engine's stream: each of its frames for a line asks that line's board again, and
 *  a test that counts the board's reads, or drags a card, must have only the reads it caused. */
export async function quietEngine(page: Page) {
  await page.route("**/api/temporal/stream", (route) => route.abort());
}

/** The board as the core reads it, changed by `edit` on its way to the page. */
export async function editBoard(page: Page, project: string, edit: (board: BoardRead) => BoardRead) {
  await page.route(boardRead(project), async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: edit((await response.json()) as BoardRead) });
  });
}

/** The board as the core read it the first time, changed by `edit`, then answered from memory: a test
 *  of how often the page asks must not wait on how long the core takes to answer. The page asks again
 *  a whole interval after each answer, so a core that takes two seconds turns a 1 s row into 3 s. */
export async function heldBoard(page: Page, project: string, edit: (board: BoardRead) => BoardRead) {
  let held: BoardRead | undefined;
  await page.route(boardRead(project), async (route) => {
    if (!held) held = edit((await (await route.fetch()).json()) as BoardRead);
    await route.fulfill({ json: held });
  });
}

/** A card the stage does not hold, answered as the server answers a card nobody has started. */
export function cardAnswer(ref: string, card: Record<string, unknown> = {}): BoardRead {
  return {
    card: { ref, readable: true, title: `Card ${ref}`, body: "## Objective\n\nA card the test made.", comments: [], state: "open", open: true, started: false, finished: false, removes: true, words: {}, ...card },
  };
}

/** The card the address names, read back from `?card=`: the router writes a reference that reads as
 *  a number as JSON (`"12"`), so it stays a string when it is read again. */
export function cardIn(url: URL): string | null {
  const raw = url.searchParams.get("card");
  if (raw === null) return null;
  try {
    return String(JSON.parse(raw));
  } catch {
    return raw;
  }
}

/** The first `n` cards of a column, in the order the board draws them. */
export async function cardsIn(page: Page, project: string, column: string, n: number): Promise<string[]> {
  await page.goto(`/p/${project}/board`);
  const cards = page.getByRole("region", { name: new RegExp(`^${column}\\b`) }).locator("[data-card]");
  await cards.nth(n - 1).waitFor();
  return (await cards.evaluateAll((els) => els.map((el) => el.getAttribute("data-card") ?? ""))).slice(0, n);
}

/** A string matched as itself inside a regular expression. */
export const literally = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
