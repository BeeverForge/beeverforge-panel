import { type Page } from "@playwright/test";
import { expect, test } from "../test";

// BeeverForge/beeverforge-panel#49. The production server answers every address of a line, and an
// address the panel had before lands on it.

const shown = {
  logs: (page: Page) => page.getByRole("heading", { level: 1, name: "Logs — harbour-ledger" }),
  costs: (page: Page) => page.getByRole("group", { name: "Filters" }),
  // The room opens on its conversation, its views closed (#225): what waits for the person, read
  // from the server and counted in its head, says the product's reads reach it.
  product: (page: Page) => page.getByRole("navigation", { name: "The product" }).getByRole("button", { name: /^For you \d+ waiting$/ }),
};

for (const [from, to, ready] of [
  ["/logs/harbour-ledger", "/p/harbour-ledger/logs", shown.logs],
  ["/costs?project=quarry-api", "/p/quarry-api/costs", shown.costs],
  ["/product/harbour-ledger", "/p/harbour-ledger/product", shown.product],
] as const) {
  test(`${from} lands on ${to}`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL((url) => url.pathname + url.search === to);
    await expect(ready(page)).toBeVisible();
    // The address it lands on is one the server answers by itself, as a reload asks for it.
    await page.reload();
    await expect(ready(page)).toBeVisible();
  });
}

test("an address that names no line opens the line visited last", async ({ page }) => {
  await page.goto("/p/tidepool-mobile/board");
  await expect(page.getByRole("region", { name: /^Backlog/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("bf.line"))).toBe("tidepool-mobile");
  for (const [from, to] of [
    ["/board", "/p/tidepool-mobile/board"],
    ["/costs", "/p/tidepool-mobile/costs"],
    ["/product", "/p/tidepool-mobile/product"],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL((url) => url.pathname === to);
  }
});
