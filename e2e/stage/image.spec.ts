// The panel as its image serves it (BeeverForge/beeverforge-panel#8): the Content-Security-Policy
// is in force in a real browser, and the production build holds under it.
import { type Page } from "@playwright/test";
import { expect } from "../test";
import { test } from "./stage";

test.skip(!process.env.PANEL_IMAGE, "runs against the panel's image: PANEL_IMAGE names it");

interface Inserted {
  nonce: boolean;
  applied: boolean;
  css: string;
}
declare global {
  interface Window {
    refused: string[];
    inserted: Inserted[];
  }
}

/** Records, from before the page's first byte runs, what the policy refused and every <style>
 *  element written while the panel runs: whether it carries the nonce and whether it applies. */
async function watch(page: Page) {
  await page.addInitScript(() => {
    window.refused = [];
    window.inserted = [];
    document.addEventListener("securitypolicyviolation", (e) => window.refused.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((change) => [...change.addedNodes])) {
        if (!(node instanceof HTMLStyleElement)) continue;
        window.inserted.push({ nonce: !!node.nonce, applied: !!node.sheet?.cssRules.length, css: node.sheet?.cssRules[0]?.cssText ?? node.textContent ?? "" });
      }
    }).observe(document, { childList: true, subtree: true });
  });
}
const refused = (page: Page) => page.evaluate(() => window.refused);
const inserted = (page: Page) => page.evaluate(() => window.inserted);
const overflow = (page: Page) => page.evaluate(() => getComputedStyle(document.body).overflow);

test("the layer order is a stylesheet of the image's, read before the bundle's", async ({ page }) => {
  await watch(page);
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).waitFor();
  const first = await page.evaluate(() => ({ from: new URL(document.styleSheets[0]!.href!).pathname, rules: [...document.styleSheets[0]!.cssRules].map((rule) => rule.cssText) }));
  expect(first).toEqual({ from: "/layer-order.css", rules: ["@layer reset, tokens, base, components, utilities;"] });
  expect(await refused(page)).toEqual([]);
});

test("the theme chosen last visit is set without waiting for the bundle", async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await refused(page)).toEqual([]);
});

const pages = [
  { url: "/", ready: (page: Page) => page.getByRole("region", { name: "Production lines" }) },
  { url: "/p/tidepool-mobile", ready: (page: Page) => page.getByRole("heading", { name: "tidepool-mobile", level: 1 }) },
  { url: "/p/harbour-ledger/board", ready: (page: Page) => page.getByRole("region", { name: /^Backlog/ }) },
  { url: "/logs", ready: (page: Page) => page.getByRole("complementary", { name: "Runs" }).locator("ol li").first() },
  // The product room with the view left open opened again (#225), so its panel is drawn under the policy too.
  { url: "/product/harbour-ledger", ready: (page: Page) => page.getByText("Finance can download the week's reconciled lines"), kept: { "bf.prod.panel": "reqs" } },
  { url: "/p/harbour-ledger/logs", ready: (page: Page) => page.getByRole("complementary", { name: "Runs" }).locator("ol li").first() },
  { url: "/p/quarry-api/costs", ready: (page: Page) => page.getByRole("group", { name: /Filters/ }) },
  { url: "/p/harbour-ledger/product", ready: (page: Page) => page.getByText("Finance can download the week's reconciled lines"), kept: { "bf.prod.panel": "reqs" } },
];

for (const target of pages) {
  test(`${target.url} draws with nothing refused`, async ({ page }) => {
    await watch(page);
    if (target.kept) await page.addInitScript((kept) => Object.entries(kept).forEach(([k, v]) => localStorage.setItem(k, v)), target.kept);
    const response = await page.goto(target.url);
    expect(response?.headers()["content-security-policy"], "the policy is what this test is about").toContain("default-src 'self'");
    await expect(target.ready(page)).toBeVisible();
    // What a page reads after it first draws (its streams, its font, its charts) is under the policy too.
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
    expect(await refused(page)).toEqual([]);
    // `fonts.check` answers true for a family nothing declares; the faces say whether one loaded.
    await expect.poll(() => page.evaluate(() => [...document.fonts].some((face) => face.family.includes("Archivo") && face.status === "loaded"))).toBe(true);
  });
}

// The line picker and the narrow bar's lists are placed beside the control that opened them by a
// style written while the panel runs.
test("a line's lists drop from their controls, under the policy", async ({ page }) => {
  await watch(page);
  await page.goto("/p/atlas-docs");
  for (const [width, button, name] of [
    [1440, "atlas-docs — choose another line", "Choose a line"],
    [375, "Line — choose another page", "Pages of atlas-docs"],
    [375, "More", "More"],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const control = page.getByRole("banner").getByRole("button", { name: button });
    // Measured first: behind an open list the rest of the page is hidden from a search by role.
    await expect(control).toBeVisible();
    const from = (await control.boundingBox())!;
    await control.click();
    const list = page.getByRole("dialog", { name });
    await expect(list).toBeVisible();
    // A refused style would leave the list at the page's corner, not under its control. Polled:
    // the list falls into place.
    await expect.poll(async () => Math.abs(((await list.boundingBox())?.y ?? 0) - (from.y + from.height + 6))).toBeLessThan(2);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const styles = await inserted(page);
  expect(styles.filter((style) => !style.nonce || !style.applied)).toEqual([]);
  expect(await refused(page)).toEqual([]);
});

test("a dialog holds the page still behind it, under the policy", async ({ page }) => {
  await watch(page);
  await page.goto("/p/atlas-docs/board");
  await page.getByRole("region", { name: /^Backlog/ }).waitFor();
  expect(await overflow(page)).not.toBe("hidden");

  await page.getByRole("button", { name: "New card" }).click();
  await expect(page.getByRole("dialog", { name: "New card" })).toBeVisible();
  await expect.poll(() => overflow(page)).toBe("hidden");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(() => overflow(page)).toBe("hidden");

  const styles = await inserted(page);
  expect(styles.length).toBeGreaterThan(0);
  expect(styles.filter((style) => !style.nonce || !style.applied)).toEqual([]);
  expect(await refused(page)).toEqual([]);
});

// The card is paused while the page opens, so its line is on the page until the Retry changes it: the
// layout animation writes a rule for a line that leaves, and none for one the page never drew.
test("a card whose line changes animates under the policy", async ({ page, request, stage }) => {
  const project = "atlas-docs";
  const card = await stage({ project, title: `Animated ${Date.now()}`, outcome: "pauses" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("paused");
  await watch(page);
  await page.goto("/");
  const paused = page.getByRole("region", { name: "Production lines" }).getByRole("article", { name: new RegExp(`^#${card.issue} `) }).getByText(/retries by itself/);
  await expect(paused.first()).toBeVisible();
  const leaving = async () => (await inserted(page)).filter((style) => style.css.includes("data-motion-pop-id"));
  // It waits until the line stands alone and nothing has left for a second, because the floor draws the
  // line again for each line of the card's log that comes in as the page opens, several at once.
  let before = -1;
  await expect.poll(async () => {
    const last = before;
    before = (await leaving()).length;
    return before === last && (await paused.count()) === 1;
  }, { intervals: [1000] }).toBe(true);
  const retry = await request.post(`/api/temporal/act/${project}/${card.issue}`, { data: { action: "resume" } });
  expect(retry.ok(), await retry.text()).toBe(true);
  await expect.poll(async () => (await leaving()).length, { timeout: 45_000 }).toBeGreaterThan(before);
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  expect((await leaving()).filter((style) => !style.nonce || !style.applied)).toEqual([]);
  expect(await refused(page)).toEqual([]);
});
