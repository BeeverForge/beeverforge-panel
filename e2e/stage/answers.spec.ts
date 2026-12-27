// What a person can answer from Needs you, beyond the first answer of each gate: Merge is
// merge-gate.spec.ts's, a decision's answer decision.spec.ts's, Retry and Skip of a held card
// hold.spec.ts's, Stop stuck.spec.ts's and the production release release.spec.ts's.
import { type Locator, type Page } from "@playwright/test";
import { expect } from "../test";
import { seriousViolations } from "../a11y";
import { answered, askOf, inboxItem, journal, test, type InboxItem, type StagedCard } from "./stage";

const project = "quarry-api";

/** The card's ask, on a floor opened once the card has come to `state`. */
async function askAt(page: Page, card: StagedCard, state: string) {
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe(state);
  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  return ask;
}

test("a person can have a pull request reviewed again", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Read again ${Date.now()}`, outcome: "flags" });
  const ask = await askAt(page, card, "awaiting_your_merge");
  const { sent } = await answered(page, /^\/api\/act\/review$/, () => ask.getByRole("button", { name: "Re-review", exact: true }).click());
  expect(sent).toMatchObject({ params: { project, issue: card.issue } });
  // The change was read a second time, and the gate is the person's again with a verdict beside it.
  await expect.poll(async () => (await journal(request, card)).filter((e) => e.kind === "review").length, { timeout: 60_000 }).toBe(2);
  await expect.poll(async () => (await inboxItem(request, card))?.review?.word, { timeout: 60_000 }).toBe("Review approved it, with flags");
  // The scripted review takes about a second, and the engine's stream looks every two. When it saw
  // nothing move, the page asks again 20 s after the answer (features/answer/useAnswer.ts).
  await expect(ask.getByRole("button", { name: "Merge", exact: true })).toBeVisible({ timeout: 30_000 });
});

test("a person can send a pull request back with what should change", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Adjusted ${Date.now()}`, outcome: "delivers" });
  const ask = await askAt(page, card, "awaiting_your_merge");
  const instruction = "Add coverage for the empty result.";
  const { sent } = await answered(page, /^\/api\/act\/adjust$/, async () => {
    await ask.getByRole("button", { name: "Adjust…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("What should change").fill(instruction);
    await dialog.getByRole("button", { name: "Send back" }).click();
  });
  expect(sent).toMatchObject({ params: { project, issue: card.issue, instruction } });
  // The pass pushes to the same pull request, and the gate asks again.
  await expect.poll(async () => (await journal(request, card)).filter((e) => e.kind === "pr").length, { timeout: 60_000 }).toBe(2);
  await expect.poll(async () => (await inboxItem(request, card))?.kind, { timeout: 60_000 }).toBe("merge");
});

// BeeverForge/beeverforge-panel#407. A stop with its pull request open is not the merge gate, and its
// job says on its own row whether it can be sent back from there. The forge refuses this merge: the
// base gained the same file while the card was built (`collides`).
test("a person can send a job back from a stop that hears it: one pass on the same pull request, and one fewer left", async ({ page, request, stage }) => {
  test.setTimeout(240_000);
  const card = await stage({ project, title: `Refused by the forge ${Date.now()}`, outcome: "collides" });
  const parked = async () => {
    const { jobs } = (await (await request.get("/api/v1/temporal/jobs")).json()) as { jobs: { project: string; issue: string; state: string; action?: { hears_adjust?: boolean; adjusts_left?: number; pr_url?: string } }[] | null };
    return jobs?.find((j) => j.project === project && j.issue === card.issue)?.action;
  };
  const ask = await askAt(page, card, "awaiting_your_merge");
  const merge = () => answered(page, /^\/api\/act\/merge$/, () => ask.getByRole("button", { name: "Merge", exact: true }).click());
  await merge();
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
  const before = (await parked())!;
  expect(before.hears_adjust, "the core says this stop hears an adjustment").toBe(true);
  expect(before.pr_url).toBeTruthy();
  const passes = async () => (await journal(request, card)).filter((e) => e.kind === "pr").length;
  expect(await passes()).toBe(1);

  const instruction = "Keep the line that is on the base too.";
  const { sent } = await answered(page, /^\/api\/act\/adjust$/, async () => {
    await expect(ask.getByRole("button", { name: "Retry from the top" })).toBeVisible();
    await ask.getByRole("button", { name: "Adjust…" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`${before.adjusts_left} passes left.`);
    await dialog.getByLabel("What should change").fill(instruction);
    await dialog.getByRole("button", { name: "Send back" }).click();
  });
  expect(sent).toMatchObject({ params: { project, issue: card.issue, instruction } });

  // One pass, pushed to the pull request that was open, and the gate is the person's again.
  await expect.poll(passes, { timeout: 60_000 }).toBe(2);
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  // The base is as it was, so the forge refuses again, and the stop says what is left.
  await expect(ask.getByRole("button", { name: "Merge", exact: true })).toBeVisible({ timeout: 30_000 });
  await merge();
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
  expect(await parked()).toMatchObject({ hears_adjust: true, pr_url: before.pr_url, adjusts_left: before.adjusts_left! - 1 });
  expect(await passes()).toBe(2);
});

test("a person can discard a pull request", async ({ page, stage }) => {
  const card = await stage({ project, title: `Discarded ${Date.now()}`, outcome: "delivers" });
  const ask = await askAt(page, card, "awaiting_your_merge");
  const { sent } = await answered(page, /^\/api\/act\/discard$/, async () => {
    await ask.getByRole("button", { name: "Discard" }).click();
    await ask.getByRole("button", { name: "Close the PR unmerged" }).click();
  });
  expect(sent).toMatchObject({ params: { project, issue: card.issue } });
  await expect(ask).toHaveCount(0);
});

// THE ONE ANSWER THE STAGE CANNOT GIVE. The core offers it only where the forge lists a pull
// request's review comments, and the stage's local forge keeps none. So the option is added to what
// the core's inbox says of a real gate, with the core's own label and sentence for it, and the
// answer is given here: what is held is that the panel offers it, sends it and says what came back.
test("a person can send the reviewers' comments back, where the server offers it", async ({ page, stage }) => {
  const card = await stage({ project, title: `Comments ${Date.now()}`, outcome: "delivers" });
  const address = { key: "address", label: "Address comments", consequence: "one more agent pass on the SAME branch and PR, against the review comments people left on it that still stand" };
  await page.route("**/api/v1/inbox", async (route) => {
    const response = await route.fetch();
    const items = (await response.json()) as InboxItem[];
    await route.fulfill({ response, json: items.map((item) => (item.project === project && item.issue === card.issue ? { ...item, options: [...(item.options ?? []), address] } : item)) });
  });
  await page.route("**/api/act/address", (route) => route.fulfill({ json: { ok: true, message: `the comments on #${card.issue} go back to the agent`, code: "", data: {} } }));
  const ask = await askAt(page, card, "awaiting_your_merge");
  const { sent } = await answered(page, /^\/api\/act\/address$/, () => ask.getByRole("button", { name: "Address comments", exact: true }).click());
  expect(sent).toMatchObject({ params: { project, issue: card.issue } });
});

test("a person can skip a decision", async ({ page, stage }) => {
  const card = await stage({ project, title: `Decision, skipped ${Date.now()}`, outcome: "decides" });
  const ask = await askAt(page, card, "blocked");
  const { sent } = await answered(page, new RegExp(`^/api/temporal/act/${project}/${card.issue}$`), async () => {
    await ask.getByRole("button", { name: "Skip", exact: true }).click();
    await ask.getByRole("button", { name: "Skip — free the floor" }).click();
  });
  expect(sent).toMatchObject({ action: "skip" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("skipped");
});

// BeeverForge/beeverforge-panel#77. A parked decision is answered on what the server sent about it:
// the context, what each option does and the tech lead's take, read on the ask with no hover. What
// is expected is read from the server's own inbox, not restated here.
type SentDecision = NonNullable<InboxItem["decision"]>;

/** The decision the inbox gives for the card, once the tech lead's take is on it. */
async function decisionWithTake(page: Page, card: StagedCard): Promise<SentDecision> {
  let sent: SentDecision | undefined;
  await expect
    .poll(async () => {
      sent = (await inboxItem(page.request, card))?.decision;
      return Boolean(sent?.advice);
    }, { timeout: 60_000, message: "the tech lead's take must reach the parked decision" })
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

for (const theme of ["dark", "light"] as const) {
  test(`a decision's context, what each answer does and the tech lead's take are on the ask, the take arriving without a reload, in the ${theme} theme`, async ({ page, stage }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Opened before the decision parks: everything about it, the take included, has to arrive live.
    await page.goto("/");
    await page.getByRole("region", { name: "Production lines" }).waitFor();
    const card = await stage({ project, title: `Decision ${theme} ${Date.now()}`, outcome: "decides" });
    const sent = await decisionWithTake(page, card);
    const item = askOf(page, card);
    await expectReadable(item, sent);
    await expectContextOpens(item, sent, (button) => button.click());
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test.describe("on a phone's touch screen", () => {
  test.use({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });

  test("a decision's facts open with a tap, in Needs you and on its strip", async ({ page, stage }) => {
    // Two lines ask. The one the server's sentence names as the oldest is drawn as the full plate,
    // and the other as a strip, which is the one looked at here, whichever of the two it is.
    const asking: StagedCard[] = [];
    for (const line of [project, "harbour-ledger"]) {
      const asks = await stage({ project: line, title: `Decision by phone ${Date.now()}`, outcome: "decides" });
      await decisionWithTake(page, asks);
      asking.push(asks);
    }
    await page.goto("/");
    const sentence = page.getByRole("heading", { level: 1, name: /the oldest is / });
    await expect(sentence).toBeVisible();
    const [, line, issue] = /the oldest is (\S+) #(\d+)/.exec((await sentence.textContent())!)!;
    const card = asking.find((asks) => asks.project !== line || asks.issue !== issue)!;
    const sent = await decisionWithTake(page, card);
    const item = askOf(page, card);
    await expectReadable(item, sent);
    await expectContextOpens(item, sent, (button) => button.tap());

    const strip = page.getByRole("region", { name: "Production lines" }).getByRole("article", { name: new RegExp(`^#${card.issue} needs you: `) });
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
