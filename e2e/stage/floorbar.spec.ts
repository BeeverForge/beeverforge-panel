import { type Page } from "@playwright/test";
import { expect, test } from "../test";

// BeeverForge/beeverforge-panel#14: what the core's guards held the floor's header in `panel.html` to,
// held here against the running panel: what needs a person is on the page, the floor is one statement
// in the server's words with its other causes under it, and a split build is said on every view.

type Frame = Record<string, unknown>;

/** The engine's read and its stream, answered with one frame: the same on every reconnect. Returns
 *  how many times either was answered, so a test can wait until the page has the frame. */
async function engineSays(page: Page, frame: Frame) {
  const answered = { count: 0 };
  await page.route("**/api/temporal/stream*", (route) => {
    answered.count += 1;
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
      body: `retry: 1000\n\ndata: ${JSON.stringify(frame)}\n\n`,
    });
  });
  await page.route("**/api/v1/temporal/jobs", (route) => {
    answered.count += 1;
    return route.fulfill({ json: frame });
  });
  return answered;
}

/** The banner, by what it says rather than how: since #81 its words are "…nothing on this screen can be trusted until they match". */
const split = (page: Page) => page.getByRole("alert").filter({ hasText: /can be trusted until they match/ });

// The core's tests/test_the_panel_reads_as_a_control_room.py: the first question an operator asks is
// answered on the floor itself, without a click, and "nothing needs you" is an answer it says.
test("what needs a person is on the floor's own page, and an empty answer is said there", async ({ page }) => {
  await page.route("**/api/v1/inbox", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  const needs = page.getByRole("complementary", { name: "Needs you" });
  await expect(needs).toBeVisible();
  await expect(needs.getByText(/^Nothing needs you\./)).toBeVisible();
  // The floor is one statement, not a row of pills of equal weight.
  await expect(page.getByRole("region", { name: "The floor" }).getByRole("heading", { level: 1 })).toHaveCount(1);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_the_panel_says_whether_work_is_picked_up.py: a paused poller is said on the
// floor even when another cause leads the sentence, as the server words it, and its note stays text.
test("a cause behind the floor's verdict is said under it, in the server's words, as text", async ({ page }) => {
  const clause = "the poller is paused — <b>held by hand</b> for the release";
  await page.route("**/api/v1/floor", async (route) => {
    const response = await route.fetch();
    const floor = (await response.json()) as Frame;
    await route.fulfill({ response, json: { ...floor, also: [{ rung: 3, cause: "poller_paused", project: "", level: "warn", clause }] } });
  });
  await page.goto("/");
  const floor = page.getByRole("region", { name: "The floor" });
  await expect(floor.getByText(`Also — ${clause}`, { exact: true })).toBeVisible();
  await expect(floor.locator("b", { hasText: "held by hand" })).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_the_two_halves_agree_on_which_code_they_run.py, its banner: a proven split is
// said on every view, naming the half that differs even when the page has never heard of its role,
// and any other answer says nothing. Each half's build time and the commands that fix it are held by
// src/app/FloorBar.test.tsx and e2e/stage/verdict.spec.ts (#81).
test("a split build is said on every view, naming the other half", async ({ page }) => {
  await engineSays(page, { connected: true, jobs: [], build: { agree: false, stamp: "a1b2c3d", others: { "ledger-sync": { stamp: "e4f5a6b" } } } });
  for (const path of ["/", "/p/harbour-ledger/board", "/p/harbour-ledger/logs"]) {
    await page.goto(path);
    const banner = split(page);
    await expect(banner, path).toBeVisible();
    for (const said of ["a1b2c3d", "ledger-sync", "e4f5a6b"]) await expect(banner, path).toContainText(said);
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

for (const [name, build] of [
  ["the halves agree", { agree: true, stamp: "a1b2c3d", others: { worker: { stamp: "a1b2c3d" } } }],
  ["nobody announced", { agree: null, stamp: "a1b2c3d", others: {} }],
  ["there is no report", undefined],
] as const) {
  test(`no split is said when ${name}`, async ({ page }) => {
    const answered = await engineSays(page, { connected: true, jobs: [], ...(build ? { build } : {}) });
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
    // The page has the frame once the stream or the read has answered it (whichever comes first,
    // the other may never be asked); a moment more lets it draw.
    await expect.poll(() => answered.count).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    await expect(split(page)).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
}
