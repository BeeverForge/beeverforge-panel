// BeeverForge/beeverforge-panel#96 (E87, E88; part of #16), carrying the core's
// tests/test_the_panel_is_a_chat.py "chat on every page": the product role can be reached from a
// project's other pages, in a drawer that holds the room's own conversation, and a message sent there
// carries the page it was written on. Not offered on the floor, in the product room's own pages, or
// for a project with no product role. Against the simulator, which plays the role.
import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { cardAnswer, cardRead, cardsIn, literally, prRead } from "./board-routes";
import { productStream } from "./conversation";

const PRODUCT = "harbour-ledger";
const NO_PRODUCT = "atlas-docs";

const dock = (page: Page) => page.getByRole("button", { name: /^Ask the product/ });
const drawer = (page: Page) => page.getByRole("dialog", { name: `${PRODUCT}'s product` });

test("a project's board offers the product, in a drawer, and a message from it names the board", async ({ page }) => {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/board`);
  await dock(page).click();
  await expect(drawer(page)).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("Which of these is blocked?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "board", project: PRODUCT });
});

test("the same conversation is there from the line's own page, and Escape closes it", async ({ page }) => {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}`);
  await dock(page).click();
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page).getByRole("group", { name: "Which conversation" })).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("What is the line doing?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "project", project: PRODUCT });
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  await expect(dock(page)).toBeFocused();
});

// #416: a card's or a pull request's drawer is modal, so the bar's button is out of reach under it.
// The drawer offers the way itself, and the dock opens over it, so the message carries the card (or,
// as the core's page sends it, the pull request's page alone). Escape gives the focus back to the
// drawer's button, with the card still open.
test("a card's drawer asks the product about that card, and a message from it carries the card", async ({ page }) => {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  const [ref] = await cardsIn(page, PRODUCT, "Backlog", 1);
  await page.route(cardRead(PRODUCT, ref), (route) => route.fulfill({ json: cardAnswer(ref!) }));
  await page.locator(`[data-card="${ref}"]`).click();
  const card = page.getByRole("dialog", { name: new RegExp(`^#${literally(ref!)}`) });
  const ask = card.getByRole("button", { name: `Ask the product about #${ref}` });
  await ask.click();
  await expect(drawer(page)).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("Why is this one waiting?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "card", project: PRODUCT, card: ref });
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  await expect(card).toBeVisible();
  await expect(ask).toBeFocused();
});

test("a pull request's drawer asks the product too, and a message from it names the pull request's page", async ({ page }) => {
  await page.route(prRead(PRODUCT, "9"), (route) => route.fulfill({ json: { board: true, pr: { ref: "#9", state: "open", body: "A change.", diff: "", events: [], refused: "" } } }));
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/board?pr=9`);
  await page.getByRole("dialog", { name: /^Pull request #9/ }).getByRole("button", { name: "Ask the product about pull request #9" }).click();
  await expect(drawer(page)).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("Is this ready to merge?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "pr", project: PRODUCT });
});

// The bar's room is the line's name's: below 1280px the way in is an entry of More.
test("where the bar has no room for its button, the same drawer opens from the More menu", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto(`/p/${PRODUCT}/board`);
  await expect(page.getByRole("button", { name: "More" })).toBeVisible();
  await expect(dock(page)).toBeHidden();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "Ask the product" }).click();
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page).getByLabel(/^Message /)).toBeVisible();
});

test("it asks nothing while it is closed", async ({ page }) => {
  const asked: string[] = [];
  // Requests do not include a WebSocket's opening, so sockets are listened for on their own.
  page.on("websocket", (w) => asked.push(new URL(w.url()).pathname));
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`/p/${PRODUCT}/board`);
  await expect(dock(page)).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked.filter((p) => p === "/api/product/stream" || p === "/api/act/product_agenda")).toEqual([]);
});

test("it is not offered on the floor, in the product room, or for a project with no product role", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Find/ })).toBeVisible();
  await expect(dock(page)).toHaveCount(0);

  await page.goto(`/p/${PRODUCT}/product`);
  await expect(page.getByRole("navigation", { name: "The product" })).toBeVisible();
  await expect(dock(page)).toHaveCount(0);

  // The rig gives every line a product role: say, as the nav spec does, that only one has it.
  await page.route("**/api/v1/product/projects", (route) => route.fulfill({ json: [{ name: PRODUCT }] }));
  await page.goto(`/p/${NO_PRODUCT}`);
  await expect(page.getByRole("navigation", { name: `Pages of ${NO_PRODUCT}` }).first()).toBeAttached();
  await expect(dock(page)).toHaveCount(0);
});
