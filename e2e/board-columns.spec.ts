import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./test";
import { cardsIn, editBoard, literally, quietEngine } from "./board-routes";

// How a board's columns are read and drawn, held here for the core's guards that read panel.html
// (#15, #230). A column is known by the stage key the server gives it, never by its name; what it
// means is the server's sentence for that stage; and a card dropped anywhere on it moves there.

const column = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${literally(name)},`) });
const toasts = (page: Page) => page.getByRole("region", { name: "Notifications" }).getByRole("listitem");

async function stageMeanings(page: Page): Promise<Map<string, string>> {
  const words = (await (await page.request.get("/api/v1/vocabulary")).json()) as { board_stages: { key: string; meaning: string }[] };
  return new Map(words.board_stages.map((s) => [s.key, s.meaning]));
}

// The core's tests/test_the_panel_says_what_every_platform_column_means.py.
test("every column the platform makes is drawn with what its stage means, read by its key", async ({ page }) => {
  const meaning = await stageMeanings(page);
  const read = (await (await page.request.get("/api/v1/board/harbour-ledger")).json()) as { columns: string[]; column_keys: string[] };
  // The rig's board is the one `project init` makes, so it has a column for every stage there is.
  expect([...read.column_keys].sort()).toEqual([...meaning.keys()].sort());
  await page.goto("/p/harbour-ledger/board");
  for (const [i, name] of read.columns.entries()) {
    const key = read.column_keys[i]!;
    await expect(column(page, name), `${name} is drawn as the ${key} stage`).toHaveAttribute("data-stage", key);
    await expect(column(page, name).locator("header"), `${name} says what ${key} means`).toHaveAttribute("title", meaning.get(key)!);
  }
});

// The core's tests/test_the_board_view_says_which_stage_each_column_is.py, its page part.
test("a renamed queue is the queue, a park named like the review wait is the park, and a column of no stage says nothing", async ({ page }) => {
  const meaning = await stageMeanings(page);
  // As a tracker that names its own columns would answer: the queue called "Pronto", the park
  // called "Needs Review", and a column called TO-DO that the project mapped to no stage. The card
  // is kept where the last move put it, so the board read after each move agrees with it.
  let at = "Backlog";
  await editBoard(page, "atlas-docs", (read) => {
    const card = (read.cards ?? []).find((c) => c.column === read.backlog_column)!;
    return {
      ...read,
      columns: ["Backlog", "Pronto", "TO-DO", "Needs Review", "Done"],
      column_keys: ["backlog", "todo", "", "needs_action", "done"],
      pickup_column: "Pronto",
      backlog_column: "Backlog",
      cards: [{ ...card, column: at }],
    };
  });
  const moves: { issue: string; column: string }[] = [];
  await page.route("**/api/act/card_move", async (route) => {
    const params = (route.request().postDataJSON() as { params: { issue: string; column: string } }).params;
    moves.push({ issue: params.issue, column: params.column });
    at = params.column;
    await route.fulfill({ json: { ok: true, message: `moved to ${params.column}`, code: "", data: {} } });
  });
  await page.goto("/p/atlas-docs/board");

  await expect(column(page, "Pronto")).toHaveAttribute("data-stage", "todo");
  await expect(column(page, "Pronto").locator("header")).toContainText("Pickup");
  await expect(column(page, "Needs Review")).toHaveAttribute("data-stage", "needs_action");
  await expect(column(page, "Needs Review").locator("header")).toHaveAttribute("title", meaning.get("needs_action")!);
  // The name is the platform's queue's; the stage is none, so nothing is said about it.
  await expect(column(page, "TO-DO")).not.toHaveAttribute("data-stage");
  await expect(column(page, "TO-DO").locator("header")).not.toHaveAttribute("title");
  await expect(column(page, "TO-DO").locator("header")).not.toContainText("Pickup");

  const ref = (await column(page, "Backlog").locator("[data-card]").first().getAttribute("data-card"))!;
  const card = page.locator(`[data-card="${ref}"]`);
  await card.focus();
  await page.keyboard.press("ArrowRight");
  await expect(toasts(page).filter({ hasText: `#${ref} is in the queue` })).toHaveCount(1);
  await expect(column(page, "Pronto").locator(`[data-card="${ref}"]`)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => moves).toEqual([
    { issue: ref, column: "Pronto" },
    { issue: ref, column: "TO-DO" },
  ]);
  await expect(toasts(page).filter({ hasText: "moved to TO-DO" })).toHaveCount(1);
  await expect(toasts(page).filter({ hasText: "is in the queue" })).toHaveCount(1);
  await page.unrouteAll({ behavior: "wait" });
});

/** Drags `card` with the mouse, as a person does, and lets go over the middle of `target`. */
async function drag(page: Page, card: Locator, target: Locator) {
  const from = (await card.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Past the few pixels a click may wander before it counts as a drag.
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 });
  const to = (await target.boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
}

// The core's tests/test_a_drop_on_a_columns_header_moves_the_card.py. Each move is answered here,
// so nothing reaches a column pickup reads.
test.describe("a card dropped on a column", () => {
  async function recordMoves(page: Page) {
    const moves: { issue: string; column: string }[] = [];
    await page.route("**/api/act/card_move", async (route) => {
      const params = (route.request().postDataJSON() as { params: { issue: string; column: string } }).params;
      moves.push({ issue: params.issue, column: params.column });
      await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
    });
    return moves;
  }

  for (const part of ["header", "list"] as const) {
    test(`moves there once when it lands on the column's ${part}`, async ({ page }) => {
      const moves = await recordMoves(page);
      const [ref] = await cardsIn(page, "atlas-docs", "Backlog", 1);
      const todo = column(page, "TO-DO");
      await drag(page, page.locator(`[data-card="${ref}"]`), part === "header" ? todo.locator("header") : todo.locator("ol"));
      await expect.poll(() => moves).toEqual([{ issue: ref, column: "TO-DO" }]);
      // One drop, one move: nothing else asks again once the board has settled.
      await page.waitForTimeout(500);
      expect(moves).toHaveLength(1);
      await page.unrouteAll({ behavior: "wait" });
    });
  }

  test("moves to the column it was dropped on, whichever column that is", async ({ page }) => {
    // Only the reads this test causes: each of the engine's frames reads the board again.
    await quietEngine(page);
    const [ref] = await cardsIn(page, "atlas-docs", "Backlog", 1);
    // EACH MOVE IS KEPT, as a tracker that took it would keep it: the read after a move places the
    // card where it was dropped. Put back in Backlog instead, a read that landed after the next drag
    // had begun redrew the card in another column, a new element, and that drag ended with nothing
    // dropped: twice on Linux CI (#253), at a different column each time.
    let at = "Backlog";
    await editBoard(page, "atlas-docs", (read) => ({ ...read, poll_seconds: 0, cards: read.cards?.map((c) => (c.ref === ref ? { ...c, column: at } : c)) }));
    const moves: { issue: string; column: string }[] = [];
    await page.route("**/api/act/card_move", async (route) => {
      const params = (route.request().postDataJSON() as { params: { issue: string; column: string } }).params;
      moves.push({ issue: params.issue, column: params.column });
      at = params.column;
      await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
    });
    const read = (await (await page.request.get("/api/v1/board/atlas-docs")).json()) as { columns: string[] };
    const others = read.columns.filter((name) => name !== "Backlog");
    expect(others.length).toBeGreaterThan(1);
    for (const name of others) {
      await expect(column(page, at).locator(`[data-card="${ref}"]`)).toBeVisible();
      // The middle of the column: which part of a column takes a drop is the tests above; this one
      // holds that each column's drop names that column.
      await drag(page, page.locator(`[data-card="${ref}"]`), column(page, name));
      await expect.poll(() => moves.at(-1)).toEqual({ issue: ref, column: name });
      await expect(column(page, name).locator(`[data-card="${ref}"]`)).toBeVisible();
    }
    expect(moves.map((m) => m.column)).toEqual(others);
    await page.unrouteAll({ behavior: "wait" });
  });
});
