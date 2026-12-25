import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { boardRead, literally, type BoardRead } from "../board-routes";

// BeeverForge/beeverforge-panel#285, carrying the core's guard
// tests/test_an_unconfirmed_create_offers_new_matching_cards.py. A create whose answer is lost may
// have landed: the draft stays, the board is read again, and only the cards that were not on it when
// the draft was opened are offered, as possibly not the person's. A board that cannot be read again
// says nothing about matches. The write is lost by aborting it on the wire; the core never made it.
const PROJECT = "atlas-docs";

/** The board as the core reads it, with a card of `title` that appears once the create was sent, and
 *  a read that fails instead when `unreadable` says so. */
async function lostCreate(page: Page, { unreadable, holdRetry = false }: { unreadable: boolean; holdRetry?: boolean }) {
  const first = ((await (await page.request.get(`/api/v1/board/${PROJECT}`)).json()) as BoardRead).cards![0]!;
  let sent = false;
  // The first send is lost at once; a retry can be held on the wire until the test lets it go.
  let sends = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/act/card_create", async (route) => {
    sent = true;
    sends++;
    if (sends > 1 && holdRetry) await held;
    await route.abort("failed");
  });
  await page.route(boardRead(PROJECT), async (route) => {
    if (sent && unreadable) return route.fulfill({ status: 500, json: { detail: "the board could not be reached" } });
    const response = await route.fetch();
    const read = (await response.json()) as BoardRead;
    await route.fulfill({
      response,
      json: { ...read, poll_seconds: 0, cards: sent ? [...(read.cards ?? []), { ref: "9001", title: first.title, column: first.column }] : read.cards },
    });
  });
  await page.goto(`/p/${PROJECT}/board`);
  // The form is opened as a person opens it, once the board has been read: its cards are what was
  // there before the draft. Opened sooner, it says it cannot tell new cards from old ones.
  await expect(page.locator(`[data-card="${first.ref}"]`)).toBeVisible();
  await page.getByRole("button", { name: "New card" }).click();
  const form = page.getByRole("dialog", { name: "New card" });
  await form.getByLabel("Title").fill(first.title ?? "");
  await form.getByRole("button", { name: "Create card" }).click();
  return { first, form, notice: form.getByRole("alert"), sends: () => sends, release };
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("after a lost save only the card that is new is offered, and it opens from the form", async ({ page }) => {
  const { first, form, notice } = await lostCreate(page, { unreadable: false });
  await expect(notice).toContainText("Save unconfirmed");
  await expect(notice).toContainText("may not be yours");
  const open = notice.getByRole("button", { name: "Open #9001" });
  await expect(open).toBeVisible();
  // The card that was on the board before the draft carries the same title and is not offered.
  await expect(notice).not.toContainText(new RegExp(`#${literally(first.ref ?? "")}\\b`));
  // The draft is kept until a card is opened.
  await expect(form.getByLabel("Title")).toHaveValue(first.title ?? "");
  await open.click();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL((url) => url.searchParams.get("card") === "9001" || url.searchParams.get("card") === '"9001"');
});

test("after a lost save, a board that cannot be read again says nothing about matches", async ({ page }) => {
  const { first, form, notice } = await lostCreate(page, { unreadable: true });
  await expect(notice).toContainText("Save unconfirmed");
  await expect(notice).toContainText("could not be read again");
  await expect(notice.getByRole("button", { name: /^Open #/ })).toHaveCount(0);
  await expect(notice).not.toContainText(new RegExp(`#${literally(first.ref ?? "")}\\b|No new card`));
  await expect(form.getByLabel("Title")).toHaveValue(first.title ?? "");
});

test("after a lost save, none of the offered cards can be opened while a retry is on its way", async ({ page }) => {
  const { form, notice, sends, release } = await lostCreate(page, { unreadable: false, holdRetry: true });
  const open = notice.getByRole("button", { name: "Open #9001" });
  await expect(open).toBeEnabled();
  // Saved again: the send is held on the wire, so the retry is on its way.
  await form.getByRole("button", { name: "Create card" }).click();
  await expect.poll(sends).toBe(2);
  await expect(open).toBeDisabled();
  // Let go: its answer is lost too, and the card can be opened again.
  release();
  await expect(open).toBeEnabled();
});