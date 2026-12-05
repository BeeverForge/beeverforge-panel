import { expect, test } from "@playwright/test";
import { seriousViolations } from "./a11y";
import { simLive, simSpeed, simStage } from "./sim";

test("the floor shows every line, and its sentence is the server's", async ({ page }) => {
  await page.goto("/");
  const cabinet = page.getByRole("region", { name: "Production lines" });
  await expect(cabinet).toBeVisible();
  for (const name of ["harbour-ledger", "tidepool-mobile", "quarry-api", "atlas-docs"]) {
    await expect(cabinet.getByRole("link", { name, exact: true })).toBeVisible();
  }
  const floor = await (await page.request.get("/api/v1/floor")).json();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(floor.word);
});

// BeeverForge/beeverforge-panel#7. The read is the real core's.
test("the floor's name and stations are the server's", async ({ page }) => {
  const words = (await (await page.request.get("/api/v1/vocabulary")).json()) as { brand: string; stations: { label: string }[] };
  await page.goto("/");
  await expect(page.getByRole("link", { name: `${words.brand} — the floor` })).toBeVisible();
  await expect(page).toHaveTitle(words.brand);
  const cabinet = page.getByRole("region", { name: "Production lines" });
  for (const { label } of words.stations) await expect(cabinet.getByText(label, { exact: true }).first()).toBeAttached();
});

// BeeverForge/beeverforge-panel#43. The first read is held and never answered, as one lost on its
// way; the floor waits for it, so it has to be asked again.
test("a read of the server's words that gets no answer is asked again, and the floor opens", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/v1/vocabulary", async (route) => {
    asked += 1;
    if (asked > 1) await route.continue();
  });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Production lines" })).toBeVisible();
  expect(asked).toBe(2);
});

test("a card moves to its next station without a reload", async ({ page }) => {
  const project = "atlas-docs";
  const speed = await simSpeed();
  try {
    await simSpeed(1);
    await simStage(project, "merge_human");
    const live = (await simLive()).find((j) => j.project === project);
    expect(live, "the staged line must be running").toBeDefined();
    await page.goto("/");
    const row = page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: project, exact: true }).locator("..");
    const where = row.getByText(new RegExp(`^#${live!.issue} at `));
    await expect(where).toBeVisible();
    const before = await where.textContent();
    await expect(where).not.toHaveText(before ?? "", { timeout: 45_000 });
  } finally {
    await simSpeed(speed);
  }
});

test("the floor has no serious accessibility violation", async ({ page }) => {
  // Live journal updates replace card details while axe scans. Respect reduced motion so a
  // transient fade does not look like the settled text's contrast.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).waitFor();
  expect(await seriousViolations(page)).toEqual([]);
});

test("a line's page has no serious accessibility violation", async ({ page }) => {
  await page.goto("/p/tidepool-mobile");
  await page.getByRole("heading", { name: "tidepool-mobile", level: 1 }).waitFor();
  await page.waitForTimeout(2000);
  expect(await seriousViolations(page)).toEqual([]);
});

for (const width of [320, 375, 414]) {
  test(`the floor fits a ${width}px phone`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("region", { name: "Production lines" }).waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

// BeeverForge/beeverforge-panel#31. At an intermediate width a live card's title is read whole beside
// its station, not broken into fragments, and no width makes the page scroll sideways.
for (const width of [930, 1100, 375]) {
  test(`a live card's title reads whole beside its station at ${width}px`, async ({ page }) => {
    const project = "atlas-docs";
    const speed = await simSpeed();
    try {
      await simSpeed(1);
      await simStage(project, "merge_human");
      const live = (await simLive()).find((j) => j.project === project);
      expect(live, "the staged line must be running").toBeDefined();
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const card = page.getByRole("region", { name: "Production lines" }).locator(`[aria-label^="#${live!.issue} "]`).first();
      await expect(card).toBeVisible();
      const title = card.locator("p").first();
      const box = (await title.boundingBox())!;
      // A legible measure: wide enough for words, not one or two characters a line.
      expect(box.width).toBeGreaterThanOrEqual(150);
      // The title is not cut off: its text fits the box it is drawn in.
      expect(await title.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
      await expect(card).toHaveAttribute("aria-label", /(held|at) \S/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    } finally {
      await simSpeed(speed);
    }
  });
}

// BeeverForge/beeverforge-panel#29. The merge gate offers a way to inspect the pull request beside
// Merge, by keyboard, and says what it cannot open rather than linking something broken.
test.describe("the pull request from the merge gate", () => {
  const project = "atlas-docs";
  test.beforeEach(async () => {
    const speed = await simSpeed();
    await simSpeed(20);
    try {
      await simStage(project, "merge_human");
      await expect.poll(async () => (await simLive()).find((job) => job.project === project)?.state, { timeout: 30_000 }).toBe("awaiting_your_merge");
    } finally {
      await simSpeed(speed);
    }
  });

  const column = (page: import("@playwright/test").Page) => page.getByRole("complementary", { name: "Needs you" });

  test("opens from the ask without merging", async ({ page, context }) => {
    await page.goto("/");
    const ask = column(page).getByRole("listitem").filter({ hasText: project });
    const link = ask.getByRole("link", { name: /Open the pull request/ });
    await expect(link).toBeVisible();
    await expect(ask.getByRole("button", { name: "Merge" })).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^https?:\/\//);
    await link.focus();
    await expect(link).toBeFocused();
    const opened = context.waitForEvent("page");
    await page.keyboard.press("Enter");
    await (await opened).close();
    await expect(ask.getByRole("button", { name: "Merge" })).toBeVisible();
  });

  test("says what it cannot open when the reference cannot be read", async ({ page }) => {
    await page.route("**/api/v1/inbox", async (route) => {
      const items = (await (await route.fetch()).json()) as { project?: string; pr_url?: string }[];
      await route.fulfill({ json: items.map((it) => (it.project === project ? { ...it, pr_url: "javascript:alert(1)" } : it)) });
    });
    await page.goto("/");
    const ask = column(page).getByRole("listitem").filter({ hasText: project });
    await expect(ask.getByText(/could not be read, so it cannot be opened from here/)).toBeVisible();
    await expect(ask.getByRole("link", { name: /Open the pull request/ })).toHaveCount(0);
  });
});
