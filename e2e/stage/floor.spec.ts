import { type Locator, type Page } from "@playwright/test";
import { expect } from "../test";
import { seriousViolations } from "../a11y";
import { LONG_TITLE } from "../../stage/world/world";
import { askOf, inboxItem, test, type InboxItem, type Stage } from "./stage";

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

// The card is parked on a decision while the page opens, so where it stands holds still until the
// answer. That is given to the core and not pressed here: the page learns of the move from the core.
test("a card moves to its next station without a reload", async ({ page, request, stage }) => {
  const project = "atlas-docs";
  const words = (await (await request.get("/api/v1/vocabulary")).json()) as { stations: { key: string; label: string }[]; states: { key: string; station: string | null }[] };
  const gate = words.stations.find(({ key }) => key === words.states.find((state) => state.key === "awaiting_your_merge")!.station)!.label;
  const card = await stage({ project, title: `Moves on ${Date.now()}`, outcome: "decides" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("blocked");
  await page.goto("/");
  const row = page.getByRole("region", { name: "Production lines" }).getByRole("link", { name: project, exact: true }).locator("..");
  const where = row.getByText(new RegExp(`^#${card.issue} at `));
  await expect(where).toBeVisible();
  const before = await where.textContent();
  const choice = (await inboxItem(request, card))!.decision!.options![0]!.key;
  const answer = await request.post(`/api/temporal/act/${project}/${card.issue}`, { data: { action: "resume", choice } });
  expect(answer.ok(), await answer.text()).toBe(true);
  await expect(where).not.toHaveText(before ?? "", { timeout: 45_000 });
  // And on to the station the server gives a card that waits for a merge.
  await expect(where).toHaveText(`#${card.issue} at ${gate}`, { timeout: 45_000 });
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
    // The read of the floor's sentence is held first: the page has to fit while it waits, too (#514).
    let answer = () => {};
    const held = new Promise<void>((done) => (answer = done));
    await page.route("**/api/v1/floor", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/");
    await page.getByRole("region", { name: "Production lines" }).waitFor();
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const sentence = page.getByRole("region", { name: "The floor" }).getByRole("heading", { level: 1 });
    await expect(sentence).toHaveCount(0);
    expect(await overflow(), "while the floor's sentence is read").toBeLessThanOrEqual(0);
    answer();
    await expect(sentence).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}

// BeeverForge/beeverforge-panel#31. At an intermediate width a live card's title is read whole beside
// its station, not broken into fragments or cut off, and no width makes the page scroll sideways. The
// fold follows the cabinet's own width, so 1200 and 1300 (where the Needs-you column is back) count.
const LONG = LONG_TITLE;

/** The element holding `LONG` is drawn whole: nothing hidden by its own box or by the card around it. */
async function expectWhole(page: Page, scope: Locator) {
  const text = scope.getByText(LONG).first();
  await expect(text).toBeVisible();
  // Measured until it holds, not once: the page is still settling when the card first shows (the
  // Needs-you list arrives and pushes the cabinet down, and the card's layout animation follows it),
  // and a box mid-animation reads as cut off. A title that is really cut off never passes (#205).
  await expect(async () => {
    const fits = await text.evaluate((el) => {
      const r = el.getBoundingClientRect();
      let clipped = el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflow;
        if (o === "visible") continue;
        const pr = p.getBoundingClientRect();
        if (r.left < pr.left - 1 || r.right > pr.right + 1 || r.bottom > pr.bottom + 1 || r.top < pr.top - 1) clipped = true;
      }
      return { clipped, width: r.width, right: r.right };
    });
    expect(fits.clipped, "the title is cut off by its own box or a box around it").toBe(false);
    expect(fits.right).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(fits.width).toBeGreaterThanOrEqual(150);
  }).toPass({ timeout: 10_000 });
}

/** The live card itself, named `#N title, at|held Station`: a held line's plate or strip names the
 *  same number and title, so a looser match could find the ask instead of the card. */
function cardOf(cabinet: Locator, issue: string) {
  return cabinet.getByRole("article", { name: new RegExp(`^#${issue} ${LONG.slice(0, 30)}.*, (held|at) \\S`) });
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

for (const width of [930, 1100, 1200, 1300, 375]) {
  test(`a live card's long title reads whole beside its station at ${width}px`, async ({ page, stage }) => {
    const card = await stage({ project: "atlas-docs", title: LONG, outcome: "hangs" });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const live = cardOf(page.getByRole("region", { name: "Production lines" }), card.issue);
    await expect(live).toBeVisible();
    await expectWhole(page, live);
    await expect(live).toHaveAttribute("aria-label", /(held|at) \S/);
    await expect(live).toHaveAttribute("aria-label", new RegExp(LONG.slice(0, 30)));
    await noSidewaysScroll(page);
  });
}

// The ask a held line shows carries the card's title, whole, because its own card is folded away:
// the full plate for the ask the server lists first, a strip for each other one. Two lines are held on
// a card of the long title, so whichever the server lists first there is one of each. The widths ask
// nothing new of the lines, so they are held once and each width opens the floor afresh (#485).
test("a held line's plate, and another's strip, carry the whole title at every width", async ({ page, request, stage }) => {
  const held = [await stage({ project: "atlas-docs", title: LONG, outcome: "delivers" }), await stage({ project: "harbour-ledger", title: LONG, outcome: "delivers" })];
  for (const card of held) await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
  const asked = ((await (await request.get("/api/v1/inbox")).json()) as InboxItem[]).filter((item) => item.kind !== "rate_limit").map(({ project, issue }) => ({ project, issue }));
  expect(asked, "the two cards are all that asks").toHaveLength(2);
  expect(asked).toEqual(expect.arrayContaining(held.map(({ project, issue }) => ({ project, issue }))));
  const cabinet = page.getByRole("region", { name: "Production lines" });
  for (const width of [930, 1200, 1300, 375]) {
    for (const [ask, name, of] of [
      ["plate", "needs you first:", asked[0]!],
      ["strip", "needs you:", asked[1]!],
    ] as const) {
      await test.step(`the ${ask} at ${width}px`, async () => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        // Looked for in its own line's row: each line numbers its cards, and the two can have one number.
        const row = cabinet.locator(":scope > div").filter({ has: page.getByRole("link", { name: of.project, exact: true }) });
        const shown = row.getByRole("article", { name: new RegExp(`^#${of.issue} ${name} .*${LONG.slice(0, 30)}`) });
        await expect(shown).toBeVisible();
        await expectWhole(page, shown);
        await noSidewaysScroll(page);
      });
    }
  }
});

// Where the cabinet is wide enough not to fold, the grid is as it was: the stations' heads are drawn
// and a card's title keeps its three-line clamp. A card is a container of its own, so a fold queried
// from inside it must name the cabinet, or it would ask the card and fold every title.
test("a wide cabinet keeps its station heads and clamps a card's title at 1800px", async ({ page, stage }) => {
  const card = await stage({ project: "atlas-docs", title: LONG, outcome: "hangs" });
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto("/");
  const cabinet = page.getByRole("region", { name: "Production lines" });
  await expect(cabinet.locator(':scope > div[aria-hidden="true"]').first()).toBeVisible();
  const title = cardOf(cabinet, card.issue).getByText(LONG);
  await expect(title).toBeVisible();
  const style = await title.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { display: cs.display, clamp: cs.getPropertyValue("-webkit-line-clamp") };
  });
  // Three lines, or two once the core calls the card stuck and it is held. (Chromium reports a
  // clamped -webkit-box as flow-root, so the clamp itself is what is read.)
  expect(["2", "3"], `the title's line clamp (display ${style.display})`).toContain(style.clamp);
  await noSidewaysScroll(page);
});

// BeeverForge/beeverforge-panel#29. The merge gate offers a way to inspect the pull request beside
// Merge, by keyboard, and says what it cannot open rather than linking something broken.
test.describe("the pull request from the merge gate", () => {
  const project = "atlas-docs";
  /** A card of the line at its merge gate. */
  const atGate = async (stage: Stage) => {
    const card = await stage({ project, title: `To inspect ${Date.now()}`, outcome: "delivers" });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
    return card;
  };

  test("opens from the ask without merging", async ({ page, context, stage }) => {
    const card = await atGate(stage);
    await page.goto("/");
    const ask = askOf(page, card);
    const link = ask.getByRole("link", { name: /Open the pull request/ });
    await expect(link).toBeVisible();
    await expect(ask.getByRole("button", { name: "Merge", exact: true })).toBeVisible();
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^https?:\/\//);
    await link.focus();
    await expect(link).toBeFocused();
    const opened = context.waitForEvent("page");
    await page.keyboard.press("Enter");
    await (await opened).close();
    await expect(ask.getByRole("button", { name: "Merge", exact: true })).toBeVisible();
    expect(await card.state(), "opening it answered nothing").toBe("awaiting_your_merge");
  });

  test("says what it cannot open when the reference cannot be read", async ({ page, stage }) => {
    const card = await atGate(stage);
    await page.route("**/api/v1/inbox", async (route) => {
      const items = (await (await route.fetch()).json()) as (InboxItem & { pr_url?: string })[];
      await route.fulfill({ json: items.map((it) => (it.project === project ? { ...it, pr_url: "javascript:alert(1)" } : it)) });
    });
    await page.goto("/");
    const ask = askOf(page, card);
    await expect(ask.getByText(/could not be read, so it cannot be opened from here/)).toBeVisible();
    await expect(ask.getByRole("link", { name: /Open the pull request/ })).toHaveCount(0);
    // The page reads the inbox again whenever the engine stream says something moved (and on a timer
    // while that stream is down). A read still in the handler when the test ends has its response
    // disposed under `.json()`: drop the route without waiting on it, and ignore that error (#198).
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});
