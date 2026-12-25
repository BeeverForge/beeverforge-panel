import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { cardAnswer, cardIn, cardRead, cardsIn, editBoard, literally, prRead, quietEngine } from "../board-routes";

// The core's tests/test_a_card_keeps_its_address.py, held here (#15, #230). The address names the
// card or pull request that is open, so a reload, Back, Forward and a link someone kept land on it,
// and nothing but the address opens one: a read that answers late cannot bring back a card the
// person has left. Backlog cards are used because the simulator never moves them.
const project = "harbour-ledger";
const board = `/p/${project}/board`;

const drawerOf = (page: Page, ref: string) => page.getByRole("dialog", { name: new RegExp(`^#${literally(ref)}\\b`) });
const onBoard = (url: URL) => url.pathname === board;

test("an old card address opens its card on the board, and a reload keeps it open", async ({ page }) => {
  const [ref] = await cardsIn(page, project, "Backlog", 1);
  await page.goto(`/p/${project}/card/${ref}`);
  await expect(page).toHaveURL((url) => onBoard(url) && cardIn(url) === ref);
  await expect(drawerOf(page, ref!)).toBeVisible();
  await page.reload();
  await expect(drawerOf(page, ref!)).toBeVisible();
  await expect(page).toHaveURL((url) => onBoard(url) && cardIn(url) === ref);
});

test("Back and Forward reopen the card that was open at each step, and the board between them", async ({ page }) => {
  const [a, b] = await cardsIn(page, project, "Backlog", 2);
  await page.locator(`[data-card="${a}"]`).click();
  await expect(drawerOf(page, a!)).toBeVisible();
  // Closing writes the board's own address, so Back has a card to return to.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL((url) => onBoard(url) && url.search === "");
  await page.locator(`[data-card="${b}"]`).click();
  await expect(drawerOf(page, b!)).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(drawerOf(page, a!)).toBeVisible();
  await expect(page).toHaveURL((url) => cardIn(url) === a);
  await page.goForward();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goForward();
  await expect(drawerOf(page, b!)).toBeVisible();
  await expect(page).toHaveURL((url) => cardIn(url) === b);
});

test("a preview link keeps asking for the preview until another card is opened, and closing goes back to the board", async ({ page }) => {
  const [a, b] = await cardsIn(page, project, "Backlog", 2);
  const previewing = (url: URL, ref: string) => onBoard(url) && cardIn(url) === ref && url.searchParams.get("preview") === "true";
  await page.goto(`/p/${project}/preview/${a}`);
  await expect(page).toHaveURL((url) => previewing(url, a!));
  await expect(drawerOf(page, a!)).toBeVisible();
  await page.reload();
  await expect(drawerOf(page, a!)).toBeVisible();
  await expect(page).toHaveURL((url) => previewing(url, a!));

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL((url) => onBoard(url) && url.search === "");
  await page.goBack();
  await expect(page).toHaveURL((url) => previewing(url, a!));
  await page.keyboard.press("Escape");
  await page.locator(`[data-card="${b}"]`).click();
  await expect(drawerOf(page, b!)).toBeVisible();
  await expect(page).toHaveURL((url) => onBoard(url) && cardIn(url) === b && !url.searchParams.has("preview"));
});

test("a card reference is written into the address encoded, and a reload reads the same card", async ({ page }) => {
  // A tracker's key can carry a slash; the rig's cannot, so the board is given one.
  const ref = "PROJ/7";
  await editBoard(page, project, (read) => ({ ...read, cards: [...(read.cards ?? []), { ref, column: read.backlog_column ?? "Backlog", title: "A reference with a slash", labels: [] }] }));
  const asked: string[] = [];
  await page.route(cardRead(project), async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("card") !== ref) return route.fallback();
    asked.push(url.search);
    await route.fulfill({ json: cardAnswer(ref, { title: "A reference with a slash" }) });
  });
  await page.goto(board);
  await page.locator(`[data-card="${ref}"]`).click();
  await expect(drawerOf(page, ref)).toBeVisible();
  // Encoded, so the slash is part of the reference and not a step of the path.
  expect(new URL(page.url()).search).toContain("PROJ%2F7");
  await page.reload();
  await expect(drawerOf(page, ref)).toBeVisible();
  expect(asked.length).toBeGreaterThanOrEqual(2);
  for (const search of asked) expect(search).toContain("card=PROJ%2F7");
  await page.unrouteAll({ behavior: "wait" });
});

test("an old pull request address opens that pull request on its board", async ({ page }) => {
  await page.route(prRead(project, "8"), (route) => route.fulfill({ json: { pr: { ref: "#8", state: "open", readable: true, body: "", diff: "", events: [], refused: "", can_merge_here: false } } }));
  await page.goto(`/p/${project}/pr/8`);
  await expect(page).toHaveURL((url) => onBoard(url) && ["8", '"8"'].includes(url.searchParams.get("pr") ?? ""));
  await expect(page.getByRole("dialog", { name: "Pull request #8" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL((url) => onBoard(url) && url.search === "");
  await page.unrouteAll({ behavior: "wait" });
});

test("a card's read that answers after the person moved on opens nothing, paints nothing and changes no address", async ({ page }) => {
  const [a, b] = await cardsIn(page, project, "Backlog", 2);
  const listed = ((await (await page.request.get(`/api/v1/board/${project}`)).json()) as { cards: { ref: string; title: string }[] }).cards;
  const title = (ref: string) => listed.find((c) => c.ref === ref)!.title;
  const [titleA, titleB] = [title(a!), title(b!)];
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  let late = false;
  await page.route(cardRead(project, a), async (route) => {
    await held;
    late = true;
    // The page may have stopped waiting for it; an answer to a request it cancelled goes nowhere.
    await route.fallback().catch(() => undefined);
  });
  // Every title a drawer shows, recorded as it is drawn. A late answer painted into the wrong
  // drawer is put right by the board's next read a few seconds later, so a check made after that
  // sees nothing wrong: measured, with one cache entry for every card the second drawer showed the
  // first card's title until the next poll, and a retrying assertion passed.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { drawerTitles: string[] }).drawerTitles = seen;
    new MutationObserver(() => {
      for (const h of document.querySelectorAll('[role="dialog"] h2')) {
        const said = h.textContent ?? "";
        if (seen.at(-1) !== said) seen.push(said);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.locator(`[data-card="${a}"]`).click();
  await expect(drawerOf(page, a!)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(`[data-card="${b}"]`).click();
  await expect(drawerOf(page, b!)).toBeVisible();
  release();
  await expect.poll(() => late).toBe(true);
  // Long enough for an answer that was coming to be drawn.
  await page.waitForTimeout(1000);
  await expect(drawerOf(page, a!)).toHaveCount(0);
  // The drawer open is the second card's, holding its own card and not the one that answered late,
  // and it never held that one for a moment either.
  await expect(drawerOf(page, b!)).toHaveAccessibleName(`#${b} — ${titleB}`);
  await expect(drawerOf(page, b!)).not.toContainText(titleA);
  const drawn = await page.evaluate(() => (window as unknown as { drawerTitles: string[] }).drawerTitles);
  expect(drawn.filter((said) => said.startsWith(`#${b} `) && said.includes(titleA))).toEqual([]);
  await expect(page).toHaveURL((url) => cardIn(url) === b);
  await page.unrouteAll({ behavior: "wait" });
});

test("a draft is kept when the card is read again, by a read asked before it was typed and answered after", async ({ page }) => {
  const [a] = await cardsIn(page, project, "Backlog", 1);
  // Only the drawer's own reads: an engine frame reads the board's keys again, cancelling a read
  // on its way and asking a new one, so the read held below would not be the one that lands.
  await quietEngine(page);
  // Read every second. The first read asked once the drawer has drawn its card is held until the
  // draft is typed: a read asked before the typing that answers after it, with a comment somebody
  // else posted meanwhile, so that its answer is one the page draws. Counting reads does not find
  // it: the dev server mounts the drawer twice and the first mount's read is cancelled and asked
  // again. (A read held across a closed drawer never lands either: the page cancels it when its
  // last reader goes.)
  await editBoard(page, project, (read) => ({ ...read, poll_seconds: 1 }));
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  let armed = false;
  let asked = false;
  await page.route(cardRead(project, a), async (route) => {
    const holding = armed && !asked;
    if (holding) {
      asked = true;
      await held;
    }
    const response = await route.fetch();
    const read = (await response.json()) as { card: { comments?: unknown[] } };
    const comments = [...(read.card.comments ?? []), { author: "somebody else", body: "Posted while the draft was being typed", created_at: new Date().toISOString() }];
    await route.fulfill({ response, json: asked ? { ...read, card: { ...read.card, comments } } : read });
  });
  await page.reload();
  await page.locator(`[data-card="${a}"]`).click();
  const drawer = drawerOf(page, a!);
  const box = drawer.getByLabel(`Comment on #${a}`);
  await expect(box).toBeVisible();
  armed = true;
  await expect.poll(() => asked).toBe(true);
  await box.fill("A draft typed while a read of the card was on its way");
  release();
  await expect(drawer.getByText("Posted while the draft was being typed")).toBeVisible();
  await expect(box).toHaveValue("A draft typed while a read of the card was on its way");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("another line's board opens with no card, though one was open on this board", async ({ page }) => {
  const [a] = await cardsIn(page, project, "Backlog", 1);
  await page.locator(`[data-card="${a}"]`).click();
  await expect(drawerOf(page, a!)).toBeVisible();
  // The find box is reachable over an open card, and it is how a person goes elsewhere from there.
  await page.keyboard.press("Control+K");
  await page.getByPlaceholder(/Find a card/).fill("atlas board");
  await page.getByRole("option", { name: "atlas-docs · Board" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/p/atlas-docs/board" && url.search === "");
  await expect(page.getByRole("region", { name: /^Backlog\b/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
