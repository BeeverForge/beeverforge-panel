import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

// BeeverForge/beeverforge-panel#336. A preview's verbs are for whom the core lets do them. A person who may
// only read sees what it says, opens one that runs, and starts none, not by a link either. Who may do
// what is the core's own answer, to the stage's viewer and to its administrator. What the preview says is
// written by the test: a real one needs a container runtime, which the stage does not name.
const PROJECT = "atlas-docs";
const VERBS = ["preview_start", "preview_rebuild", "preview_stop", "preview_own_shape"];
const UP = {
  live: true,
  state: "live",
  headline: "The preview is up until 14:00.",
  who: "started by ana",
  services: [{ name: "web", url: "https://preview.invalid/try", from_change: true, health: "healthy" }],
  own_shape: "3f2a9c81d0e4",
  shape_from: "base",
  can_allow_shape: true,
};
const ENDED = { live: false, state: "ended", headline: "The preview has ended.", why: "its time was up", can_start: true, services: [] };

const drawer = (page: Page) => page.getByRole("dialog");
const section = (page: Page) => drawer(page).locator("section").filter({ has: page.getByRole("heading", { name: "Preview", exact: true }) });

async function says(page: Page, preview: object) {
  await page.route(`**/api/v1/preview/${PROJECT}/*`, (route) => route.fulfill({ json: preview }));
  await page.context().route("https://preview.invalid/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>The change</title><h1>The change, running</h1>" }));
}
async function firstCard(page: Page) {
  const board = (await (await page.request.get(`/api/v1/board/${PROJECT}`)).json()) as { cards: { ref: string }[] };
  return encodeURIComponent(board.cards[0]!.ref);
}
/** Which of the four the core lets this person do, by the answer the page itself reads. */
async function allowed(page: Page, go: () => Promise<unknown>) {
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may");
  await go();
  const { actions } = (await (await answer).json()) as { actions: Record<string, { allowed: boolean }> };
  return VERBS.filter((name) => actions[name]?.allowed === true);
}
/** What the page asked the server to change. */
function written(page: Page) {
  const sent: string[] = [];
  page.on("request", (r) => void (r.method() !== "GET" && r.url().includes("/api/") && sent.push(new URL(r.url()).pathname)));
  return sent;
}
async function fits(page: Page) {
  expect(await seriousViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

for (const width of [360, 768, 1440]) {
  test(`a person who may only read opens a preview that runs, and is offered none of its verbs, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const ref = await firstCard(page);
    await asViewer(page);
    await says(page, UP);
    const sent = written(page);
    expect(await allowed(page, () => page.goto(`/p/${PROJECT}/board?card=${ref}`)), "the core refuses a viewer all four").toEqual([]);
    await expect(section(page).getByText(UP.headline)).toBeVisible();
    await expect(section(page).getByText("Started by ana")).toBeVisible();
    await expect(section(page).getByRole("link", { name: "preview.invalid/try" })).toBeVisible();
    await expect(section(page).getByRole("button")).toHaveCount(0);
    await fits(page);

    const opened = page.waitForEvent("popup");
    await section(page).getByRole("link", { name: "Try it" }).click();
    await expect((await opened).getByRole("heading", { name: "The change, running" })).toBeVisible();
    expect(sent).toEqual([]);
  });

  test(`a preview link starts nothing for a person who may only read, and the card says that it is not running, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const ref = await firstCard(page);
    await asViewer(page);
    await says(page, ENDED);
    const sent = written(page);
    await page.goto(`/p/${PROJECT}/preview/${ref}`);
    await expect(section(page).getByText("The preview is not running, so it was not opened.")).toBeVisible();
    await expect(section(page).getByText(ENDED.headline)).toBeVisible();
    await expect(section(page).getByText(ENDED.why)).toBeVisible();
    await expect(section(page).getByRole("button")).toHaveCount(0);
    await expect(page).toHaveURL((url) => url.pathname === `/p/${PROJECT}/board` && url.searchParams.has("preview"));
    await fits(page);
    expect(sent).toEqual([]);
  });
}

test("the core answers a person who may only read what it says of a preview, and the card shows it", async ({ page }) => {
  const ref = await firstCard(page);
  await asViewer(page);
  const read = page.waitForResponse((r) => r.url().includes(`/api/v1/preview/${PROJECT}/`));
  await page.goto(`/p/${PROJECT}/board?card=${ref}`);
  const answer = await read;
  expect(answer.status()).toBe(200);
  const { why } = (await answer.json()) as { why: string };
  expect(why).toBeTruthy();
  await expect(section(page).getByText(why)).toBeVisible();
});

// The core lets the stage's administrator do three of them. The change's own shape is a product admin's to
// allow, which they are not: line.spec.ts has that one, for a person who is.
test("whoever may start, rebuild and stop a preview is offered that on the same card, and no more", async ({ page }) => {
  const ref = await firstCard(page);
  await says(page, UP);
  expect(await allowed(page, () => page.goto(`/p/${PROJECT}/board?card=${ref}`))).toEqual(["preview_start", "preview_rebuild", "preview_stop"]);
  await expect(section(page).getByRole("button")).toHaveText(["Rebuild from the latest change", "Take it down"]);
  await page.unroute(`**/api/v1/preview/${PROJECT}/*`);
  await says(page, ENDED);
  await page.goto(`/p/${PROJECT}/preview/${ref}`);
  await expect(section(page).getByRole("button", { name: "Start it again" })).toBeVisible();
  await expect(section(page).getByText(/so it was not opened/)).toHaveCount(0);
});
