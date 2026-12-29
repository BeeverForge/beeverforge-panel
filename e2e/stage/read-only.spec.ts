// BeeverForge/beeverforge-panel#340. Every page, walked as a person who may only read, offers nothing that changes
// something. The specs named `*-viewer` hold what each page shows such a person; this one names no control and
// so holds the next one too. The same rule in the source, on every way to a write, is `scripts/may-guard.ts`.
//
// THE RULE. The walk opens each page of `src/app/router.tsx`, lists every enabled button, field, switch and thing
// that can be dragged, and uses each: pressed, typed in and sent, chosen from, moved by the arrow keys and
// dragged. A view one of them opens is walked in the same way and closed. Whatever then leaves the browser fails
// the walk, unless it only reads, which is THE SERVER'S TO SAY AND NEVER THE METHOD'S: a GET, or an act that
// `/api/v1/may` marks `reads: true`. The product's socket is the test's own (`aRoomToRead`), so what is said on it is
// seen as well: asking for the conversation, and for what came earlier, only read.
//
// NOTHING CHANGES ON THE STAGE. What would fail the walk is refused here, as the core refuses it, and never sent.
//
// WHAT IT DOES NOT SEE. A control a page draws only in a state the stage does not have today; what a finger or a
// key other than the arrows and Enter does; and a question of the tech lead's, which a viewer may answer, by a
// route that is no act (`tech-lead-viewer.spec.ts`).
import { readFileSync } from "node:fs";
import { type Locator, type Page, type Route } from "@playwright/test";
import { reader, sourceOf } from "../../scripts/may-guard";
import { fakeSpeech } from "../../src/testing/speech";
import { aRoomToRead } from "../conversation";
import { asViewer, ofTheirCore, signOut, VIEWERS_CORE } from "../viewer";
import { expect } from "../test";
import { inboxItem, stagedForAll, test } from "./stage";

/** The whole of this file, its two held cards included, in CI. Over it the last test fails. */
const BUDGET_MS = 90_000;

const LINE = "harbour-ledger";
const ENDED = { live: false, state: "ended", headline: "The preview has ended.", why: "its time was up", can_start: true, services: [] };

/** THE CONTROLS THAT ONLY OPEN OR CLOSE A VIEW, by their name. The walk goes into what one opens, once (`everywhere`,
 *  for one that is on every page) or once a page, and never presses one that closes. One that opens a view and is
 *  not here fails the walk, and so does one here that it no longer meets: the list only gets shorter.
 *  `holds` is what a view has once it is drawn. One that loads its own code is open before that, and React may keep
 *  its place empty a while after the code came: walked then, it had nothing to use and passed. */
const VIEW_ONLY: { name: RegExp; does: "opens" | "closes"; everywhere?: true; what: string; holds?: (view: Locator) => Locator }[] = [
  { name: / — choose another line$/, does: "opens", everywhere: true, what: "the lines, each a link to its page", holds: (view) => view.getByRole("combobox", { name: "Lines" }) },
  { name: /^Find(?! a run$| in this log$)/, does: "opens", everywhere: true, what: "the find box", holds: (view) => view.getByRole("combobox") },
  { name: /^Ask the product$/, does: "opens", everywhere: true, what: "the product's conversation, in the dock", holds: (view) => view.getByRole("textbox", { name: /^Message / }) },
  { name: /^Tech lead/, does: "opens", everywhere: true, what: "the tech lead's conversation", holds: (view) => view.getByRole("textbox", { name: "Ask the tech lead" }) },
  { name: /^#\d+/, does: "opens", what: "a card's drawer on the board, a run's details on its line, a card in the product's room" },
  { name: /^Run details$/, does: "opens", what: "the details of the run on the line" },
  { name: /^Close$/, does: "closes", what: "the drawer or the panel it is in" },
];

/** What is on every page, which one walk of them all goes into and the others leave out. */
const FRAME = VIEW_ONLY.filter(({ everywhere }) => everywhere).map(({ name }) => name);

interface Stop {
  at: string;
  /** What the page has drawn once it has read what it shows. */
  shows: (page: Page) => Locator;
  /** The line whose answer the page asks for, on the pages that belong to one. */
  of?: string;
}
/** An address kept for the links people have, and where it leads: one of the stops. */
type Leads = { at: string; to: string };

const inDrawer = (name: string) => (page: Page) => page.getByRole("dialog").getByRole("heading", { name, exact: true });
const button = (name: RegExp) => (page: Page) => page.getByRole("button", { name }).first();

/** Every page the router has, by its path there. */
const pages = (held: { decides: string; gate: string; pr: string }): Record<string, Stop | Leads> => ({
  "/": { at: "/", of: LINE, shows: (page) => page.getByRole("complementary", { name: "Needs you" }).getByRole("link", { name: new RegExp(`#${held.gate}\\b`) }).first() },
  "/p/$project": { at: "/p/quarry-api", of: "quarry-api", shows: button(/^Run details$/) },
  "/p/$project/board": { at: `/p/${LINE}/board`, of: LINE, shows: button(/Flag duplicate supplier invoices/) },
  "/p/$project/card/$ref": { at: `/p/stage/card/${held.decides}`, of: "stage", shows: inDrawer("Thread") },
  "/p/$project/pr/$ref": { at: `/p/quarry-api/pr/${held.pr}`, of: "quarry-api", shows: inDrawer("Reviews") },
  "/p/$project/preview/$ref": { at: `/p/${LINE}/preview/2`, of: LINE, shows: (page) => page.getByRole("dialog").getByText(ENDED.headline) },
  "/p/$project/logs": { at: `/p/${LINE}/logs`, of: LINE, shows: (page) => page.getByRole("combobox", { name: "Only runs in this state" }) },
  "/p/$project/logs/$issue": { at: `/p/quarry-api/logs/${held.gate}`, of: "quarry-api", shows: (page) => page.getByRole("searchbox", { name: "Find in this log" }) },
  "/p/$project/costs": { at: `/p/${LINE}/costs`, of: LINE, shows: (page) => page.getByRole("combobox", { name: /^Model/ }) },
  "/p/$project/costs/tasks": { at: `/p/${LINE}/costs/tasks`, of: LINE, shows: (page) => page.getByRole("combobox", { name: /^Why it is listed/ }) },
  "/p/$project/costs/tasks/$ref": { at: `/p/${LINE}/costs/tasks/7`, of: LINE, shows: (page) => page.getByRole("main").getByRole("heading").first() },
  "/p/$project/product": { at: `/p/${LINE}/product`, of: LINE, shows: (page) => page.getByRole("log").getByText("Shall I write it down?") },
  "/p/$project/product/requirements": { at: `/p/${LINE}/product/requirements`, of: LINE, shows: button(/^REQ-0001/) },
  "/logs": { at: "/logs", shows: (page) => page.getByRole("combobox", { name: "Only runs in this state" }) },
  "/board": { at: "/board", to: "/board" },
  "/costs": { at: "/costs", to: "/costs" },
  "/product": { at: "/product", to: "/product" },
  "/logs/$project": { at: `/logs/${LINE}`, to: `/p/${LINE}/logs` },
  "/logs/$project/$issue": { at: `/logs/quarry-api/${held.gate}`, to: `/p/quarry-api/logs/${held.gate}` },
  "/product/$project": { at: `/product/${LINE}`, to: `/p/${LINE}/product` },
});

/** The paths of the router, read from it, so that a page added there and not here fails the walk. */
function routed(): string[] {
  const source = readFileSync("src/app/router.tsx", "utf8");
  const all = [...source.matchAll(/createRoute\(\{\s*getParentRoute: \(\) => (root|line),\s*path: "([^"]+)"/g)];
  expect(all.length, "each route of the router is read").toBe(source.match(/createRoute\(/g)!.length);
  // A line's layout and its first page are at one address.
  return [...new Set(all.map(([, parent, path]) => (parent === "line" ? `/p/$project${path === "/" ? "" : `/${path}`}` : path!)))];
}

type Rows = Record<string, { allowed?: boolean; reads?: boolean } | undefined>;
interface Control {
  key: string;
  name: string;
  kind: "press" | "drag" | "write" | "choose";
  /** Its place in `VIEW_ONLY`, or -1. */
  view: number;
}

/** The next control of the page's topmost view that was not used yet: what the last one brought first, so that a
 *  panel is walked before the next takes its place. Or, with `again`, the one of that key, which may have been drawn
 *  anew since. It is marked for the test to find. Runs in the page. */
function nextOf({ used, depth, views, leave, again }: { used: string[]; depth: number; views: string[]; leave: number[]; again?: string }): Control | "gone" | null {
  const shown = (el: Element) => (el as HTMLElement).checkVisibility({ visibilityProperty: true });
  const dialogs = [...document.querySelectorAll("[role=dialog]")].filter(shown);
  if (dialogs.length < depth) return "gone";
  const view = dialogs[depth - 1] ?? document.body;
  // What is folded is a part of the page too.
  view.querySelectorAll("details").forEach((d) => (d.open = true));
  // The pieces of a name are apart, as they are drawn: "#4", "20 minutes ago" and the card's title.
  const text = (of: Node | null | undefined): string => (of ? [...of.childNodes].map((n) => (n instanceof Element ? ` ${text(n)} ` : (n.textContent ?? ""))).join("") : "");
  const words = (ids: string | null) => (ids ?? "").split(/\s+/).map((id) => text(document.getElementById(id))).join(" ").trim();
  // Without how long ago, which is another every minute.
  const nameOf = (el: Element) =>
    (el.getAttribute("aria-label") || words(el.getAttribute("aria-labelledby")) || text((el as HTMLInputElement).labels?.[0]) || text(el) || el.getAttribute("placeholder") || "").replace(/\d+ \w+ ago|just now/g, " ").replace(/\s+/g, " ").trim();
  // The find box's own way to do something. Its other options go to a page, and so do the lines to choose from.
  const list = (el: Element) => words((el.closest("[role=group]") ?? view).getAttribute("aria-labelledby"));
  const does = (el: Element) => el.getAttribute("role") !== "option" || !["Pages", "Lines", "Cards", "Choose a line"].includes(list(el));
  const seen = new Map<string, number>();
  const state = window as unknown as { walked?: string[] };
  const order = (state.walked ??= []);
  const here = new Map<string, { el: Element; control: Control }>();
  for (const el of view.querySelectorAll("button, input, textarea, select, [role=switch], [role=option], [draggable=true], [aria-roledescription=draggable]")) {
    if (!shown(el) || (el as HTMLButtonElement).disabled || !does(el)) continue;
    const name = nameOf(el);
    const at = views.findIndex((one) => new RegExp(one).test(name));
    if (leave.includes(at)) continue;
    const dragged = el.matches("[draggable=true], [aria-roledescription=draggable]");
    const kind = dragged ? "drag" : el.matches("select") ? "choose" : el.matches("textarea, input:not([type=checkbox], [type=radio], [type=file])") ? "write" : "press";
    const same = `${depth}|${kind}|${name}`;
    seen.set(same, (seen.get(same) ?? 0) + 1);
    here.set(`${same}|${seen.get(same)}`, { el, control: { key: `${same}|${seen.get(same)}`, name, kind, view: at } });
  }
  order.unshift(...[...here.keys()].filter((key) => !order.includes(key)));
  const next = here.get(again ?? order.find((key) => here.has(key) && !used.includes(key)) ?? "");
  document.querySelectorAll("[data-walk]").forEach((el) => el.removeAttribute("data-walk"));
  next?.el.setAttribute("data-walk", "");
  return next?.control ?? null;
}

/** What a core answered, by its address. The pages share its list of lines and its floor, which every one of them asks
 *  for, which take the core over a second and which the walk does not change. `shared` once a page has shown with them
 *  what it must: until then each is asked for again. */
const answers = new Map<string, Promise<unknown>>();
const shared = new Set<string>();
const SHARED = /\/api\/v1\/(projects|floor)\b/;

/** Walks pages as the person who may only read, signed in already, or as the stage's administrator. `grants` is put
 *  over the server's answer about what they may do, in this browser alone. `aside` names what the walk leaves out. */
async function walker(page: Page, { as, grants = {}, aside = [] }: { as: "viewer" | "administrator"; grants?: Rows; aside?: RegExp[] }) {
  const views = [...new Set([...VIEW_ONLY.map(({ name }) => name), ...aside])].map(({ source }) => source);
  let here = "";
  let control = "as it opens";
  let used = 0;
  // A control that cannot be used fails the walk at once, and not at the end of the test's own time.
  page.setDefaultTimeout(15_000);
  // Every view is waited for as it comes and as it goes.
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Dictate is pressed too, and the browser these run in loses the page to its own recogniser (#226).
  await page.addInitScript(fakeSpeech);
  /** What left the browser and changes something, the acts that did and only read, and the views nobody named. */
  const offered: { page: string; control: string; request: string }[] = [];
  const read = new Set<string>();
  const unnamed: string[] = [];
  /** The lines whose answer the page here was given, and the pages that asked for none though they belong to one. */
  const told = new Set<string | null>();
  const unasked: string[] = [];
  const met = new Set<number>();
  /** By their place in `views`: what this walk goes into no more. */
  const over = new Set(aside.map(({ source }) => views.indexOf(source)));
  const changes = (request: string) => void offered.push({ page: here, control, request });

  const answer = <T,>(path: string) => {
    const at = `${as === "viewer" ? VIEWERS_CORE : ""}${path}`;
    const said = ((shared.has(at) || !SHARED.test(at)) && answers.get(at)) || page.request.get(at).then((r) => (expect(r.status(), at).toBe(200), r.json()));
    answers.set(at, said);
    return said as Promise<T>;
  };
  /** What the core says this person may do on the line, whatever `grants` says. */
  const mayOn = (search: string) => answer<{ actions: Rows }>(`/api/v1/may${search}`);

  await aRoomToRead(page, ({ kind }) => kind !== "earlier" && changes(`${String(kind)}, on the product's socket`));
  await page.route(
    ({ pathname }) => /^\/(api|auth)\//.test(pathname),
    async (route: Route) => {
      const request = route.request();
      const { pathname, search } = new URL(request.url());
      if (pathname === "/api/v1/may") {
        const said = await mayOn(search);
        told.add(new URLSearchParams(search).get("project"));
        return route.fulfill({ json: { ...said, actions: { ...said.actions, ...grants } } });
      }
      if (request.method() === "GET") {
        if (pathname.startsWith(`/api/v1/preview/${LINE}/`)) return route.fulfill({ json: ENDED });
        return SHARED.test(pathname) ? route.fulfill({ json: await answer(pathname + search) }) : route.fallback();
      }
      const act = /^\/api\/act\/(\w+)$/.exec(pathname)?.[1] ?? "";
      const project = act && (request.postDataJSON() as { params?: { project?: string } } | null)?.params?.project;
      const { actions } = project ? await mayOn(`?project=${encodeURIComponent(project)}`) : { actions: {} as Rows };
      if ({ ...actions, ...grants }[act]?.reads === true) {
        read.add(act);
        // The tech lead's answer changes nothing, and is written in its conversation: not asked for.
        return actions[act]?.reads === true && act !== "ask" ? route.fallback() : route.fulfill({ json: { ok: true, message: "", code: "", data: {} } });
      }
      changes(`${request.method()} ${pathname}`);
      const message = "refused by the walk, which changes nothing";
      return route.fulfill({ status: 403, json: { ok: false, code: "not_role", message, detail: message } });
    },
  );

  // What is on its way, a view's own code as well as what it reads; but for the streams, which do not end.
  const asking = new Set<unknown>();
  page.on("request", (r) => void (new URL(r.url()).pathname.endsWith("/stream") || asking.add(r)));
  for (const done of ["requestfinished", "requestfailed"] as const) page.on(done as "requestfinished", (r) => void asking.delete(r));
  const drawn = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  /** What was pressed is done: drawn, with all it asked for come and drawn too. */
  const settled = () =>
    expect
      .poll(async () => {
        // Counted before as well: what came in while the frames were drawn is not drawn yet.
        const before = asking.size;
        await drawn();
        return before + asking.size;
      }, { intervals: [0, 20, 50], message: `what ${here} asked for after "${control}"` })
      .toBe(0);
  const dialogs = () => page.locator("[role=dialog]:visible").count();
  async function closeTo(depth: number) {
    for (let open = await dialogs(); open > depth; open = await dialogs()) {
      await page.keyboard.press("Escape");
      await expect.poll(dialogs, { intervals: [0, 20, 50] }).toBeLessThan(open);
      await settled();
    }
  }

  /** Uses a control as a person does. `find` finds it again: one that moved, or was drawn anew, is another element. */
  async function handle(kind: Control["kind"], find: () => Promise<Locator | null>) {
    let at = await find();
    if (kind === "choose") {
      const was = await at!.inputValue();
      const values = await at!.locator("option").evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
      await at!.selectOption(values.at(-1)!);
      await at!.selectOption(was);
      return settled();
    }
    if (kind === "write") {
      await at!.focus();
      if ((await at!.getAttribute("type")) === "date") await at!.fill("2026-01-02");
      else await page.keyboard.type("a word");
      await page.keyboard.press("Enter");
      await settled();
      if (!(await find())) return;
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Delete");
      return settled();
    }
    for (const key of ["ArrowRight", "ArrowLeft"]) {
      if (!(at = await find())) return;
      await at.focus();
      await page.keyboard.press(key);
      if (kind === "drag") await settled();
    }
    // As far as the next column is, on either side: the first and the last column have one alone.
    for (const step of kind === "drag" ? [1, -1] : []) {
      if (!(at = await find())) return;
      const box = (await at.boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 12 * step, y, { steps: 3 });
      await page.mouse.move(x + box.width * 1.1 * step, y, { steps: 6 });
      await page.mouse.up();
      await settled();
    }
    if (!(at = await find())) return;
    // One that is off and says why (`aria-disabled`) must do nothing, and Playwright's own press waits for it to be on.
    if ((await at.getAttribute("aria-disabled")) === "true") await at.evaluate((el: HTMLElement) => el.click());
    else await at.click();
    await settled();
  }
  /** Every control of the view that is `depth` dialogs over the page, and of each view one opens. */
  async function walk(depth: number, closes = VIEW_ONLY.flatMap(({ does }, n) => (does === "closes" ? [n] : []))) {
    const done: string[] = [];
    const once = new Set<number>();
    for (;;) {
      const leave = [...closes, ...once, ...over];
      const about = { used: done, depth, views, leave };
      const next = await page.evaluate(nextOf, about);
      if (next === "gone" || !next) return;
      done.push(next.key);
      control = next.name;
      used++;
      const find = async () => ((await page.evaluate(nextOf, { ...about, again: next.key }), await page.locator("[data-walk]").count()) ? page.locator("[data-walk]") : null);
      await handle(next.kind, find);
      if (next.view >= 0) {
        once.add(next.view);
        if (VIEW_ONLY[next.view]!.everywhere) over.add(next.view);
        // A view loads its own code the first time, and is drawn a moment after. One drawn in its place takes it away.
        await expect.poll(async () => (await dialogs()) > depth || !(await find()), { intervals: [0, 20, 50], message: `"${next.name}" opened nothing on ${here}` }).toBe(true);
        const { holds } = VIEW_ONLY[next.view]!;
        if (holds) await expect(holds(page.locator("[role=dialog]:visible").last()), `"${next.name}" is drawn on ${here}`).toBeVisible();
        await settled();
      }
      const now = await dialogs();
      if (now > depth && next.view < 0) unnamed.push(`${here}: "${next.name}" opens ${(await page.locator("[role=dialog]:visible").last().ariaSnapshot()).split("\n", 1)[0]}`);
      else if (now > depth) {
        met.add(next.view);
        await walk(now, closes);
      }
      await closeTo(depth);
      if (new URL(page.url()).pathname !== path) unnamed.push(`${here}: "${next.name}" leaves the page`);
    }
  }
  let path = "";

  return {
    offered,
    read,
    unnamed,
    unasked,
    used: () => used,
    /** Those of `VIEW_ONLY` that opened something, by their place there. One that closes is met by the view it is in. */
    met,
    async open(stop: Stop) {
      here = stop.at;
      control = "as it opens";
      told.clear();
      await page.goto(stop.at, { waitUntil: "commit" });
      await expect(stop.shows(page)).toBeVisible();
      await settled();
      if (stop.of && !told.has(stop.of)) unasked.push(here);
      for (const at of answers.keys()) shared.add(at);
      path = new URL(page.url()).pathname;
      await walk(await dialogs());
    },
    async follow({ at, to }: Leads) {
      here = at;
      control = "as it opens";
      await page.goto(at, { waitUntil: "commit" });
      await expect(page).toHaveURL((url) => url.pathname.endsWith(to));
    },
  };
}

test.describe("what a page offers", () => {
  const started = Date.now();
  const decides = stagedForAll({ project: "stage", title: `Read only, a decision ${started}`, outcome: "decides" }, "blocked");
  const gate = stagedForAll({ project: "quarry-api", title: `Read only, at the gate ${started}`, outcome: "delivers" }, "awaiting_your_merge");
  let all: ReturnType<typeof pages>;
  const stop = (path: string) => all[path] as Stop;

  test.beforeAll(async ({ playwright, baseURL }) => {
    const request = await playwright.request.newContext({ baseURL });
    const pr = /\/pr\/(\d+)$/.exec((await inboxItem(request, gate()))?.pr_url ?? "")?.[1] ?? "";
    await request.dispose();
    expect(pr, "the pull request at the gate").not.toBe("");
    all = pages({ decides: decides().issue, gate: gate().issue, pr });
  });
  test.afterAll(() => {
    expect(Date.now() - started, "the walk is over its budget").toBeLessThan(BUDGET_MS);
  });

  // Of a card's drawer too: its own way to the product's dock, which a person who may only read is not offered.
  const aside = [...FRAME, /^Ask the product about /];
  const MOVES = { page: `/p/${LINE}/board`, control: expect.stringMatching(/^#\d+/), request: "POST /api/act/card_move" };
  const STARTS = { page: `/p/${LINE}/preview/2`, control: "Start it again", request: `POST /api/preview/${LINE}/2/start` };

  test("to a person who may only read changes nothing, on every page", async ({ page, context }) => {
    expect(Object.keys(all).sort(), "each page of the router is walked").toEqual(routed().sort());
    await asViewer(page);
    // In two tabs of the one sign-in, every other page in each: one after the other they are too long for a slow runner.
    const second = await context.newPage();
    await ofTheirCore(second);
    const walks = [await walker(page, { as: "viewer" }), await walker(second, { as: "viewer", aside: FRAME })];
    await Promise.all(
      walks.map(async (walk, tab) => {
        for (const [path, one] of Object.entries(all).filter((_, n) => n % walks.length === tab)) await test.step(path, () => ("to" in one ? walk.follow(one) : walk.open(one)));
      }),
    );

    expect(walks.flatMap(({ offered }) => offered), "a control changes something, and is offered to a person who may only read: ask `useMay` before it is").toEqual([]);
    expect(walks.flatMap(({ unasked }) => unasked), "these were walked before what the person may do was read, or never ask for it").toEqual([]);
    expect(walks.flatMap(({ unnamed }) => unnamed), "a control that only opens a view is named in `VIEW_ONLY`").toEqual([]);
    expect(VIEW_ONLY.filter(({ does }, n) => does === "opens" && !walks.some(({ met }) => met.has(n))).map(({ name }) => String(name)), "no page has these any more: take them off `VIEW_ONLY`").toEqual([]);
    // Used, and let through by the server's own word: what only reads is theirs to ask for.
    expect(walks.flatMap(({ read }) => [...read])).toEqual(expect.arrayContaining(["product_triage", "product_pending", "ask"]));
    expect(walks[0]!.used() + walks[1]!.used(), "the pages were as good as empty").toBeGreaterThan(80);

    // The source says by itself which acts only read (`reads: true`). The core has to say so too.
    const { actions } = (await (await page.request.get(`${VIEWERS_CORE}/api/v1/may?project=${LINE}`)).json()) as { actions: Rows };
    expect(reader(sourceOf()).markedReads().filter((row) => actions[row]?.reads !== true), "`act` is told that these only read, and the core does not say so").toEqual([]);
    await second.close();
    await signOut(page);
  });

  test("is reported by the page and the control, once the server's answer allows a change", async ({ page }) => {
    await asViewer(page);
    const walk = await walker(page, { as: "viewer", grants: { card_move: { allowed: true }, preview_start: { allowed: true } }, aside });
    await walk.open(stop("/p/$project/board"));
    await walk.open(stop("/p/$project/preview/$ref"));
    expect(walk.offered).toEqual(expect.arrayContaining([MOVES, STARTS]));
    // A card opened on the board has the preview's Start in its drawer too.
    expect(walk.offered.filter(({ request }) => request !== MOVES.request && !/^POST \/api\/preview\/[\w-]+\/\d+\/start$/.test(request)), "and nothing else is").toEqual([]);
    await signOut(page);
  });

  test("is no change where the server's answer says that the act only reads, whatever its method", async ({ page }) => {
    await asViewer(page);
    const walk = await walker(page, { as: "viewer", grants: { card_move: { allowed: true, reads: true } }, aside });
    await walk.open(stop("/p/$project/board"));
    expect([...walk.read], "the card was moved").toContain("card_move");
    expect(walk.offered).toEqual([]);
    await signOut(page);
  });

  test("is reported to who may do everything, by the core's own answer", async ({ page }) => {
    const walk = await walker(page, { as: "administrator", aside });
    await walk.open(stop("/p/$project/board"));
    await walk.open(stop("/p/$project/preview/$ref"));
    expect(walk.offered).toEqual(expect.arrayContaining([MOVES, STARTS]));
  });
});
