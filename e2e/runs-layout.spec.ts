import { readFileSync } from "node:fs";
import { type Page } from "@playwright/test";
import { expect, test } from "./test";
import { seriousViolations } from "./a11y";

// BeeverForge/beeverforge-panel#207. A line's runs list draws each run on two lines: its number, title,
// state and duration, then when it ended and the engine's workflow id. A sixth cell on the five
// columns that were there wrapped the duration and the time onto rows of their own (a row of 127px
// for an id of 56 characters), and jsdom cannot see that, so the layout is measured here, in the
// browser, in the widths the panel is used in. Every answer of the server is given by the test, so
// what is measured is the page's own layout and not what a simulator happens to hold.
const PROJECT = "atlas-docs";

const vocabulary = { ...JSON.parse(readFileSync("contract/vocabulary.json", "utf8")), brand: "Acme Factory" };
const done = (issue: number, over: Record<string, unknown> = {}) => ({
  project: PROJECT,
  issue: String(issue),
  status: "completed",
  state: "needs_refinement",
  title: `Card ${issue}`,
  workflow_id: `beeverforge-${PROJECT}-${issue}`,
  start_time: "2026-03-04T09:55:00Z",
  close_time: "2026-03-04T10:15:00Z",
  ...over,
});
const jobs = [
  done(5, { title: "Add CSV export for the monthly totals", state: "awaiting_your_merge", deploy: "deployed" }),
  done(6, { title: "A card with a title long enough that it has to be cut short by an ellipsis and not wrapped onto another line", state: "merged" }),
  // An id of no fixed length: the longest the engine could plausibly make.
  done(7, { title: "A long workflow id", workflow_id: `beeverforge-${PROJECT}-documentation-portal-42-run-9f3c2a1b7d4e8a6c0b5d` }),
  done(8, { title: "No workflow id from the engine", workflow_id: undefined }),
];
// Runs the engine no longer lists: only the journal on disk knows them.
const journal = [
  { project: PROJECT, issue: "3", state: "merged", updated: "2026-02-01T08:00:00Z", events: 12, cost_usd: 0.42 },
  { project: PROJECT, issue: "2", state: "needs_refinement", updated: "2026-01-20T08:00:00Z", events: 5, cost_usd: 0.1 },
];

function answer(path: string): unknown {
  if (path === "/api/v1/whoami") return { id: "tester", logout: null };
  if (path === "/api/v1/vocabulary") return vocabulary;
  if (path === "/api/v1/projects") return [{ name: PROJECT, enabled: true }];
  if (path.startsWith("/api/v1/floor")) return { word: "Armed", clause: "nothing is running — the next card will be picked up", level: "ok" };
  if (path === "/api/v1/temporal/jobs") return { connected: true, jobs };
  if (path === "/api/v1/jobs") return journal;
  if (path.startsWith("/api/factory/")) return {};
  return [];
}

async function serveTheRuns(page: Page) {
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route) => {
      // The streams are not under test: the reads above are what the page draws from.
      if (route.request().resourceType() === "eventsource") return route.abort();
      return route.fulfill({ json: answer(new URL(route.request().url()).pathname) });
    },
  );
  await page.routeWebSocket(/\/api\//, () => {});
}

interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  shown: boolean;
}
interface Row {
  width: number;
  height: number;
  cells: Cell[];
}

/** Each run's row, and the box of each of its cells measured from the row's own corner. */
async function measure(page: Page): Promise<Row[]> {
  return page.locator('section[aria-labelledby="runs-title"] ol > li > button').evaluateAll((rows) =>
    rows.map((row) => {
      const at = row.getBoundingClientRect();
      return {
        width: at.width,
        height: at.height,
        cells: [...row.children].map((cell) => {
          const r = cell.getBoundingClientRect();
          return { x: r.x - at.x, y: r.y - at.y, w: r.width, h: r.height, shown: getComputedStyle(cell).display !== "none" };
        }),
      };
    }),
  );
}

const NO = 0;
const TITLE = 1;
const STATE = 2;
const WHEN = 3;
const WORKFLOW = 4;
const TOOK = 5;
const middle = (c: Cell) => c.y + c.h / 2;
const bottom = (c: Cell) => c.y + c.h;

for (const width of [1440, 780]) {
  test(`a line's runs list keeps two lines a run at ${width}px, with the time and the workflow id on the second`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await serveTheRuns(page);
    await page.goto(`/p/${PROJECT}`);
    await expect(page.locator('section[aria-labelledby="runs-title"] ol > li')).toHaveCount(jobs.length + journal.length);
    const rows = await measure(page);
    for (const row of rows) {
      const name = `row of ${Math.round(row.height)}px`;
      // Every row has the cells of the stylesheet's grid, whatever the run knows.
      expect(row.cells, name).toHaveLength(6);
      for (const c of row.cells) expect(c.shown, name).toBe(true);
      // Nothing outside the row, and nothing wrapped onto a row of its own.
      for (const c of row.cells) expect(c.x + c.w, name).toBeLessThanOrEqual(row.width + 1);
      expect(row.height, name).toBeLessThanOrEqual(64);
      // First line: the number, the title, the state and the duration share it.
      for (const c of [row.cells[NO]!, row.cells[STATE]!, row.cells[TOOK]!]) expect(Math.abs(middle(c) - middle(row.cells[TITLE]!)), name).toBeLessThanOrEqual(8);
      // Second line: the time under the title, the id under the state, on one line.
      expect(row.cells[WHEN]!.y, name).toBeGreaterThanOrEqual(bottom(row.cells[TITLE]!) - 1);
      expect(row.cells[WORKFLOW]!.y, name).toBeGreaterThanOrEqual(bottom(row.cells[STATE]!) - 1);
      expect(Math.abs(middle(row.cells[WHEN]!) - middle(row.cells[WORKFLOW]!)), name).toBeLessThanOrEqual(6);
    }
    // The longest id is cut inside its cell, and read whole in its tooltip.
    const long = page.getByText(/documentation-portal-42-run/);
    await expect(long).toHaveAttribute("title", /9f3c2a1b7d4e8a6c0b5d$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test("a line's runs list keeps the time and the workflow id on narrow screens, under the title", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await serveTheRuns(page);
  await page.goto(`/p/${PROJECT}`);
  await expect(page.locator('section[aria-labelledby="runs-title"] ol > li')).toHaveCount(jobs.length + journal.length);
  for (const row of await measure(page)) {
    expect(row.cells).toHaveLength(6);
    // Only the duration goes: the exact time is on every row, as the list promises.
    expect(row.cells[TOOK]!.shown).toBe(false);
    for (const c of row.cells.slice(0, WORKFLOW + 1)) {
      expect(c.shown).toBe(true);
      expect(c.x + c.w).toBeLessThanOrEqual(row.width + 1);
    }
    expect(row.cells[WHEN]!.y).toBeGreaterThanOrEqual(bottom(row.cells[TITLE]!) - 1);
    expect(row.cells[WORKFLOW]!.y).toBeGreaterThanOrEqual(bottom(row.cells[WHEN]!) - 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

// The id and the time are the page's dimmest text, in a small size, so what the browser computes for
// them is measured in each theme, on the line's list and on the Logs page's.
for (const theme of ["dark", "light"] as const) {
  test(`the runs lists have no serious accessibility violation in the ${theme} theme`, async ({ page }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    await serveTheRuns(page);
    await page.goto(`/p/${PROJECT}`);
    await expect(page.locator('section[aria-labelledby="runs-title"] ol > li')).toHaveCount(jobs.length + journal.length);
    expect(await seriousViolations(page)).toEqual([]);
    await page.goto(`/p/${PROJECT}/logs`);
    await expect(page.getByRole("complementary", { name: "Runs" }).locator("ol li").first()).toBeVisible();
    await expect(page.getByText("workflow id not known").first()).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}