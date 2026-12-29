import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { isFloorRoute, isProductRoute } from "../../src/testing/floorRoute";
import { productView } from "../conversation";
import { asRequester } from "../viewer";

// BeeverForge/beeverforge-panel#247. A credential for the product area alone is asked nothing the
// core keeps for the floor, in a real browser: every request and socket the page opens is
// recorded and read against the core's gate. It is `rita`'s (e2e/viewer.ts), and `whoami` is answered late:
// a page that asked before knowing would be caught.
const LATE = 500;
async function asProduct(page: Page) {
  await asRequester(page);
  await page.route("**/api/v1/whoami", async (route) => {
    await new Promise((r) => setTimeout(r, LATE));
    await route.fallback();
  });
}
/** Nobody on the stage holds these, so `whoami` says so over the first core's answer. */
const as = (page: Page, scopes: string[]) =>
  page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, LATE));
    await route.fulfill({ response, json: { ...((await response.json()) as object), id: "ana", display: "Ana", scopes, logout: null } });
  });

function record(page: Page) {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  page.on("websocket", (ws) => asked.push(ws.url()));
  return asked;
}

const CARD = /Flag duplicate supplier invoices/;

test("a product credential asks the floor for nothing, and is shown no floor connection", async ({ page }) => {
  await asProduct(page);
  const asked = record(page);

  // The floor's address sends it to its product room.
  await page.goto("/");
  await expect(page).toHaveURL(/\/p\/[^/]+\/product$/);
  await expect(page.getByRole("banner").getByRole("status")).toHaveCount(0);

  // The room's Cards view, which could ask the engine which card a job holds.
  await page.goto("/p/harbour-ledger/product");
  await productView(page, "Cards");
  await expect(page.getByRole("button", { name: CARD })).toBeVisible();
  await expect(page.getByText(/could not be read/)).toHaveCount(0);

  // The board, read only, and a card's drawer.
  await page.goto("/p/harbour-ledger/board");
  await page.getByRole("button", { name: CARD }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // The find box.
  await page.keyboard.press("Control+K");
  await expect(page.getByRole("option", { name: "harbour-ledger · Room" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Anything a timer would ask next has had its moment.
  await page.waitForTimeout(1500);
  await expect(page.getByRole("banner").getByRole("status")).toHaveCount(0);
  expect(asked.filter(isFloorRoute)).toEqual([]);
  // The record is the page's: the product's own reads are in it.
  expect(asked.some((u) => new URL(u).pathname === "/api/act/product_board")).toBe(true);
  await page.unrouteAll({ behavior: "wait" });
});

// BeeverForge/beeverforge-panel#249. A board credential at a product address is refused by name,
// with its board, and asks nothing of the product owner's area; the room is offered it nowhere.
test("a board credential is refused the product room by name, with a link to its board", async ({ page }) => {
  await as(page, ["floor"]);
  const asked = record(page);
  await page.goto("/p/harbour-ledger/product");
  await expect(page.getByText("This credential is for the board, and the product owner's room is refused to it: it needs a product credential, or the administrator's.", { exact: false })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages of harbour-ledger" }).getByRole("link")).toHaveText(["Line", "Board", "Logs", "Costs"]);
  await page.getByRole("link", { name: "Open the board of harbour-ledger" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/p/harbour-ledger/board");
  await expect(page.getByRole("button", { name: CARD })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(asked.filter(isProductRoute)).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});

// BeeverForge/beeverforge-panel#248. The card and preview links the product role sends open, for the
// product credential they are sent to, the room of the product they name with the card open; a
// preview that runs is walked into in this tab, and Back lands on the card without walking again.
test("a product credential follows the card and preview links the role sends", async ({ page }) => {
  const board = (await (await page.request.get("/api/v1/board/harbour-ledger")).json()) as { cards: { ref: string; title: string }[] };
  const ref = board.cards.find((c) => CARD.test(c.title))!.ref;
  await asProduct(page);
  // Another product was visited last: the link decides which room opens.
  await page.addInitScript(() => localStorage.setItem("bf.line", "tidepool-mobile"));
  const asked = record(page);
  // The router writes a search value as JSON: the card `2` is `card=%222%22` in the address.
  const cardOf = (url: URL) => {
    const sent = url.searchParams.get("card");
    try {
      return String(JSON.parse(sent ?? ""));
    } catch {
      return sent;
    }
  };
  const onTheCard = (url: URL) => url.pathname === "/p/harbour-ledger/product" && cardOf(url) === String(ref) && !url.searchParams.has("preview");

  await page.goto(`/p/harbour-ledger/card/${encodeURIComponent(ref)}`);
  await expect(page).toHaveURL(onTheCard);
  await expect(page.getByRole("article").getByRole("heading", { name: CARD })).toBeVisible();

  await page.route("**/api/v1/preview/harbour-ledger/*", (route) =>
    route.fulfill({ json: { live: true, state: "live", headline: "Running", services: [{ name: "web", url: "https://preview.invalid/try", from_change: true, health: "healthy" }] } }),
  );
  await page.route("https://preview.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>The change</title><h1>The change, running</h1>" }));
  await page.goto(`/p/harbour-ledger/preview/${encodeURIComponent(ref)}`);
  await expect(page).toHaveURL("https://preview.invalid/try");
  await expect(page.getByRole("heading", { name: "The change, running" })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(onTheCard);
  await expect(page.getByRole("article").getByRole("heading", { name: CARD })).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(onTheCard);
  expect(asked.filter(isFloorRoute)).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});
