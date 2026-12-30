// BeeverForge/beeverforge-panel#364. Every page of the router, walked where the server says that the deployment offers
// none of what it can leave out, and as it is with nothing said, which has to find each of them: a walk that saw
// nothing would hold nothing. The views a page opens are walked with it, folded parts included, and so are the words
// only a pointer or a screen reader is given (`title`, `aria-label`).
//
// The stage's core leaves nothing out, so its `whoami` is answered here with the fields put in. It also has no box to
// prove and no build to pull: a floor that names both, and a preview that ended, are put in its answers, in the core's
// own words (`floor/ladder.py`, `box_prove.py`).
import { readFileSync } from "node:fs";
import { type Page } from "@playwright/test";
import { routed } from "../routes";
import { expect } from "../test";
import { inboxItem, stagedForAll, test } from "./stage";

const LINE = "quarry-api";
const TELL = "Tell the platform team what this page says.";
const { not_offered } = JSON.parse(readFileSync("contract/vocabulary.json", "utf8")) as { not_offered: { key: string }[] };
const NONE = { not_offered: not_offered.map(({ key }) => key), shell_remedy: TELL };

const UNPROVEN = `${LINE} will be refused — the box has never been proven — run \`beeverforge box prove ${LINE}\``;
const HELD = {
  word: "Refused",
  short: "refused",
  level: "err",
  cause: "box_unproven",
  clause: UNPROVEN,
  cmd: `beeverforge box prove ${LINE}`,
  detail: "from a checkout, rebuild from its own source instead: docker compose --env-file .env.compose --profile build up -d --build",
};
const ENDED = { live: false, state: "ended", headline: "The preview has ended.", why: "its base moved: run `beeverforge preview propose quarry-api`", can_start: true, services: [], log_dir: "/srv/previews/1" };

/** What opens a view, by its name; a card's and a pull request's have an address of their own. One that is the same on
 *  every page is opened on the first that has it. */
const VIEWS: { name: RegExp; everywhere?: true }[] = [{ name: /^More$/ }, { name: /^Run details$/ }, { name: /^Tech lead/, everywhere: true }, { name: /^Find(?! a run$| in this log$)/, everywhere: true }, { name: /^Ask the product$/, everywhere: true }];

interface Words {
  words: string;
  /** Whether it is in a run's log or the product's conversation, which are left as they were written. */
  written: boolean;
}

/** All there is to read on the page, or in the view open over it, a piece for each element that has words of its own.
 *  Runs in the page. */
function read(): Words[] {
  document.querySelectorAll("details").forEach((d) => (d.open = true));
  const found: Words[] = [];
  const view = [...document.querySelectorAll("[role=dialog]")].filter((el) => el.checkVisibility({ visibilityProperty: true })).at(-1) ?? document.body;
  for (const el of view.querySelectorAll("*")) {
    if (el.matches("script, style, option") || !el.checkVisibility({ visibilityProperty: true })) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
    const written = el.closest("[role=log]") !== null;
    for (const words of [own ? el.textContent! : "", el.getAttribute("title"), el.getAttribute("aria-label"), el.getAttribute("placeholder")])
      if (words?.trim()) found.push({ words: words.replace(/\s+/g, " ").trim(), written });
  }
  return found;
}

/** What the walk looks for, by its words. */
const LOOKS = {
  "a preview": /\bpreviews?\b/i,
  "a new line": /new production line/i,
  "a way into the engine": /^(open in the )?engine$|engine's (own )?UI|\bin the engine$|^engine link/i,
  "a command": /\bdocker\b|\bbeeverforge [a-z]|\bbox prove\b|\bgh [a-z]+ |\bgit -|\bchmod\b/,
};
type Look = keyof typeof LOOKS;

/** The addresses of the router, with a drawer left open where one opens. */
const addresses = (of: Record<string, string>) => routed().map((path) => (path.includes("/pr/") ? path.replace("$ref", of.pr!) : path).replace("$project", LINE).replace(/\$\w+/, of.card!));

/** Walks every page and gives what it found of each kind, with where. */
async function walk(page: Page, said: Record<string, unknown>, of: Record<string, string>) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const asked: string[] = [];
  const asking = new Set<unknown>();
  page.on("request", (r) => {
    const { pathname } = new URL(r.url());
    asked.push(pathname);
    if (!pathname.endsWith("/stream")) asking.add(r);
  });
  for (const done of ["requestfinished", "requestfailed"] as const) page.on(done as "requestfinished", (r) => void asking.delete(r));
  // Each is asked of the core once for an address: the floor and the lines take it over a second, on every page.
  const answers = new Map<string, Promise<unknown>>();
  const over = (path: RegExp, more: (json: unknown) => unknown) =>
    page.route(
      (url) => path.test(url.pathname),
      async (route) => {
        const { pathname, search } = new URL(route.request().url());
        const answer = answers.get(pathname + search) ?? page.request.get(pathname + search).then((r) => r.json() as Promise<unknown>);
        answers.set(pathname + search, answer);
        await route.fulfill({ json: more(await answer) });
      },
    );
  await over(/^\/api\/v1\/whoami$/, (who) => ({ ...(who as object), ...said }));
  await over(/^\/api\/v1\/floor$/, (floor) => ({ ...(floor as object), ...HELD, also: [{ ...HELD, project: LINE }], per_project: { ...(floor as { per_project?: object }).per_project, [LINE]: { ...HELD, project: LINE } } }));
  await over(/^\/api\/v1\/projects$/, (lines) => (lines as { name: string }[]).map((line) => (line.name === LINE ? { ...line, box: { state: "unproven", detail: UNPROVEN } } : line)));
  await page.route("**/api/v1/preview/**", (route) => route.fulfill({ json: ENDED }));
  // The list of lines comes by the floor's socket too, without what is put in it.
  await page.routeWebSocket(/\/api\/stream(\?|$)/, () => {});

  const settled = () =>
    expect
      .poll(async () => {
        const before = asking.size;
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        return before + asking.size + (await page.locator("main[aria-busy=true]").count());
      }, { intervals: [0, 20, 50] })
      .toBe(0);

  const found: { look: Look; at: string; words: string }[] = [];
  const all: string[] = [];
  const note = async (at: string) => {
    for (const { words, written } of await page.evaluate(read)) {
      all.push(words);
      if (!written) for (const look of Object.keys(LOOKS) as Look[]) if (LOOKS[look].test(words)) found.push({ look, at, words: words.slice(0, 200) });
    }
  };
  const seen = new Set<string>();
  const opened = new Set<RegExp>();
  for (const address of addresses(of)) {
    await test.step(address, async () => {
      await page.goto(address, { waitUntil: "commit" });
      await expect(page.locator("main#main")).toBeVisible();
      await settled();
      const at = new URL(page.url()).pathname + new URL(page.url()).search;
      if (seen.has(at)) return;
      seen.add(at);
      await note(address);
      for (const { name, everywhere } of VIEWS) {
        const opens = page.getByRole("button", { name }).first();
        if ((everywhere && opened.has(name)) || (await page.locator("[role=dialog]:visible").count()) || !(await opens.isVisible())) continue;
        await opens.click();
        await expect(page.locator("[role=dialog]:visible")).toHaveCount(1);
        await settled();
        opened.add(name);
        await note(`${address}, ${name.source}`);
        await page.keyboard.press("Escape");
        await expect(page.locator("[role=dialog]:visible")).toHaveCount(0);
      }
    });
  }
  expect(VIEWS.filter(({ name }) => !opened.has(name)).map(({ name }) => name.source), "each view was opened, or is under More").toEqual(page.viewportSize()!.width < 700 ? ["^Ask the product$"] : ["^More$"]);
  return { found, all, asked, seen, looks: (look: Look) => found.filter((f) => f.look === look) };
}

test.describe("what a deployment does not offer", () => {
  const gate = stagedForAll({ project: LINE, title: `Not offered ${Date.now()}`, outcome: "delivers" }, "awaiting_your_merge");
  const of = { card: "", pr: "" };
  test.beforeAll(async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL });
    of.pr = /\/pr\/(\d+)$/.exec((await inboxItem(request, gate()))?.pr_url ?? "")?.[1] ?? "";
    of.card = gate().issue;
    await request.dispose();
    expect(of.pr, "the pull request at the gate").not.toBe("");
  });
  test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

  for (const width of [1440, 390]) {
    test(`is on no page, at ${width}px, once the server says so`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { found, all, asked, seen } = await walk(page, NONE, of);
      expect(found).toEqual([]);
      expect(asked.filter((path) => path.includes("/preview/") && path.startsWith("/api/")), "nor is a preview asked for").toEqual([]);
      expect(seen.size, "the pages were walked").toBeGreaterThan(10);
      // What the server said besides its command is on the page still, with the deployment's sentence.
      expect(all).toContain(`Refused — ${LINE} will be refused — the box has never been proven. ${TELL}`);
    });
  }

  test("is on them all while it says nothing, as before", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const walked = await walk(page, {}, of);
    const at = (look: Look) => [...new Set(walked.looks(look).map((f) => f.at))];
    expect(at("a preview")).toEqual(expect.arrayContaining([`/p/${LINE}/card/${of.card}`, `/p/${LINE}/preview/${of.card}`, `/p/${LINE}, ^Run details$`]));
    expect(at("a new line")).toEqual(["/"]);
    expect(at("a way into the engine")).toEqual(expect.arrayContaining(["/", `/p/${LINE}`, `/p/${LINE}, ^Run details$`, `/p/${LINE}/card/${of.card}`]));
    expect(at("a command")).toEqual(expect.arrayContaining(["/", `/p/${LINE}`, "/logs", `/p/${LINE}/logs`]));
    expect(walked.asked.some((path) => path.startsWith("/api/v1/preview/"))).toBe(true);
  });
});
