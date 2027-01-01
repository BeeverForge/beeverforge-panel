import { type APIRequestContext, type Page } from "@playwright/test";
import { productView } from "../conversation";
import { expect } from "../test";
import { act, type Stage, type StagedCard, test } from "./stage";

// BeeverForge/beeverforge-panel#419 (#369, core #482). A card whose work stopped and waits on a
// person, in a real browser: the card asks for the outcome `holds`, so its first run stops and the
// core parks it, and the run a person's answer starts delivers. Each sentence below is the
// server's, read from what it sent, not typed here.
//
// TWO THINGS ARE THE TEST'S, because the stage cannot reach them (stage/README.md): a comment by a
// person, whom an open panel cannot name, and an engine that does not answer.
const PROJECT = "harbour-ledger";

interface Park {
  line: string;
  may: string;
  open: string;
  offered: boolean;
  corrects: boolean;
  criteria: string[];
  /** The most characters the server takes for what the next attempt should do. */
  limit: number;
  words: Record<"send_back" | "narrow" | "instruction" | "criteria" | "send", string>;
}
interface RoomCard {
  body: string;
  parked?: Park;
  comments: { author: string; body: string; created_at: string }[];
}

/** The card as the product side reads it. */
async function cardOf(request: APIRequestContext, ref: string) {
  return (await act(request, "product_board", { project: PROJECT, card: ref })).data.card as RoomCard;
}

/** A card of its own, parked by the core, and the park as the core sends it. Filed by the product role:
 *  what a card must meet is narrowed from the room only on one it opened. */
async function parkedCard(request: APIRequestContext, stage: Stage, title: string): Promise<{ card: StagedCard; park: Park }> {
  const card = await stage({ project: PROJECT, title, outcome: "holds", filedBy: "product role" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
  const { parked } = await cardOf(request, card.issue);
  expect(parked, "the core says the card is parked, and that this viewer may answer it").toMatchObject({ offered: true, corrects: true });
  return { card, park: parked! };
}

const isResume = (address: string) => new URL(address).pathname === "/api/act/product_resume_parked";
const resumed = (page: Page) => page.waitForRequest((r) => r.method() === "POST" && isResume(r.url()));
const answered = async (page: Page) => (await (await page.waitForResponse((r) => isResume(r.url()))).json()) as { ok: boolean; message: string; data: { refusal?: string } };

/** What the page reads while the engine does not answer the core, and a person's comment on the card.
 *  The rest of each answer is the core's: it leaves the park out of a card whose park it could not
 *  read, says in `unread` that it could not, and refuses a send (`product/parked.py`,
 *  `product/voice.py`). */
async function withACommentAndAnEngineThatStops(page: Page, ref: string) {
  const engine = { silent: false };
  await page.route("**/api/act/product_board", async (route) => {
    const response = await route.fetch();
    const said = (await response.json()) as { data?: { card?: RoomCard & { ref?: string } } };
    const card = said.data?.card;
    if (card?.ref === ref) {
      card.comments = [{ author: "Ana", body: "The same check failed on both attempts.", created_at: new Date().toISOString() }, ...card.comments];
      if (engine.silent) delete card.parked;
    }
    await route.fulfill({ response, json: said });
  });
  await page.route("**/api/act/product_agenda", async (route) => {
    const response = await route.fetch();
    const said = (await response.json()) as { data: { items: { kind: string }[]; unread: string } };
    if (engine.silent) {
      said.data.items = said.data.items.filter((item) => item.kind !== "parked");
      said.data.unread = "Whether any card stopped and waits on you could not be read just now — that does not mean none did; try again in a moment.";
    }
    await route.fulfill({ response, json: said });
  });
  return engine;
}

test("a parked card is sent back from the room, refused in the server's words with what was written kept, and the board's drawer and For you say the stop", async ({ page, context, request, stage }) => {
  const title = `Suppliers shown twice ${Date.now()}`;
  const { card: staged, park } = await parkedCard(request, stage, title);
  const ref = staged.issue;
  const engine = await withACommentAndAnEngineThatStops(page, ref);

  // THE ROOM: the stop, what it means, the comment a person left, and the two ways out.
  await page.goto(`/p/${PROJECT}/product?card=${ref}`);
  const card = page.getByRole("article");
  const stop = card.locator("[data-parked]");
  expect(park.line).toMatch(/^The work on #\d+ stopped and waits on a person's decision.* or narrow what it must meet\.$/);
  await expect(stop.getByText(park.line)).toBeVisible();
  await expect(card.locator("[data-comments]").getByText("The same check failed on both attempts.")).toBeVisible();
  await expect(stop.getByRole("button", { name: park.words.narrow })).toBeVisible();

  // A REFUSAL (`not_valid`, before anything about the park is touched): an instruction over the
  // limit is refused in the server's own sentence, the card is still parked, and what was written
  // is still in the box.
  await stop.getByRole("button", { name: park.words.send_back }).click();
  const box = stop.getByLabel(park.words.instruction);
  const send = stop.getByRole("button", { name: park.words.send, exact: true });
  await expect(box).toHaveAttribute("maxlength", String(park.limit));
  const long = "a".repeat(park.limit + 1);
  // THE BOX'S OWN CAP IS BYPASSED ON PURPOSE: it holds what the server takes (`maxLength`), and `fill` would
  // stop there, so the core's limit and its refusal would never be reached. The value is set past the
  // cap through the native setter, and an `input` event lets React's `onChange` see all of it.
  await box.evaluate((el, value) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, long);
  await expect(box).toHaveValue(long);
  const refusal = answered(page);
  await send.click();
  const refused = await refusal;
  expect(refused).toMatchObject({ ok: false, data: { refusal: "not_valid" } });
  expect(refused.message).toMatch(new RegExp(`\\b${park.limit + 1} characters.* ${park.limit}\\. Nothing changed\\.$`));
  await expect(card.getByRole("status")).toHaveText(refused.message);
  await expect(box).toHaveValue(long);
  await expect(stop.getByText(park.line)).toBeVisible();

  // A FAILURE: the engine cannot read the parks as the send is made. The server's sentence is
  // said, and the card is read again without its park, as the core serves a park it cannot read
  // (`parked.of_card` answers `None`, so `_parked_on_the_card` adds no `parked`).
  await box.fill("Show each supplier once, whatever the invoice number.");
  // The engine fails exactly as the send is made: the state changes when the request leaves the page, so
  // a read of the card between this line and the press cannot take the form away first.
  const unreadable = `whether the work on #${ref} is stopped could not be read just now. Nothing changed — try again in a moment.`;
  await page.route("**/api/act/product_resume_parked", async (route) => {
    engine.silent = true;
    await route.fulfill({ status: 500, json: { ok: false, message: unreadable, code: "failed", data: { project: PROJECT, issue: ref }, detail: unreadable } });
  }, { times: 1 });
  const first = resumed(page);
  await send.click();
  const sent = (await first).postDataJSON() as { params: Record<string, unknown> };
  expect(sent.params).toMatchObject({ project: PROJECT, number: ref, instruction: "Show each supplier once, whatever the invoice number." });
  expect(sent.params).not.toHaveProperty("criteria");
  await expect(card.getByRole("status")).toHaveText(unreadable);
  await expect(card.locator("[data-parked]")).toHaveCount(0);

  // FOR YOU SAYS THE PARKS COULD NOT BE READ, and not that nothing is waiting.
  // The page is read again first, so the agenda is not one read before the park became unreadable.
  await page.reload();
  const you = await productView(page, "For you");
  await expect(you.locator("[data-unread]").getByText(/Whether any card stopped and waits on you could not be read just now/)).toBeVisible();
  await expect(you.getByText("Nothing is waiting on you here.")).toHaveCount(0);

  // THE READ-ONLY BOARD'S DRAWER draws the stop, the server's sentence of what they may do and a
  // link to the room, and no control: a product credential answers it in the room, not here. This
  // page reads the core as it is: its engine answers, and the card is parked.
  const product = await context.newPage();
  await product.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), id: "ana", display: "Ana", scopes: ["product"], logout: null } });
  });
  await product.goto(`/p/${PROJECT}/board`);
  await product.getByRole("button", { name: title }).click();
  const drawer = product.getByRole("dialog");
  const stopped = drawer.locator("[data-parked]");
  await expect(stopped.getByText(park.line)).toBeVisible();
  await expect(stopped.locator("[data-parked-may]")).toHaveText(park.may);
  await expect(stopped.getByRole("button")).toHaveCount(0);
  await expect(stopped.getByRole("textbox")).toHaveCount(0);
  // …and the link is the way to where it is answered: the card, in the room.
  await stopped.getByRole("link", { name: park.open }).click();
  await expect(product.getByRole("article").getByRole("heading", { name: new RegExp(`^#${ref} `) })).toBeVisible();
  await expect(product.getByRole("article").locator("[data-parked]")).toBeVisible();
  await product.close();

  // THE ENGINE READS AGAIN: the words, sent again, put the card back in play, and are on the card.
  engine.silent = false;
  await page.goto(`/p/${PROJECT}/product?card=${ref}`);
  await stop.getByRole("button", { name: park.words.send_back }).click();
  await box.fill("Show each supplier once.");
  const again = resumed(page);
  const taken = answered(page);
  await send.click();
  expect((await again).postDataJSON()).toMatchObject({ params: { number: ref, instruction: "Show each supplier once." } });
  const back = await taken;
  expect(back.message).toMatch(/^#\d+ is back at work/);
  await expect(card.getByRole("status")).toHaveText(back.message);
  await expect(card.locator("[data-parked]")).toHaveCount(0);
  await expect.poll(async () => staged.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  expect((await cardOf(request, ref)).body).toContain("Show each supplier once.");
});

test("a parked card carries what it must meet to edit, and what is narrowed travels with the words", async ({ page, request, stage }) => {
  const { card: staged, park } = await parkedCard(request, stage, `Suppliers narrowed ${Date.now()}`);
  await page.goto(`/p/${PROJECT}/product?card=${staged.issue}`);
  const card = page.getByRole("article");
  const stop = card.locator("[data-parked]");
  await stop.getByRole("button", { name: park.words.narrow }).click();
  const bar = stop.getByLabel(park.words.criteria);
  expect(park.criteria.length).toBeGreaterThan(0);
  await expect(bar).toHaveValue(park.criteria.join("\n"));
  await bar.fill("Each supplier is shown once.\nThe duplicate is flagged.");
  await stop.getByLabel(park.words.instruction).fill("Only these two.");
  const narrowed = resumed(page);
  const taken = answered(page);
  await stop.getByRole("button", { name: park.words.send, exact: true }).click();
  expect((await narrowed).postDataJSON()).toMatchObject({ params: { number: staged.issue, instruction: "Only these two.", criteria: "Each supplier is shown once.\nThe duplicate is flagged." } });
  const back = await taken;
  expect(back.message).toMatch(/is back at work/);
  await expect(card.getByRole("status")).toHaveText(back.message);
  await expect(card.locator("[data-parked]")).toHaveCount(0);
  // What the core wrote on the card is the bar the run it started is judged by.
  await expect.poll(async () => staged.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  const { body } = await cardOf(request, staged.issue);
  for (const written of ["Each supplier is shown once.", "The duplicate is flagged.", "Only these two."]) expect(body).toContain(written);
  for (const dropped of park.criteria) expect(body).not.toContain(dropped);
});
