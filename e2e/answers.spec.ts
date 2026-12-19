import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./test";
import { seriousViolations } from "./a11y";
import { simLive, simSpeed, simStage } from "./sim";

const project = "quarry-api";

async function pickup(enabled: boolean) {
  const sim = process.env.SIM_URL ?? "http://127.0.0.1:8790";
  const response = await fetch(`${sim}/api/projects/${project}/enabled`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  if (!response.ok) throw new Error(`could not ${enabled ? "enable" : "disable"} pickup: ${response.status}`);
}

test.beforeAll(async () => {
  await pickup(false);
});

test.afterAll(async () => {
  await pickup(true);
});

async function stage(outcome: string, state: string, on = project) {
  const speed = await simSpeed();
  await simSpeed(20);
  try {
    await simStage(on, outcome);
    await expect.poll(async () => (await simLive()).find((job) => job.project === on)?.state, { timeout: 30_000 }).toBe(state);
  } finally {
    await simSpeed(speed);
  }
}

async function itemFor(page: Page) {
  await page.goto("/");
  const item = page.getByRole("complementary", { name: "Needs you" }).locator("li").filter({ has: page.getByRole("link", { name: new RegExp(`^${project} #`) }) });
  await expect(item).toBeVisible();
  return item;
}

// `shows` is the panel's own words, for a route that answers no sentence: the production approval
// answers `{ok, signaled}`.
async function answer(page: Page, path: RegExp, click: () => Promise<void>, expected: Record<string, unknown>, shows?: string) {
  const responsePromise = page.waitForResponse((response) => response.request().method() === "POST" && path.test(new URL(response.url()).pathname));
  await click();
  const response = await responsePromise;
  expect(response.ok()).toBeTruthy();
  expect(response.request().postDataJSON()).toMatchObject(expected);
  const result = await response.json() as { message?: string; ok?: boolean };
  expect(result.ok).not.toBe(false);
  if (!shows) expect(result.message).toBeTruthy();
  await expect(page.getByRole("region", { name: "Notifications" })).toContainText(shows ?? result.message!);
}

const gateCases: { name: string; button: string; action: string; outcome?: string; click?: (page: Page, item: Locator) => Promise<void> }[] = [
  { name: "merge", button: "Merge", action: "merge" },
  { name: "re-review", button: "Re-review", action: "review" },
  { name: "address comments on", button: "Address comments", action: "address", outcome: "merge_comments" },
  {
    name: "adjust", button: "Adjust…", action: "adjust",
    click: async (page, item) => {
      await item.getByRole("button", { name: "Adjust…" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("What should change").fill("Add coverage for the empty result.");
      await dialog.getByRole("button", { name: "Send back" }).click();
    },
  },
  {
    name: "discard", button: "Discard", action: "discard",
    click: async (_page, item) => {
      await item.getByRole("button", { name: "Discard" }).click();
      await item.getByRole("button", { name: "Close the PR unmerged" }).click();
    },
  },
];

for (const c of gateCases) {
  test(`a person can ${c.name} a pull request`, async ({ page }) => {
    await stage(c.outcome ?? "merge_human", "awaiting_your_merge");
    const item = await itemFor(page);
    const params = { project, ...(c.action === "adjust" ? { instruction: "Add coverage for the empty result." } : {}) };
    await answer(page, new RegExp(`/api/act/${c.action}$`), () => c.click ? c.click(page, item) : item.getByRole("button", { name: c.button, exact: true }).click(), { params });
  });
}

test("a person can answer a decision", async ({ page }) => {
  await stage("decision", "on_hold");
  const item = await itemFor(page);
  const choice = item.getByRole("button").filter({ hasText: / · / }).first();
  const key = (await choice.textContent())!.split(" · ")[0];
  await answer(page, /\/api\/temporal\/act\//, () => choice.click(), { action: "resume", choice: key });
});

// BeeverForge/beeverforge-panel#77. A parked decision is answered on what the server sent about it:
// the context, what each option does and the tech lead's take, read on the ask with no hover. What
// is expected is read from the server's own inbox, not restated here.
interface SentDecision {
  context?: string;
  options?: { key: string; label: string; consequence?: string }[];
  advice?: { summary?: string; recommend?: string; rationale?: string; watch_outs?: string } | null;
}

/** The decision the inbox gives for the staged line, once the tech lead's take is on it. */
async function decisionWithTake(page: Page): Promise<SentDecision> {
  let sent: SentDecision | undefined;
  await expect
    .poll(async () => {
      const items = (await (await page.request.get("/api/v1/inbox")).json()) as { project?: string; decision?: SentDecision }[];
      sent = items.find((it) => it.project === project)?.decision;
      return Boolean(sent?.advice);
    }, { timeout: 30_000, message: "the tech lead's take must reach the parked decision" })
    .toBe(true);
  return sent!;
}

/** Every option's consequence is printed in `scope`, and the take is drawn part by part. */
async function expectReadable(scope: Locator, sent: SentDecision) {
  for (const o of sent.options ?? []) if (o.consequence) await expect(scope.getByText(o.consequence, { exact: true })).toBeVisible();
  const take = scope.getByRole("group", { name: "The tech lead's take" });
  const a = sent.advice!;
  const rec = sent.options?.find((o) => o.key.toLowerCase() === a.recommend?.toLowerCase());
  if (a.summary) await expect(take).toContainText(a.summary);
  if (a.recommend) await expect(take).toContainText(`Recommends ${rec ? `${rec.key} · ${rec.label}` : a.recommend}`);
  if (a.rationale) await expect(take).toContainText(a.rationale);
  if (a.watch_outs) await expect(take).toContainText(`Watch out: ${a.watch_outs}`);
}

/** The end of a context the panel folds is hidden until the person asks for it. */
async function expectContextOpens(scope: Locator, sent: SentDecision, press: (button: Locator) => Promise<void>) {
  const tail = sent.context!.trim().split(/\s+/).slice(-5).join(" ");
  const context = scope.locator("[data-context]");
  await expect(context).not.toContainText(tail);
  await press(scope.getByRole("button", { name: "Show the whole context" }));
  await expect(context).toContainText(tail);
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const needsItem = (page: Page) => page.getByRole("complementary", { name: "Needs you" }).locator("li").filter({ has: page.getByRole("link", { name: new RegExp(`^${project} #`) }) });

for (const theme of ["dark", "light"] as const) {
  test(`a decision's context, what each answer does and the tech lead's take are on the ask, the take arriving without a reload, in the ${theme} theme`, async ({ page }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Opened before the decision parks: everything about it, the take included, has to arrive live.
    await page.goto("/");
    await page.getByRole("region", { name: "Production lines" }).waitFor();
    await stage("decision", "on_hold");
    const sent = await decisionWithTake(page);
    const item = needsItem(page);
    await expectReadable(item, sent);
    await expectContextOpens(item, sent, (button) => button.click());
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test.describe("on a phone's touch screen", () => {
  test.use({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });

  test("a decision's facts open with a tap, in Needs you and on its strip", async ({ page }) => {
    // Another line's ask first, so this one is not the oldest and is drawn as a strip.
    await stage("merge_human", "awaiting_your_merge", "harbour-ledger");
    await stage("decision", "on_hold");
    const issue = (await simLive()).find((job) => job.project === project)!.issue;
    await page.goto("/");
    const sent = await decisionWithTake(page);
    const item = needsItem(page);
    await expectReadable(item, sent);
    await expectContextOpens(item, sent, (button) => button.tap());

    const strip = page.getByRole("region", { name: "Production lines" }).getByRole("article", { name: new RegExp(`^#${issue} needs you: `) });
    await expect(strip).toBeVisible();
    const consequences = (sent.options ?? []).filter((o) => o.consequence);
    await expect(strip.getByText(consequences[0]!.consequence!, { exact: true })).toBeHidden();
    await strip.getByText("Why it asks, and what each answer does").tap();
    for (const o of consequences) await expect(strip.getByText(o.consequence!, { exact: true })).toBeVisible();
    await expect(strip.getByRole("group", { name: "The tech lead's take" })).toBeVisible();
    await noSidewaysScroll(page);
    // The cabinet clips what overflows it, so the page does not scroll and an answer past its edge
    // is simply gone. Every answer on the strip ends inside the cabinet, where a tap reaches it.
    const cabinet = (await page.getByRole("region", { name: "Production lines" }).boundingBox())!;
    const answers = await strip.getByRole("button").filter({ hasText: / · |^Skip$/ }).all();
    expect(answers.length, "the strip's options and Skip").toBe((sent.options?.length ?? 0) + 1);
    for (const answer of answers) {
      const box = (await answer.boundingBox())!;
      expect(box.x + box.width, `"${await answer.textContent()}" ends inside the cabinet`).toBeLessThanOrEqual(cabinet.x + cabinet.width + 0.5);
    }
  });
});

test("a person can retry a held card", async ({ page }) => {
  await stage("fail_hold", "on_hold");
  const item = await itemFor(page);
  await answer(page, /\/api\/temporal\/act\//, () => item.getByRole("button", { name: "Retry from the top" }).click(), { action: "resume" });
});

test("a person can skip a decision", async ({ page }) => {
  await stage("decision", "on_hold");
  const item = await itemFor(page);
  await answer(page, /\/api\/temporal\/act\//, async () => {
    await item.getByRole("button", { name: "Skip", exact: true }).click();
    await item.getByRole("button", { name: "Skip — free the floor" }).click();
  }, { action: "skip" });
});

test("a person can stop a wedged job", async ({ page }) => {
  await stage("wedged", "running");
  const item = await itemFor(page);
  await answer(page, /\/api\/act\/stop$/, async () => {
    await item.getByRole("button", { name: "Stop…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Why (written on the card, optional)").fill("The job is stuck.");
    await dialog.getByRole("button", { name: "Stop the job" }).click();
  }, { params: { project, reason: "The job is stuck." } });
});

test("a person can approve a production release", async ({ page }) => {
  await stage("prod_approval", "awaiting_prod_approval");
  const item = await itemFor(page);
  await answer(page, /\/api\/temporal\/approve\//, async () => {
    await item.getByRole("button", { name: "Review and release…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Version to release").fill("1.2.3");
    await dialog.getByLabel("Approver login").fill("operator");
    await dialog.getByLabel("Password").fill("test-password");
    await dialog.getByRole("button", { name: "Release 1.2.3" }).click();
  }, { approver: "operator", password: "test-password", version: "1.2.3" }, "Releasing 1.2.3");
});
