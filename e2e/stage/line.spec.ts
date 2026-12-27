import { type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type { MayRead, PreviewRead } from "../../src/api/types";
import { seriousViolations } from "../a11y";
import { type BoardRead, prRead } from "../board-routes";
import { expect } from "../test";
import { type Finding, inboxItem, journal, stagedForAll, test } from "./stage";

// A line waiting at its merge gate after the review rejected it. The review's warn line is coral on
// the ask's alarm wash, where the first coral held 4.42:1. The card asks for the outcome `rejects`,
// so the state is measured on every run.
const PROJECT = "atlas-docs";

test.describe("a line at its merge gate after the review rejected it", () => {
  const card = stagedForAll({ project: PROJECT, title: `Rejected at the gate ${Date.now()}`, outcome: "rejects" }, "awaiting_your_merge");

  // BeeverForge/beeverforge-panel#72. Its pull request, opened at the address the job names: the
  // review the forge recorded, in the core's shape, and every part with its own heading.
  test("its pull request shows the review the forge recorded, and each part on its own", async ({ page }) => {
    const { jobs } = (await (await page.request.get("/api/v1/temporal/jobs")).json()) as { jobs: { project: string; issue: string; action?: { pr_url?: string } | null }[] };
    const named = jobs.find((j) => j.project === PROJECT && j.issue === card().issue)?.action?.pr_url;
    expect(named, "the staged merge gate names its pull request").toBeTruthy();
    // The core names it at its own address, where the stage's panel is not: the path is the panel's.
    const address = new URL(named!).pathname;
    const read = page.waitForResponse((r) => prRead(PROJECT, address.split("/").at(-1)!)(new URL(r.url())));
    await page.goto(address);
    const recorded = ((await (await read).json()) as BoardRead).pr!.events as { event: string; body: string; at: string }[];
    expect(recorded.map((e) => e.body).join("\n"), "the forge recorded the rejection").toMatch(/rejected/);

    const drawer = page.getByRole("dialog", { name: /^Pull request #\d+$/ });
    for (const name of ["Description", "Reviews", "The change"]) await expect(drawer.getByRole("heading", { name })).toBeVisible();
    // The core's description names the card's address, so the check below measures a link inside a text (#518).
    await expect(drawer.getByRole("heading", { name: "Description" }).locator("xpath=..").getByRole("link").first()).toBeVisible();
    const reviews = drawer.getByRole("heading", { name: "Reviews" }).locator("xpath=..").locator("ol > li");
    // The verdict is the forge's own word. The stage's review is advisory: the core records it as a comment.
    await expect(reviews.locator("b")).toHaveText(recorded.map((e) => e.event.replaceAll("-", " ")));
    await expect(reviews.last()).toContainText("rejected");
    await expect(reviews.last().locator("time")).toHaveAttribute("datetime", recorded.at(-1)!.at);
    expect(await seriousViolations(page)).toEqual([]);
  });

  for (const theme of ["dark", "light"] as const) {
    test(`has no serious accessibility violation in the ${theme} theme`, async ({ page, request }) => {
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await page.goto(`/p/${PROJECT}`);
      const { word, clause } = await verdict(request);
      await expect(page.locator('[data-level="warn"]', { hasText: word }).filter({ hasText: clause })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });

    // BeeverForge/beeverforge-panel#69. The colours are the ones the browser computes, in each theme.
    test(`its run's details score the review out of 100, and draw critical as red as high in the ${theme} theme`, async ({ page, request }) => {
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      const place = await criticalPlaces(request);
      await page.goto(`/p/${PROJECT}`);
      await page.getByRole("button", { name: "Run details" }).click();
      const drawer = page.getByRole("dialog");
      const heading = drawer.getByRole("heading", { name: /^Review — rejected · score \d+\/100$/ });
      await expect(heading).toBeVisible();
      const review = heading.locator("xpath=..");
      await expect(review.locator('li[data-sev="critical"] code')).toHaveText(place.details);
      expect(await severityColours(review)).toMatchObject({ same: true, apart: true });

      // The run's log, at its newest lines, where the review is. The core asks for a repair and
      // reviews again, so the log holds two: the last one is the review that stands.
      const log = drawer.getByRole("log");
      await log.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      const critical = log.locator('li[data-sev="critical"]').last();
      await expect(critical).toBeVisible();
      await expect(critical.locator("code")).toContainText(place.log);
      expect(await severityColours(log)).toMatchObject({ same: true, apart: true });
    });
  }

  // BeeverForge/beeverforge-panel#92. The run waiting at its gate has a pull request, so its details
  // offer the preview: started there, it says who started it, the images it runs and where its logs
  // are, and the change's own shape is run only once the digest the server read is confirmed.
  test("its run's details offer its preview, and run the change's own shape once its digest is confirmed", async ({ page }) => {
    const asked = await withPreviews(page, card().issue);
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
    expect(asked, "nothing ran the change's own shape before it was confirmed").toEqual(["start"]);
    await confirm.getByRole("button", { name: `Run shape ${digest}` }).click();
    await expect(confirm).toBeHidden();
    await expect(preview.getByText(/^Shape: this change's own/)).toContainText(digest);
    await expect(preview.getByRole("button", { name: "Run this change's own shape" })).toHaveCount(0);
    expect(await seriousViolations(page)).toEqual([]);
    await preview.getByRole("button", { name: "Take it down" }).click();
    await expect.poll(() => asked).toEqual(["start", "own_shape", "stop"]);
  });

  /** The review as the core words it on the ask. */
  async function verdict(request: APIRequestContext) {
    const { review } = (await inboxItem(request, card()))!;
    expect(review, "the core says the review rejected the change").toMatchObject({ level: "warn", stance: "rejected" });
    return review as { word: string; clause: string };
  }

  /** Where the review that stands put its critical finding. The core sends the file and its line in the
   *  run's journal, and the file alone in the details of a run that waits (`review/verdict.py`). */
  async function criticalPlaces(request: APIRequestContext) {
    const { review } = (await (await request.get(`/api/v1/jobs/${PROJECT}/${card().issue}/detail`)).json()) as { review: { findings: Finding[] } };
    const logged = (await journal(request, card())).filter((line) => line.kind === "review").at(-1)?.data?.detail;
    const [details, log] = [review.findings, logged ?? []].map((findings) => findings.find((f) => f.severity === "critical"));
    expect(details?.file, "the details have a critical finding with its file").toBeTruthy();
    expect(log?.line, "the journal has it with its line").toBeTruthy();
    return { details: details!.line ? `${details!.file}:${details!.line}` : details!.file!, log: `${log!.file}:${log!.line}` };
  }
});

/** THE STAGE RUNS NO PREVIEW: one needs Docker, and its core answers that the deployment names no
 *  runtime for them. So the test answers the card's preview, on top of what the core sends and in the
 *  shape the contract gives it (the core's `api/app.py::preview_link`). A preview asked for is starting
 *  on the first read after it and up on the next. Returns what the page asked for, in order.
 *
 *  A change's own shape is a product admin's to allow, which the stage's administrator is not: the core
 *  says so in `can_allow_shape` and in `/api/v1/may` by the one rule, so the test answers both. */
async function withPreviews(page: Page, issue: string) {
  await page.route(`**/api/v1/may?project=${PROJECT}`, async (route) => {
    const response = await route.fetch();
    const may = (await response.json()) as MayRead;
    await route.fulfill({ response, json: { ...may, actions: { ...may.actions, preview_own_shape: { allowed: true } } } });
  });
  const asked: string[] = [];
  let shape: "base" | "change" = "base";
  let now: Partial<PreviewRead> = { state: "", live: false, can_start: true, why: "", headline: "No preview of this change is running", starting: "Building the change and starting its services" };
  const started = { can_start: false, why: "", who: "started by you", started_by: "you" };
  await page.route(`**/api/v1/preview/${PROJECT}/${issue}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as PreviewRead), ...now } });
    if (now.state !== "starting") return;
    now = {
      ...started,
      state: "live",
      live: true,
      headline: "The change is running",
      started_at: now.started_at,
      expires_at: now.started_at! + 14_400,
      services: [{ name: "web", url: "https://preview.invalid/try", health: "healthy", from_change: true }],
      images: { web: "atlas-docs-web:change" },
      log_dir: `~/.beeverforge/previews/${PROJECT}/${issue}/logs`,
      own_shape: "4f1d0c2ab97e",
      shape_from: shape,
      can_allow_shape: shape === "base",
    };
  });
  await page.route(`**/api/preview/${PROJECT}/${issue}/*`, async (route) => {
    const verb = new URL(route.request().url()).pathname.split("/").at(-1)!;
    asked.push(verb);
    if (verb === "own_shape") shape = "change";
    now =
      verb === "stop"
        ? { state: "ended", live: false, can_start: true, why: "taken down", headline: "The preview was taken down" }
        : { ...started, state: "starting", live: false, headline: "Building the change and starting its services", started_at: Math.floor(Date.now() / 1000) + asked.length };
    await route.fulfill({ json: { ok: true, message: `the preview was asked for: ${verb}`, code: "", data: {}, state: now.state } });
  });
  return asked;
}

/** Whether `critical` and `high` are drawn in one colour, and `medium` in another. */
async function severityColours(where: Locator) {
  const colour = (severity: string) => where.locator(`li[data-sev="${severity}"] b`).first().evaluate((b) => getComputedStyle(b).color);
  const [critical, high, medium] = await Promise.all([colour("critical"), colour("high"), colour("medium")]);
  return { critical, high, medium, same: critical === high, apart: critical !== medium };
}
