import { expect, test, type Page } from "@playwright/test";

// BeeverForge/beeverforge-panel#103. The core's page held a maximum width (`--max`), so text and
// tables stay readable on a wide monitor (tests/test_the_panel_reads_as_a_control_room.py). Here a
// page that is read stops at `--page-max` (DESIGN.md, "Layout: page width"), centred under a top bar
// that spans the screen: the floor as a whole, a line's page, its logs and its costs. The board,
// whose columns scroll sideways, the product room and the requirements page fill the screen.
// Measured on a 1920px screen, wider than the cap by far.

const SCREEN = { width: 1920, height: 1080 };
const LINE = "tidepool-mobile";

/** The cap, as the page's own token says it. */
const cap = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-max")));

const main = (page: Page) => page.locator("main#main");

test.use({ viewport: SCREEN });

const READ = [
  ["the floor", "/"],
  ["a line's page", `/p/${LINE}`],
  ["a line's logs", `/p/${LINE}/logs`],
  ["a line's costs", `/p/${LINE}/costs`],
] as const;

for (const [name, path] of READ) {
  test(`${name} stops at the page's maximum width and is centred`, async ({ page }) => {
    await page.goto(path);
    await expect(main(page)).toBeVisible();
    const max = await cap(page);
    expect(max, "the token is declared").toBeGreaterThan(900);
    expect(max, "the cap is narrower than the screen it is tested on").toBeLessThan(SCREEN.width);
    const box = (await main(page).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(max + 0.5);
    // Centred: the same room on both sides.
    expect(Math.abs(box.x - (SCREEN.width - (box.x + box.width)))).toBeLessThanOrEqual(1);
    // The top bar is not held to it.
    const bar = (await page.getByRole("banner").boundingBox())!;
    expect(bar.width).toBeGreaterThanOrEqual(SCREEN.width - 20);
  });
}

test("the floor's verdict and its cabinet stop at the same width as the page", async ({ page }) => {
  await page.goto("/");
  const max = await cap(page);
  const verdict = (await page.getByRole("region", { name: "The floor" }).boundingBox())!;
  const cabinet = (await page.getByRole("region", { name: "Production lines" }).boundingBox())!;
  expect(verdict.width).toBeLessThanOrEqual(max + 0.5);
  expect(cabinet.x + cabinet.width).toBeLessThanOrEqual((SCREEN.width + max) / 2 + 0.5);
  expect(cabinet.x).toBeGreaterThanOrEqual((SCREEN.width - max) / 2 - 0.5);
});

const FILL = [
  ["the board", `/p/${LINE}/board`],
  ["the product room", `/p/${LINE}/product`],
  ["a product's requirements page", `/p/${LINE}/product/requirements`],
] as const;

for (const [name, path] of FILL) {
  test(`${name} fills the screen`, async ({ page }) => {
    await page.goto(path);
    await expect(main(page)).toBeVisible();
    const box = (await main(page).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(SCREEN.width - 20);
  });
}
