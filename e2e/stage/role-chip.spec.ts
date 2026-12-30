import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

// BeeverForge/beeverforge-panel#339. A person who may only read (`vera`, e2e/viewer.ts) is told what they are on
// a line, once, in the bar its pages share. The role is the core's own answer.
const LINE = "harbour-ledger";
const PAGES = [`/p/${LINE}`, `/p/${LINE}/board`, `/p/${LINE}/product`];
const chip = (page: Page) => page.getByRole("banner").getByTestId("your-role");
const name = (page: Page) => page.getByRole("banner").getByRole("button", { name: `${LINE} — choose another line` }).locator("span");

for (const width of [360, 1440]) {
  test(`a person who may only read sees their role once on a line's pages, and none on the floor, at ${width}px`, async ({ page }) => {
    await asViewer(page);
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await page.goto(path);
      await expect(chip(page), path).toHaveText(`Your role on ${LINE}: Viewer`);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.getByText("Viewer", { exact: true }), path).toHaveCount(1);
      // On screen and whole, beside a line's name that is whole too.
      const word = page.getByText("Viewer", { exact: true });
      await expect(word).toBeInViewport({ ratio: 1 });
      for (const said of [word, name(page)]) expect(await said.evaluate((el) => el.scrollWidth - el.clientWidth), path).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
      expect(await seriousViolations(page), path).toEqual([]);
    }
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: LINE, exact: true })).toBeVisible();
    await expect(chip(page)).toHaveCount(0);
    await expect(page.getByText("Viewer", { exact: true })).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

// The list of lines takes the core over a second, and comes by the floor's stream too. The chip waited for it, and the row
// it takes in a phone's bar then moved a page already in use. THE TEST HOLDS BOTH, and never lets them through.
test("a person's role does not wait for the list of lines", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/v1/projects", () => {});
  await page.routeWebSocket(/\/api\/stream(\?|$)/, () => {});
  for (const path of PAGES) {
    await page.goto(path);
    await expect(chip(page), path).toBeVisible();
  }
});