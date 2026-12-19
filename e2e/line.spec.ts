import { type Locator } from "@playwright/test";
import { expect, test } from "./test";
import { seriousViolations } from "./a11y";
import { simLive, simSpeed, simStage } from "./sim";

// A line waiting at its merge gate after the review rejected it. The review's warn line is coral on
// the ask's alarm wash, where the first coral held 4.42:1. The state is staged, so it is measured on
// every run, not only when the simulator happens to draw a rejection.
const PROJECT = "atlas-docs";

test.describe("a line at its merge gate after the review rejected it", () => {
  test.beforeAll(async () => {
    const speed = await simSpeed();
    await simSpeed(20);
    try {
      await simStage(PROJECT, "merge_rejected");
      await expect
        .poll(async () => (await simLive()).find((j) => j.project === PROJECT)?.state, { timeout: 30_000 })
        .toBe("awaiting_your_merge");
    } finally {
      await simSpeed(speed);
    }
  });

  // BeeverForge/beeverforge-panel#72. Its pull request, opened at the address the job names: the
  // review the forge recorded, in the core's shape, and every part with its own heading.
  test("its pull request shows the review the forge recorded, and each part on its own", async ({ page }) => {
    // The line's history is in the list too: the job waiting at the gate is the one staged.
    const jobs = (await (await page.request.get("/api/v1/temporal/jobs")).json()) as { jobs: { project: string; state?: string; action?: { pr_url?: string } | null }[] };
    const address = jobs.jobs.find((j) => j.project === PROJECT && j.state === "awaiting_your_merge")?.action?.pr_url;
    expect(address, "the staged merge gate names its pull request").toBeTruthy();
    await page.goto(address!);
    const drawer = page.getByRole("dialog", { name: /^Pull request #\d+$/ });
    for (const name of ["Description", "Reviews", "The change"]) await expect(drawer.getByRole("heading", { name })).toBeVisible();
    const review = drawer.getByRole("heading", { name: "Reviews" }).locator("xpath=..").getByRole("listitem");
    await expect(review.locator("b")).toHaveText("request changes");
    await expect(review.locator("time")).toHaveAttribute("datetime", /.+/);
    expect(await seriousViolations(page)).toEqual([]);
  });

  for (const theme of ["dark", "light"] as const) {
    test(`has no serious accessibility violation in the ${theme} theme`, async ({ page }) => {
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await page.goto(`/p/${PROJECT}`);
      await expect(page.locator('[data-level="warn"]', { hasText: "the review rejected it" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    // BeeverForge/beeverforge-panel#69. The colours are the ones the browser computes, in each theme.
    test(`its run's details score the review out of 100, and draw critical as red as high in the ${theme} theme`, async ({ page }) => {
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await page.goto(`/p/${PROJECT}`);
      await page.getByRole("button", { name: "Run details" }).click();
      const drawer = page.getByRole("dialog");
      const heading = drawer.getByRole("heading", { name: /^Review — rejected · score \d+\/100$/ });
      await expect(heading).toBeVisible();
      const review = heading.locator("xpath=..");
      await expect(review.locator('li[data-sev="critical"] code')).toHaveText("src/export/writer.py:88");
      expect(await severityColours(review)).toMatchObject({ same: true, apart: true });

      // The run's log, at its newest lines, where the review is.
      const log = drawer.getByRole("log");
      await log.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await expect(log.locator('li[data-sev="critical"]')).toBeVisible();
      await expect(log.locator('li[data-sev="critical"] code')).toHaveText(/src\/export\/writer\.py:88/);
      expect(await severityColours(log)).toMatchObject({ same: true, apart: true });
    });
  }

  // BeeverForge/beeverforge-panel#92. The run waiting at its gate has a pull request, so its details
  // offer the preview: started there, it says who started it, the images it runs and where its logs
  // are, and the change's own shape is run only once the digest the simulator read is confirmed.
  test("its run's details offer its preview, and run the change's own shape once its digest is confirmed", async ({ page }) => {
    await page.goto(`/p/${PROJECT}`);
    await page.getByRole("button", { name: "Run details" }).click();
    const preview = page.getByRole("dialog").getByRole("region", { name: "Preview" });
    await preview.getByRole("button", { name: /^(Start a preview|Start it again)$/ }).click();
    await expect(preview.getByText("Started by you")).toBeVisible();
    await expect(preview.getByRole("link", { name: "Try it" })).toBeVisible({ timeout: 25_000 });
    await expect(preview.getByText("Images")).toBeVisible();
    await expect(preview.getByText(/^Its logs are kept in/)).toBeVisible();

    const base = preview.getByText(/^Shape: the base's, though this change edits it/);
    await expect(base).toBeVisible();
    const digest = (await base.locator("code").textContent()) ?? "";
    expect(digest).toMatch(/^[0-9a-f]{12}$/);
    await preview.getByRole("button", { name: "Run this change's own shape" }).click();
    const confirm = page.getByRole("dialog", { name: "Run this change's own shape?" });
    await expect(confirm).toContainText(`at shape ${digest}`);
    expect(await seriousViolations(page)).toEqual([]);
    await confirm.getByRole("button", { name: `Run shape ${digest}` }).click();
    await expect(confirm).toBeHidden();
    await expect(preview.getByText(/^Shape: this change's own/)).toContainText(digest);
    await expect(preview.getByRole("button", { name: "Run this change's own shape" })).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);
    await preview.getByRole("button", { name: "Take it down" }).click();
  });
});

/** Whether `critical` and `high` are drawn in one colour, and `medium` in another. */
async function severityColours(where: Locator) {
  const colour = (severity: string) => where.locator(`li[data-sev="${severity}"] b`).first().evaluate((b) => getComputedStyle(b).color);
  const [critical, high, medium] = await Promise.all([colour("critical"), colour("high"), colour("medium")]);
  return { critical, high, medium, same: critical === high, apart: critical !== medium };
}
