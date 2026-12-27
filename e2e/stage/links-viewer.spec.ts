import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

// BeeverForge/beeverforge-panel#337. The ways to a write that are no button of a page, the find box and an
// address, offer a person who may only read (`vera`, e2e/viewer.ts) nothing the core would refuse them.
const BOARD = "/p/harbour-ledger/board";
const find = (page: Page) => page.getByRole("dialog", { name: "Find" });
const scans = (page: Page) => find(page).getByRole("option", { name: /^Pick up the next card on / });
const form = (page: Page) => page.getByRole("dialog", { name: "New card" });

for (const width of [360, 768, 1440]) {
  test(`the find box offers a person who may only read nothing to do, and still finds every line, at ${width}px`, async ({ page }) => {
    await asViewer(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: "harbour-ledger", exact: true })).toBeVisible();
    // The core's answer of every line, so that what is not offered below is not what is still being read.
    await expect.poll(() => page.getByRole("switch").evaluateAll((all) => all.length > 0 && all.every((el) => !el.hasAttribute("aria-busy")))).toBe(true);
    await page.keyboard.press("Control+k");
    await expect(find(page).getByRole("option", { name: "harbour-ledger", exact: true })).toBeVisible();
    await expect(find(page).getByText("Do", { exact: true })).toHaveCount(0);
    await expect(scans(page)).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);
    await page.keyboard.type("scan to-do");
    await expect(find(page).getByText(/^Nothing matches/)).toBeVisible();
  });

  test(`an address that opens a new card's form opens the board alone for a person who may only read, at ${width}px`, async ({ page }) => {
    await asViewer(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BOARD}?create=1`);
    await expect(page.getByRole("button", { name: /Flag duplicate supplier invoices/ })).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === BOARD && !url.searchParams.has("create"));
    await expect(form(page)).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("whoever may do everything is offered the scans, and the address opens the form and keeps it", async ({ page }) => {
  await page.goto(`${BOARD}?create=1`);
  await expect(form(page).getByLabel(/^Title/)).toBeVisible();
  await expect(page).toHaveURL(/[?&]create=/);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: "harbour-ledger", exact: true })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(find(page).getByText("Do", { exact: true })).toBeVisible();
  await expect(scans(page).filter({ hasText: "harbour-ledger" })).toBeVisible();
});
