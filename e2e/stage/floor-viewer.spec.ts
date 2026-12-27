import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

// BeeverForge/beeverforge-panel#332. A person who may only read (`vera`, e2e/viewer.ts) sees the floor and a
// line as everybody does, whether each line picks cards up included, and is offered nothing that would change
// one. What they are refused, and the sentence that says why, are the core's own.
const LINE = "harbour-ledger";

interface Answer {
  roles: string[];
  actions: Record<string, { allowed: boolean; why?: string }>;
}
const answerFor = (page: Page, project: string) => page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may" && new URL(r.url()).searchParams.get("project") === project);
const pickup = (page: Page, project: string) => page.getByRole("switch", { name: `Pickup for ${project}`, exact: true });

/** The keys a person has: Tab until the switch has the focus, then Space and Enter, which change nothing. */
async function cannotBeTurned(page: Page, project: string, why: string) {
  const at = pickup(page, project);
  await expect(at).toHaveAccessibleDescription(why);
  const was = await at.getAttribute("aria-checked");
  const writes: string[] = [];
  page.on("request", (r) => void (/\/api\/projects\//.test(r.url()) && r.method() !== "GET" && writes.push(r.url())));
  await page.getByRole("link", { name: "Skip to the floor" }).focus();
  await expect(async () => {
    await page.keyboard.press("Tab");
    expect(await at.evaluate((el) => el === document.activeElement)).toBe(true);
  }, "Tab reaches the switch").toPass({ intervals: [0], timeout: 20_000 });
  // The reason is on screen, whole, and not only in the page's text.
  const said = page.getByRole("tooltip").filter({ hasText: why });
  await expect(said).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(at).toHaveAttribute("aria-checked", was!);
  expect(writes).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(said).toBeHidden();
  await expect(at).toBeFocused();
}

async function sound(page: Page) {
  expect(await seriousViolations(page)).toEqual([]);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "the page scrolls sideways").toBeLessThanOrEqual(0);
}

for (const width of [360, 768, 1440]) {
  test(`a person who may only read the floor sees its lines and changes none of them at ${width}px`, async ({ page }) => {
    await asViewer(page);
    // The server's verdict names a line a press would turn on, whatever the stage's floor says just now.
    await page.route("**/api/v1/floor", async (route) => {
      const { pathname, search } = new URL(route.request().url());
      const floor = (await (await page.request.get(`http://127.0.0.1:${process.env.STAGE_VIEWER_PORT ?? 18788}${pathname}${search}`)).json()) as Record<string, unknown>;
      await route.fulfill({ json: { ...floor, actions: [{ key: "enable", project: LINE, label: `Turn ${LINE} on` }] } });
    });
    await page.setViewportSize({ width, height: 900 });
    const answer = answerFor(page, LINE);
    await page.goto("/");
    const { roles, actions } = (await (await answer).json()) as Answer;
    expect([roles, actions.enable?.allowed]).toEqual([["viewer"], false]);
    const cabinet = page.getByRole("region", { name: "Production lines" });
    await expect(cabinet.getByRole("link", { name: LINE, exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recently finished" })).toBeVisible();
    await cannotBeTurned(page, LINE, actions.enable!.why!);
    await expect(page.getByRole("button", { name: "New production line" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Turn ${LINE} on` })).toHaveCount(0);
    // Every line's switch, and not only the one that was tried.
    expect(await cabinet.getByRole("switch").evaluateAll((all) => all.filter((el) => el.getAttribute("aria-disabled") !== "true").length)).toBe(0);
    await sound(page);
  });

  test(`a person who may only read a line sees its pickup and is offered no scan of it at ${width}px`, async ({ page }) => {
    await asViewer(page);
    await page.setViewportSize({ width, height: 900 });
    const answer = answerFor(page, LINE);
    await page.goto(`/p/${LINE}`);
    const { actions } = (await (await answer).json()) as Answer;
    expect([actions.enable?.allowed, actions.scan?.allowed]).toEqual([false, false]);
    await expect(page.getByRole("heading", { name: "How this line runs" })).toBeVisible();
    // Nothing runs on it, so a scan would be offered to whoever may ask for one.
    await expect(page.getByText("No card is on this line.")).toBeVisible();
    await cannotBeTurned(page, LINE, actions.enable!.why!);
    await expect(page.getByRole("button", { name: "Pick up the next card now" })).toHaveCount(0);
    await sound(page);
  });
}

test("whoever may do everything is still offered all of it", async ({ page }) => {
  await page.goto(`/p/${LINE}`);
  await expect(page.getByText("No card is on this line.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pick up the next card now" })).toBeVisible();
  await expect(pickup(page, LINE)).toBeEnabled();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New production line" })).toBeVisible();
  await expect(pickup(page, LINE)).toBeEnabled();
});
