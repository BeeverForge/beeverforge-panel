import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

// BeeverForge/beeverforge-panel#330. What a person may do is the server's to say (`/api/v1/may`), asked
// once for a project; once it could not be read, the page says so, offers nothing on a guess, and asks
// again when the person says so. The stage's core is open, so whoever asks is an administrator, but for
// the tests of a person who may only read: a second core answers those (e2e/viewer.ts).
const BOARD = "/p/harbour-ledger/board";
const ASKS = "**/api/v1/may?*";
const CARD = /Flag duplicate supplier invoices/;

const said = (page: Page) => page.getByText(/^What you may do could not be read/);
const again = (page: Page) => page.getByRole("button", { name: "Read what you may do again" });
const newCard = (page: Page) => page.getByRole("button", { name: "New card" });
const draggable = (page: Page) => page.locator('[aria-roledescription="draggable"]');

async function offersNothing(page: Page) {
  const card = page.getByRole("button", { name: CARD });
  await expect(card).toBeVisible();
  await expect(newCard(page)).toHaveCount(0);
  await expect(draggable(page)).toHaveCount(0);
  // The arrow keys move nothing either: a move would be sent as the key is handled.
  const moves: string[] = [];
  page.on("request", (r) => void (/\/api\/act\/card_/.test(r.url()) && moves.push(r.url())));
  await card.focus();
  await page.keyboard.press("ArrowRight");
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/board/harbour-ledger");
  await page.getByRole("button", { name: "Read again" }).click();
  await reread;
  expect(moves).toEqual([]);
}

test("the core says it serves the answer, and the board offers what the answer allows from one read of it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    const { pathname, search } = new URL(r.url());
    if (pathname === "/api/v1/version" || pathname === "/api/v1/may") asked.push(pathname + search);
  });
  const answer = page.waitForResponse(ASKS);
  await page.goto(BOARD);
  const { actions } = (await (await answer).json()) as { actions: Record<string, { allowed: boolean }> };
  expect([actions.card_move?.allowed, actions.card_create?.allowed]).toEqual([true, true]);
  await expect(newCard(page)).toBeVisible();
  await expect(draggable(page).first()).toBeAttached();
  await page.getByRole("button", { name: CARD }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Close card" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(said(page)).toHaveCount(0);
  expect(asked).toEqual(["/api/v1/version", "/api/v1/may?project=harbour-ledger"]);
});

for (const width of [360, 768, 1440]) {
  test(`an answer that could not be read is said, offers nothing, and comes back when asked at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let failing = true;
    await page.route(ASKS, (route) => (failing ? route.fulfill({ status: 500, json: { detail: "the grants could not be read" } }) : route.continue()));
    await page.goto(BOARD);
    await expect(said(page)).toHaveText("What you may do could not be read (the grants could not be read), so what depends on it is not offered until it is read again.");
    await offersNothing(page);
    expect(await seriousViolations(page)).toEqual([]);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, "the page scrolls sideways").toBeLessThanOrEqual(0);
    // The sentence has the row, and its button goes under it where both do not fit.
    const [sentence, notice] = [await said(page).boundingBox(), await said(page).locator("xpath=../..").boundingBox()];
    expect(sentence!.width, "the sentence is squeezed beside its button").toBeGreaterThan(Math.min(notice!.width / 2, 400));

    failing = false;
    await again(page).click();
    await expect(newCard(page)).toBeVisible();
    await expect(said(page)).toHaveCount(0);
  });
}

// The core's own refusal of the read, and no status that means "an older core". A project nobody
// registered never reaches a board here (its address says so instead), so the board's question is sent
// for one: the answer on the page is the core's, as it gave it.
test("the core's own 404 is a read that failed, and never permission, for a person who may only read", async ({ page }) => {
  await asViewer(page);
  await page.route(ASKS, (route) => route.fallback({ url: new URL("/api/v1/may?project=never-registered", route.request().url()).href }));
  const answer = page.waitForResponse(ASKS);
  await page.goto(BOARD);
  const refused = await answer;
  const { code, detail } = (await refused.json()) as { code: string; detail: string };
  expect([refused.status(), code]).toEqual([404, "no_such_project"]);
  await expect(said(page)).toContainText(detail);
  await offersNothing(page);
});

// Whoever is signed in here is known to the core, holds the one role `viewer` and is refused every change
// by it. Nothing of what they may do is this test's to say, but for the one read that is made to fail.
for (const width of [360, 768, 1440]) {
  test(`a person who may only read is offered no change of the board, also after a read that failed, at ${width}px`, async ({ page }) => {
    await asViewer(page);
    await page.setViewportSize({ width, height: 900 });
    const answer = page.waitForResponse(ASKS);
    await page.goto(BOARD);
    const { roles, actions } = (await (await answer).json()) as { roles: string[]; actions: Record<string, { allowed: boolean }> };
    expect([roles, actions.card_move?.allowed, actions.card_create?.allowed]).toEqual([["viewer"], false, false]);
    await offersNothing(page);
    // They were answered, so nothing is said to have failed.
    await expect(said(page)).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);

    let failing = true;
    await page.route(ASKS, (route) => (failing ? route.fulfill({ status: 500, json: { detail: "the grants could not be read" } }) : route.fallback()));
    await page.reload();
    await expect(said(page)).toContainText("the grants could not be read");
    await offersNothing(page);
    failing = false;
    const read = page.waitForResponse(ASKS);
    await again(page).click();
    expect((await read).status()).toBe(200);
    await expect(said(page)).toHaveCount(0);
    await offersNothing(page);
  });
}

test("a person who may only read opens a card to read it, with nothing on it to change", async ({ page }) => {
  await asViewer(page);
  await page.goto(BOARD);
  await page.getByRole("button", { name: CARD }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "Thread" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: /^(Close card|Remove from the board|Edit|Add to )/ })).toHaveCount(0);
  await expect(drawer.getByRole("textbox")).toHaveCount(0);
  await expect(said(page)).toHaveCount(0);
});
