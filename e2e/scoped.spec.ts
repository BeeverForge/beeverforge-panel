import { expect, test, type Page } from "@playwright/test";
import { isFloorRoute, isProductRoute } from "../src/testing/floorRoute";

// BeeverForge/beeverforge-panel#247. A credential for the product area alone is asked nothing the
// core keeps for the floor, in a real browser: every request and socket the page opens is
// recorded and read against the core's gate. The rig's own credential is unscoped, so `whoami` is
// answered as a product credential's, and late: a page that asked before knowing would be caught.
const as = (page: Page, scopes: string[]) =>
  page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, 500));
    await route.fulfill({ response, json: { ...((await response.json()) as object), id: "ana", display: "Ana", scopes, logout: null } });
  });
const asProduct = (page: Page) => as(page, ["product"]);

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

  // The room's Cards tab, which could ask the engine which card a job holds.
  await page.goto("/p/harbour-ledger/product");
  await page.getByRole("tab", { name: "Cards" }).click();
  await expect(page.getByRole("button", { name: CARD })).toBeVisible();
  await expect(page.getByText(/could not be read/)).toHaveCount(0);

  // The board, read only, and a card's drawer.
  await page.goto("/p/harbour-ledger/board");
  await page.getByRole("button", { name: CARD }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // The find box.
  await page.keyboard.press("Control+K");
  await expect(page.getByRole("option", { name: "harbour-ledger · Product" })).toBeVisible();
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
  await expect(page.getByText("This credential is for the board, and the product owner's page is refused to it: it needs a product credential, or the administrator's.", { exact: false })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Pages of harbour-ledger" }).getByRole("link")).toHaveText(["Line", "Board", "Logs", "Costs"]);
  await page.getByRole("link", { name: "Open the board of harbour-ledger" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/p/harbour-ledger/board");
  await expect(page.getByRole("button", { name: CARD })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(asked.filter(isProductRoute)).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});
