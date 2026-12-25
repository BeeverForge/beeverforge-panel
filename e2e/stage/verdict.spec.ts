import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";

// BeeverForge/beeverforge-panel#81. The floor and a line's page say why nothing moves and how to fix
// it. The stage's verdict is that of a healthy floor, so each answer here is the server's own,
// read through, with the parts a test needs written over it: the command, the poller's facts, the
// causes the headline demoted, the trackers' budget, and two halves running different builds.
const LINE = "atlas-docs";
const PROVE = `beeverforge box prove ${LINE}`;
const PULL = "docker compose --env-file .env.compose pull && docker compose --env-file .env.compose up -d";
const CHECKOUT = "from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build";
const SPLIT = {
  word: "Unknown",
  level: "unknown",
  cause: "builds_disagree",
  clause: "this page was served by build abc123; the tracker is running a different one, so nothing here can be trusted",
  cmd: PULL,
  detail: CHECKOUT,
};

/** Answers `path` with what the server answers, and `extra` written over it. */
async function over(page: Page, path: string, extra: Record<string, unknown>) {
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as Record<string, unknown>), ...extra } });
  });
}

/** The job list as read, not streamed: a test's list is not replaced by the server's frames. */
const noStream = (page: Page) => page.route("**/api/temporal/stream*", (route) => route.abort());

test("the floor gives the command, the poller's facts, what else is true and the trackers' budget", async ({ page }) => {
  await over(page, "/api/v1/floor", {
    word: "Stopped",
    level: "err",
    cause: "box_gate",
    clause: `${LINE} will be refused — its box was never proven`,
    cmd: PROVE,
    meta: "the poller last fired 3s ago · it ticks every 20s",
    also: [{ level: "clock", word: "Waiting on a clock", clause: "the tracker's budget is spent — pickups wait until it refills", cause: "budget_low", project: "", cmd: "", pinned: false }],
    also_more: 2,
  });
  await page.route("**/api/v1/budget", (route) =>
    route.fulfill({ json: { summary: { state: "low", vendor: "github", resource: "graphql", remaining: 12, limit: 5000, reset_at: "14:20" }, rows: [] } }),
  );
  await page.goto("/");
  const floor = page.getByRole("region", { name: "The floor" });
  await expect(floor.getByRole("heading", { level: 1 })).toHaveText(`Stopped — ${LINE} will be refused — its box was never proven`);
  await expect(floor.locator("code", { hasText: PROVE })).toHaveCount(1);
  await expect(floor.locator("code", { hasText: PROVE })).toBeVisible();
  await expect(floor.getByText("the poller last fired 3s ago · it ticks every 20s")).toBeVisible();
  const also = floor.getByRole("list", { name: "Also true" });
  await expect(also.getByRole("listitem")).toHaveText(["Also — the tracker's budget is spent — pickups wait until it refills"]);
  // The server's count is of causes of every kind, so it is said after all of them, not as one of
  // the factory's own (#359).
  const more = floor.getByText("and 2 more", { exact: true });
  await expect(more).toBeVisible();
  expect(await also.evaluate((list, after) => Boolean(list.compareDocumentPosition(after!) & Node.DOCUMENT_POSITION_FOLLOWING), await more.elementHandle())).toBe(true);
  await expect(floor.getByText("Tracker budget low: github graphql, 12 of 5000 left, refills at 14:20 UTC")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await seriousViolations(page)).toEqual([]);
});

/** Holds until `what`, and everything drawn in it, sits inside the window's width. Measured until it
 *  holds, as e2e/stage/floor.spec.ts measures a card: a box still settling reads as too wide, and one that
 *  really is never passes. Only `what` is measured: the cabinet below fits a phone by its own tests,
 *  and whatever card an earlier test left on it is not this one's to answer for. */
async function fitsTheWidth(page: Page, what: Locator) {
  await expect(async () => {
    const box = await what.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, overflow: el.scrollWidth - el.clientWidth };
    });
    expect(box.overflow, "something in it is wider than it is").toBeLessThanOrEqual(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(page.viewportSize()!.width);
  }).toPass({ timeout: 10_000 });
}

test("on a 320px phone the floor's longest command wraps inside the screen", async ({ page }) => {
  // The installation's command, the longest the server sends: about 90 characters with no room to
  // stand on one line at this width.
  await over(page, "/api/v1/floor", { ...SPLIT, meta: "the poller last fired 3s ago" });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  const floor = page.getByRole("region", { name: "The floor" });
  const command = floor.locator("code", { hasText: PULL });
  await expect(command).toBeVisible();
  await fitsTheWidth(page, floor);
  await fitsTheWidth(page, command);
});

test("a line's page gives the command and what else is true while a job runs on it", async ({ page }) => {
  await noStream(page);
  await over(page, "/api/v1/temporal/jobs", {
    connected: true,
    jobs: [{ project: LINE, issue: "9001", run_id: "r9001", workflow_id: "wf-9001", status: "running", state: "implementing", title: "Check every internal link", start_time: new Date().toISOString() }],
  });
  await over(page, `/api/v1/floor/${LINE}`, {
    ...SPLIT,
    meta: "",
    also: [{ level: "err", word: "Stopped", clause: `${LINE} will be refused — its box was never proven`, cause: "box_gate", project: LINE, cmd: PROVE, pinned: true }],
    also_more: 0,
  });
  await page.goto(`/p/${LINE}`);
  await expect(page.getByRole("heading", { name: "Check every internal link", level: 2 })).toBeVisible();
  const header = page.locator("header", { has: page.getByRole("heading", { name: LINE, level: 1 }) });
  await expect(header.locator("code", { hasText: PULL })).toBeVisible();
  await expect(header.getByText(CHECKOUT)).toBeVisible();
  await expect(header.getByRole("list", { name: "Also true" }).locator("code", { hasText: PROVE })).toBeVisible();
});

test("two halves on different builds are said on a line's board, each that differs, with the commands", async ({ page }) => {
  await noStream(page);
  await over(page, "/api/v1/temporal/jobs", {
    build: {
      role: "panel",
      agree: false,
      stamp: "abc123",
      built_at: "2026-12-10T08:00:00Z",
      others: { tracker: { stamp: "abc123", built_at: "2026-12-10T08:00:00Z" }, worker: { stamp: "def456", built_at: "2026-12-09T17:45:00Z" } },
    },
  });
  await over(page, "/api/v1/floor", SPLIT);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/p/${LINE}/board`);
  const banner = page.getByRole("alert").filter({ hasText: "runs more than one build" });
  await expect(banner).toContainText("The API this page reads runs abc123, built");
  await expect(banner).toContainText("the worker runs def456, built");
  await expect(banner).not.toContainText("tracker");
  await expect(banner.locator("code", { hasText: PULL })).toBeVisible();
  await expect(banner.getByText(CHECKOUT)).toBeVisible();
  await expect(banner.getByRole("button", { name: "Reload" })).toBeVisible();
  await fitsTheWidth(page, banner);
  await fitsTheWidth(page, banner.locator("code", { hasText: PULL }));
});
