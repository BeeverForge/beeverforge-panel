import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { productView } from "./conversation";
import { simPark, simUnpark } from "./sim";

// BeeverForge/beeverforge-panel#419 (#369, core #482). A card whose work stopped and waits on a
// person, in a real browser: the simulator parks it and answers `product_resume_parked` as the core
// shapes it, and each sentence below is the server's, read from what it sent, not typed here.
const PROJECT = "harbour-ledger";
const TITLE = /Flag duplicate supplier invoices/;

/** The card's number on the rig's board: the seed's, never one this file chose. */
async function numberOf(page: Page) {
  const board = (await (await page.request.get(`/api/v1/board/${PROJECT}`)).json()) as { cards: { ref: string; title: string }[] };
  const card = board.cards.find((c) => TITLE.test(c.title));
  expect(card, "the seed's card is on the board").toBeTruthy();
  return card!.ref.replace(/^#/, "");
}

const resumed = (page: Page) => page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/act/product_resume_parked");

test("a parked card is sent back or narrowed from the room, refused in the server's words with what was written kept, and the board's drawer and For you say the stop", async ({ page, context }) => {
  const ref = await numberOf(page);
  await simPark(PROJECT, ref, { unreadable: false });
  try {
    // THE ROOM: the stop, what it means, the comment a person left, and the two ways out.
    await page.goto(`/p/${PROJECT}/product?card=${ref}`);
    const card = page.getByRole("article");
    const stop = card.locator("[data-parked]");
    await expect(stop.getByText(/The work on #\d+ stopped and waits on a person's decision/)).toBeVisible();
    await expect(stop.getByText(/What is needed from you: send it back with an instruction for the next attempt, or narrow what it must meet\./)).toBeVisible();
    await expect(card.locator("[data-comments]").getByText("The same check failed on both attempts.")).toBeVisible();
    await expect(stop.getByRole("button", { name: "Narrow it" })).toBeVisible();

    // A REFUSAL (`not_valid`, before anything about the park is touched): an instruction over the
    // limit is refused in the server's own sentence, the card is still parked, and what was written
    // is still in the box.
    await stop.getByRole("button", { name: "Send it back with an instruction" }).click();
    const box = stop.getByLabel("What must the next attempt do differently?");
    const long = "a".repeat(2001);
    // THE BOX'S OWN CAP IS BYPASSED ON PURPOSE: it holds 2000 characters (`maxLength`), and `fill` would
    // stop there, so the core's limit and its refusal would never be reached. The value is set past the
    // cap through the native setter, and an `input` event lets React's `onChange` see all of it.
    await box.evaluate((el, value) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, long);
    await expect(box).toHaveValue(long);
    await stop.getByRole("button", { name: "Send", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("the instruction is 2001 characters; it may be at most 2000. Nothing changed.");
    await expect(box).toHaveValue(long);
    await expect(stop.getByText(/stopped and waits on a person's decision/)).toBeVisible();

    // A FAILURE: the engine cannot read the parks as the send is made. The server's sentence is
    // said, and the card is read again without its park, as the core serves a park it cannot read
    // (`parked.of_card` answers `None`, so `_parked_on_the_card` adds no `parked`).
    await box.fill("Show each supplier once, whatever the invoice number.");
    // The engine fails exactly as the send is made: the state changes when the request leaves the page, so
    // a read of the card between this line and the press cannot take the form away first.
    await page.route("**/api/act/product_resume_parked", async (route) => {
      await simPark(PROJECT, ref, { unreadable: true });
      await route.continue();
    }, { times: 1 });
    const first = resumed(page);
    await stop.getByRole("button", { name: "Send", exact: true }).click();
    const sent = (await first).postDataJSON() as { params: Record<string, unknown> };
    expect(sent.params).toMatchObject({ project: PROJECT, number: ref, instruction: "Show each supplier once, whatever the invoice number." });
    expect(sent.params).not.toHaveProperty("criteria");
    await expect(card.getByRole("status")).toHaveText(/whether the work on #\d+ is stopped could not be read just now\. Nothing changed — try again in a moment\./);
    await expect(card.locator("[data-parked]")).toHaveCount(0);

    // FOR YOU SAYS THE PARKS COULD NOT BE READ, and not that nothing is waiting.
    // The page is read again first, so the agenda is not one read before the park became unreadable.
    await page.reload();
    const you = await productView(page, "For you");
    await expect(you.locator("[data-unread]").getByText(/Whether any card stopped and waits on you could not be read just now/)).toBeVisible();
    await expect(you.getByText("Nothing is waiting on you here.")).toHaveCount(0);

    // THE READ-ONLY BOARD'S DRAWER draws the stop, the server's sentence of what they may do and a
    // link to the room, and no control: a product credential answers it in the room, not here. The
    // engine reads the parks again first: a park it cannot read is not drawn on the card (and so
    // not in the drawer), which For you has just said.
    await simPark(PROJECT, ref, { unreadable: false });
    const product = await context.newPage();
    await product.route("**/api/v1/whoami", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), id: "ana", display: "Ana", scopes: ["product"], logout: null } });
    });
    await product.goto(`/p/${PROJECT}/board`);
    await product.getByRole("button", { name: TITLE }).click();
    const drawer = product.getByRole("dialog");
    const stopped = drawer.locator("[data-parked]");
    await expect(stopped.getByText(/The work on #\d+ stopped and waits on a person's decision/)).toBeVisible();
    await expect(stopped.locator("[data-parked-may]")).toHaveText(/You can do that from #\d+ on the product page\./);
    await expect(stopped.getByRole("button")).toHaveCount(0);
    await expect(stopped.getByRole("textbox")).toHaveCount(0);
    // …and the link is the way to where it is answered: the card, in the room.
    await stopped.getByRole("link", { name: /Open #\d+ on the product page/ }).click();
    await expect(product.getByRole("article").getByRole("heading", { name: new RegExp(`^#${ref} `) })).toBeVisible();
    await expect(product.getByRole("article").locator("[data-parked]")).toBeVisible();
    await product.close();

    // THE ENGINE READS AGAIN: the same words, sent again, put the card back in play.
    await simPark(PROJECT, ref, { unreadable: false });
    await page.goto(`/p/${PROJECT}/product?card=${ref}`);
    await stop.getByRole("button", { name: "Send it back with an instruction" }).click();
    await stop.getByLabel("What must the next attempt do differently?").fill("Show each supplier once.");
    const again = resumed(page);
    await stop.getByRole("button", { name: "Send", exact: true }).click();
    expect((await again).postDataJSON()).toMatchObject({ params: { number: ref, instruction: "Show each supplier once." } });
    await expect(card.getByRole("status")).toHaveText(/^#\d+ is back at work: the next attempt reads what you wrote on the card\.$/);
    await expect(card.locator("[data-parked]")).toHaveCount(0);

    // NARROWED: a card parked again carries its bar to edit, and what is narrowed travels with the words.
    await simPark(PROJECT, ref);
    await page.goto(`/p/${PROJECT}/product?card=${ref}`);
    await stop.getByRole("button", { name: "Narrow it" }).click();
    const bar = stop.getByLabel("What must be true for it to be done — one per line");
    await expect(bar).toHaveValue("The invoice list shows each supplier once.");
    await bar.fill("Each supplier is shown once.\nThe duplicate is flagged.");
    await stop.getByLabel("What must the next attempt do differently?").fill("Only these two.");
    const narrowed = resumed(page);
    await stop.getByRole("button", { name: "Send", exact: true }).click();
    expect((await narrowed).postDataJSON()).toMatchObject({ params: { number: ref, instruction: "Only these two.", criteria: "Each supplier is shown once.\nThe duplicate is flagged." } });
    await expect(card.getByRole("status")).toHaveText(/is back at work/);
    await expect(card.locator("[data-parked]")).toHaveCount(0);
  } finally {
    await simUnpark(PROJECT, ref);
  }
});
