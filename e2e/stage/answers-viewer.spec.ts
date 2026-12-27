// BeeverForge/beeverforge-panel#333. The answers to a held card are offered to who may give them. Three
// real jobs wait for a person: on a decision, at the merge gate and at the production gate. Whoever opens
// the stage's own panel is an administrator and is offered every answer. The person of the stage's second
// core (e2e/viewer.ts) may only read: they read what each card asks, wherever it is drawn, and are offered
// none. What the cards ask, and why the release is refused them, is read from the core and not restated.
import { expect, type Locator, type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { asViewer } from "../viewer";
import { act, askOf, inboxItem, test, type InboxItem, type StagedCard } from "./stage";

const RELEASE = "Review and release…";

interface Ask {
  card: StagedCard;
  title: string;
  question: string;
  /** Its answers, by the names of their buttons. */
  answers: string[];
}

/** What the page draws for what the core's inbox says. */
function askFrom(card: StagedCard, title: string, item: InboxItem): Ask {
  if (item.kind === "decision") return { card, title, question: item.decision!.question!, answers: [...item.decision!.options!.map((o) => `${o.key} · ${o.label}`), "Skip"] };
  if (item.kind === "merge") return { card, title, question: "The pull request waits for your review", answers: item.options!.map((o) => (o.key === "adjust" ? `${o.label}…` : o.label)) };
  return { card, title, question: item.note?.trim().split("\n")[0] || "A production release waits for your approval.", answers: [RELEASE] };
}

/** Each place that draws a held card's answers. The first two are on one page. */
const onNeedsYou = (page: Page, { card }: Ask) => askOf(page, card);
const onTheFloor = (page: Page, { title }: Ask) => page.getByRole("region", { name: "Production lines" }).getByRole("article", { name: new RegExp(`needs you.*${title}`) });
const onItsLine = (page: Page, { title }: Ask) => page.getByRole("region", { name: title });
const inItsDrawer = (page: Page) => page.getByRole("dialog");

type Rows = Record<string, { allowed: boolean; why?: string }>;
/** Opens `address`, and returns what the core said this person may do on each of `projects`, once it is drawn. */
async function open(page: Page, address: string, projects: string[]): Promise<Rows[]> {
  const answers = projects.map((project) =>
    page.waitForResponse((r) => {
      const { pathname, searchParams } = new URL(r.url());
      return pathname === "/api/v1/may" && searchParams.get("project") === project;
    }),
  );
  await page.goto(address);
  const said = await Promise.all(answers.map(async (answer) => ((await (await answer).json()) as { actions: Rows }).actions));
  // An answer that is not offered leaves nothing to wait for: what the page draws of the answer is drawn by now.
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
  return said;
}

/** The card's question stands in `place`, and no answer to it may be given there. */
async function offersNone(page: Page, place: Locator, ask: Ask, why: string) {
  await expect(place).toContainText(ask.question);
  if (!ask.answers.includes(RELEASE)) {
    for (const name of ask.answers) await expect(place.getByRole("button", { name })).toHaveCount(0);
    return;
  }
  // Production waits, and somebody else gives that answer: its button says so, and does nothing.
  const release = place.getByRole("button", { name: RELEASE });
  await expect(release).toHaveAttribute("aria-disabled", "true");
  await expect(release).toHaveAccessibleDescription(why);
  await expect(place.getByText(why)).toBeVisible();
  await release.focus();
  await expect(release).toBeFocused();
  for (const key of ["Enter", "Space"]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog", { name: /^Release #/ })).toHaveCount(0);
}

async function readable(page: Page) {
  expect(await seriousViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
}

test("the answers to a held card are offered to who may give them, and to a person who may only read its question alone", async ({ page, request, stage }) => {
  // Three jobs to their gates, one of them through a merge, and then twenty-one pages.
  test.setTimeout(480_000);
  const waits = async (project: string, outcome: string, state: string): Promise<[StagedCard, string]> => {
    const title = `Asked of a reader ${outcome} ${Date.now()}`;
    const card = await stage({ project, title, outcome });
    await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe(state);
    return [card, title];
  };
  const decides = await waits("stage", "decides", "blocked");
  const gate = await waits("quarry-api", "delivers", "awaiting_your_merge");
  const release = await waits("release", "delivers", "awaiting_your_merge");
  await act(request, "merge", { project: release[0].project, issue: release[0].issue });
  await expect.poll(async () => release[0].state(), { timeout: 90_000 }).toBe("awaiting_prod_approval");
  const asks: Ask[] = [];
  for (const [card, title] of [decides, gate, release]) asks.push(askFrom(card, title, (await inboxItem(request, card))!));
  const projects = asks.map(({ card }) => card.project);

  // An administrator, who is every answer's: also the release, which an approver's login gives here.
  await open(page, "/", projects);
  for (const ask of asks)
    for (const place of [onNeedsYou(page, ask), onTheFloor(page, ask)])
      for (const name of ask.answers) {
        // By the start of its name: the option the agent recommends says so after it.
        const answer = place.getByRole("button", { name }).first();
        await expect(answer).toBeVisible();
        await expect(answer).not.toHaveAttribute("aria-disabled", "true");
      }

  await asViewer(page);
  const asked: string[] = [];
  page.on("request", (r) => {
    const { pathname, search } = new URL(r.url());
    if (pathname === "/api/v1/may" && search) asked.push(search);
  });
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    asked.length = 0;
    const said = await open(page, "/", projects);
    // The core's own answers, which nothing here states: this person may give none of the three.
    for (const rows of said) expect([rows.resume?.allowed, rows.skip?.allowed, rows.merge?.allowed, rows.approve_prod?.allowed]).toEqual([false, false, false, false]);
    const why = said[2]!.approve_prod!.why!;
    for (const ask of asks) {
      await offersNone(page, onNeedsYou(page, ask), ask, why);
      await offersNone(page, onTheFloor(page, ask), ask, why);
    }
    // Two places draw each card and each has several answers: one question for a project covers them all.
    expect(asked).toEqual(expect.arrayContaining(projects.map((project) => `?project=${project}`)));
    expect([...new Set(asked)], "a project is asked about once").toEqual(asked);
    expect(asked.filter((search) => search.includes("card="))).toEqual([]);
    await readable(page);

    for (const ask of asks) {
      const { project, issue } = ask.card;
      await open(page, `/p/${project}`, [project]);
      await offersNone(page, onItsLine(page, ask), ask, why);
      await readable(page);
      await open(page, `/p/${project}/board?card=${issue}`, [project]);
      await offersNone(page, inItsDrawer(page), ask, why);
      await readable(page);
    }
  }
});
