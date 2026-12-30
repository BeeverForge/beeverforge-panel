// BeeverForge/beeverforge-panel#365. Against a server that says nothing of the deployment, as every core up to 0.4.3, the
// panel is what it was before it could: every page of the router is opened on a desktop and on a phone, and its bar,
// what is under More, the browser's title and the address it lands on are compared, whole and in order, with what is
// written here.
//
// WHAT IS WRITTEN HERE WAS READ FROM A BUILD OF `main` AT f0c40af, which has nothing of #365, by this spec's own
// `barOf`, and is not made by the code under test. So a difference is a change to what every deployment shows today:
// write the new text here only where that is meant.
//
// THE REST OF A PAGE IS NOT WRITTEN DOWN. It is the stage's cards, runs, sums and clocks, which are others at each run
// and which many changes mean to alter; and nothing there reads what the server says of the deployment. What does is the
// bar, More, the title and the sentences that tell somebody to sign out (`src/api/deployment.ts` and who imports it).
// Those sentences are said only once the floor is refused, so the last test refuses it. The list of lines and a phone's
// list of a line's pages open from the bar, read none of it, and are held by `nav.spec.ts`.
//
// The core is the stage's second one, which has a sign-in page: on the first there is no way out to name. It says
// `logout_ends` of itself, so that one is taken out of its own answer, with the two that it leaves out today.
import { type Page } from "@playwright/test";
import { openPath, routed } from "../routes";
import { expect, test } from "../test";
import { asViewer, signOut, VIEWERS_CORE } from "../viewer";

const LINE = "harbour-ledger";
const UNSAID = ["deployment_name", "return_to", "logout_ends"];

// Each as Playwright writes what a screen reader is given: the role, the name, and the address of a link.
const FLOOR = {
  desktop: `- banner:
  - link "BeeverForge — the floor":
    - /url: /
    - text: BeeverForge
  - status: live
  - text: Vera
  - link "Sign out":
    - /url: /auth/logout
  - button "Switch to the light theme"
  - button "Find a card or project Ctrl K"`,
  phone: () => `- banner:
  - link "BeeverForge — the floor":
    - /url: /
  - status: live
  - button "Find a card or project"
  - button "More"`,
  more: `- dialog "More":
  - heading "More" [level=2]
  - text: Signed in as Vera
  - button "Switch to the light theme"
  - link "Sign out":
    - /url: /auth/logout`,
};
const onLine = (current: string) => `- banner:
  - link "BeeverForge — the floor":
    - /url: /
  - button "harbour-ledger — choose another line": harbour-ledger
  - button "${current} — choose another page": ${current}
  - text: "Your role on harbour-ledger: Viewer"
  - status: live
  - button "Find"
  - button "More"`;
const A_LINE = {
  desktop: `- banner:
  - link "BeeverForge — the floor":
    - /url: /
    - text: Floor
  - button "harbour-ledger — choose another line": harbour-ledger
  - navigation "Pages of harbour-ledger":
    - link "Line":
      - /url: /p/harbour-ledger
    - link "Board":
      - /url: /p/harbour-ledger/board
    - link "Logs":
      - /url: /p/harbour-ledger/logs
    - link "Costs":
      - /url: /p/harbour-ledger/costs
    - link "Room":
      - /url: /p/harbour-ledger/product
    - link "Requirements":
      - /url: /p/harbour-ledger/product/requirements
  - text: "Your role on harbour-ledger: Viewer"
  - button "Ask the product"
  - status: live
  - text: Vera
  - link "Sign out":
    - /url: /auth/logout
  - button "Switch to the light theme"
  - button "Find Ctrl K"`,
  phone: onLine,
  more: `- dialog "More":
  - heading "More" [level=2]
  - text: Signed in as Vera
  - link "The floor":
    - /url: /
  - button "Ask the product"
  - button "Switch to the light theme"
  - link "Sign out":
    - /url: /auth/logout`,
};
/** The product's own pages, which have no button to ask it. */
const A_ROOM = {
  desktop: `- banner:
  - link "BeeverForge — the floor":
    - /url: /
    - text: Floor
  - button "harbour-ledger — choose another line": harbour-ledger
  - navigation "Pages of harbour-ledger":
    - link "Line":
      - /url: /p/harbour-ledger
    - link "Board":
      - /url: /p/harbour-ledger/board
    - link "Logs":
      - /url: /p/harbour-ledger/logs
    - link "Costs":
      - /url: /p/harbour-ledger/costs
    - link "Room":
      - /url: /p/harbour-ledger/product
    - link "Requirements":
      - /url: /p/harbour-ledger/product/requirements
  - text: "Your role on harbour-ledger: Viewer"
  - status: live
  - text: Vera
  - link "Sign out":
    - /url: /auth/logout
  - button "Switch to the light theme"
  - button "Find Ctrl K"`,
  phone: onLine,
  more: `- dialog "More":
  - heading "More" [level=2]
  - text: Signed in as Vera
  - link "The floor":
    - /url: /
  - button "Switch to the light theme"
  - link "Sign out":
    - /url: /auth/logout`,
};

interface Recorded {
  /** The address it lands on. */
  at: string;
  title: string;
  bar: { desktop: string; phone: (current: string) => string; more: string };
  /** The page a phone's bar names as the one this is. */
  current?: string;
}
const RECORDED: Record<string, Recorded> = {
  "/": { at: "/", title: "BeeverForge", bar: FLOOR },
  "/p/$project": { at: "/p/harbour-ledger", title: "harbour-ledger · BeeverForge", bar: A_LINE, current: "Line" },
  "/p/$project/board": { at: "/p/harbour-ledger/board", title: "Board · harbour-ledger · BeeverForge", bar: A_LINE, current: "Board" },
  "/p/$project/card/$ref": { at: "/p/harbour-ledger/board", title: "Board · harbour-ledger · BeeverForge", bar: A_LINE, current: "Board" },
  "/p/$project/pr/$ref": { at: "/p/harbour-ledger/board", title: "Board · harbour-ledger · BeeverForge", bar: A_LINE, current: "Board" },
  "/p/$project/preview/$ref": { at: "/p/harbour-ledger/board", title: "Board · harbour-ledger · BeeverForge", bar: A_LINE, current: "Board" },
  "/p/$project/logs": { at: "/p/harbour-ledger/logs", title: "Logs · harbour-ledger · BeeverForge", bar: A_LINE, current: "Logs" },
  "/p/$project/logs/$issue": { at: "/p/harbour-ledger/logs/1", title: "Log of #1 · harbour-ledger · BeeverForge", bar: A_LINE, current: "Logs" },
  "/p/$project/costs": { at: "/p/harbour-ledger/costs", title: "Costs · harbour-ledger · BeeverForge", bar: A_LINE, current: "Costs" },
  "/p/$project/costs/tasks": { at: "/p/harbour-ledger/costs/tasks", title: "Tasks that went badly · harbour-ledger · BeeverForge", bar: A_LINE, current: "Costs" },
  "/p/$project/costs/tasks/$ref": { at: "/p/harbour-ledger/costs/tasks/1", title: "Task #1 · harbour-ledger · BeeverForge", bar: A_LINE, current: "Costs" },
  "/p/$project/product": { at: "/p/harbour-ledger/product", title: "Room · harbour-ledger · BeeverForge", bar: A_ROOM, current: "Room" },
  "/p/$project/product/requirements": { at: "/p/harbour-ledger/product/requirements", title: "Requirements · harbour-ledger · BeeverForge", bar: A_ROOM, current: "Requirements" },
  // These name no line, and open the last one that was.
  "/board": { at: "/p/harbour-ledger/board", title: "Board · harbour-ledger · BeeverForge", bar: A_LINE, current: "Board" },
  "/costs": { at: "/p/harbour-ledger/costs", title: "Costs · harbour-ledger · BeeverForge", bar: A_LINE, current: "Costs" },
  "/product": { at: "/p/harbour-ledger/product", title: "Room · harbour-ledger · BeeverForge", bar: A_ROOM, current: "Room" },
  "/logs": { at: "/logs", title: "All runs · BeeverForge", bar: FLOOR },
  "/logs/$project": { at: "/p/harbour-ledger/logs", title: "Logs · harbour-ledger · BeeverForge", bar: A_LINE, current: "Logs" },
  "/logs/$project/$issue": { at: "/p/harbour-ledger/logs/1", title: "Log of #1 · harbour-ledger · BeeverForge", bar: A_LINE, current: "Logs" },
  "/product/$project": { at: "/p/harbour-ledger/product", title: "Room · harbour-ledger · BeeverForge", bar: A_ROOM, current: "Room" },
};
/** What tells somebody to sign out where the floor is refused, by the address that says it. No other page does. */
const TOLD: Record<string, string[]> = {
  "/": ["Refused — this browser is signed in as Vera, which may not read the floor — sign out (top right) to use another identity"],
  "/p/harbour-ledger": ["Refused — this browser is signed in as Vera, which may not read the floor — sign out (top right) to use another identity"],
};

/** Signs in on the core that has a sign-in page, and answers `whoami` as it does without what it says of the deployment.
 *  The list of lines is asked of that core once for them all: it takes seconds over it, and each page asks. */
async function unsaid(page: Page) {
  await asViewer(page);
  const answer = async (path: string) => (await page.request.get(VIEWERS_CORE + path)).json() as Promise<Record<string, unknown>>;
  const [said, lines] = [await answer("/api/v1/whoami"), await answer("/api/v1/projects")];
  expect(Object.keys(said), "the core says something to take out").toContain("logout_ends");
  for (const field of UNSAID) delete said[field];
  await page.route("**/api/v1/whoami", (route) => route.fulfill({ json: said }));
  await page.route((url) => url.pathname === "/api/v1/projects", (route) => route.fulfill({ json: lines }));
}

const where = (page: Page) => {
  const { pathname, search } = new URL(page.url());
  return pathname + search;
};
/** A part of the bar as it is written above: without the panel's own origin, and without how the streams are, which the
 *  status has for a name and which is another from one moment to the next. */
const drawn = async (page: Page, part: ReturnType<Page["locator"]>) => (await part.ariaSnapshot()).replaceAll(new URL(page.url()).origin, "").replace(/'?status "[^"]*"'?/, "status");
const barOf = async (page: Page) => ({ at: where(page), title: await page.title(), bar: await drawn(page, page.getByRole("banner")) });

test("each page of the router has its bar written down", () => {
  expect(Object.keys(RECORDED).sort()).toEqual(routed().sort());
});

for (const [on, width] of [["desktop", 1440], ["phone", 390]] as const) {
  test(`every page's bar, title and address are as they were, on a ${on}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await unsaid(page);
    for (const [path, { at, title, bar, current = "" }] of Object.entries(RECORDED)) {
      await test.step(path, async () => {
        await openPath(page, path, LINE);
        await expect.poll(() => barOf(page), { message: `the bar of ${path}`, intervals: [50, 100] }).toEqual({ at, title, bar: on === "phone" ? bar.phone(current) : bar.desktop });
        if (on === "desktop") return;
        await page.getByRole("banner").getByRole("button", { name: "More" }).click();
        const more = page.getByRole("dialog", { name: "More" });
        await expect.poll(() => drawn(page, more), { message: `what is under More on ${path}`, intervals: [50, 100] }).toBe(bar.more);
      });
    }
    await signOut(page);
  });
}

test("the sentences that tell somebody to sign out are as they were, on every page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await unsaid(page);
  // The whole floor's verdict, and a line's.
  await page.route((url) => /^\/api\/v1\/floor(\/|$)/.test(url.pathname), (route) => route.fulfill({ status: 403, json: { detail: "the floor is not yours to read" } }));
  const asking = new Set<unknown>();
  page.on("request", (r) => void (new URL(r.url()).pathname.endsWith("/stream") || asking.add(r)));
  for (const done of ["requestfinished", "requestfailed"] as const) page.on(done as "requestfinished", (r) => void asking.delete(r));

  for (const at of new Set(Object.values(RECORDED).map((one) => one.at))) {
    await test.step(at, async () => {
      await page.goto(at, { waitUntil: "commit" });
      // The page's own code has come, and all it asked for is drawn.
      await expect(page.locator("main").getByRole("heading").first()).toBeVisible();
      await expect
        .poll(async () => {
          const before = asking.size;
          await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          return before + asking.size;
        }, { intervals: [50, 100], message: `what ${at} asked for` })
        .toBe(0);
      const told = await page.evaluate(() => {
        const bar = document.querySelector("header")!;
        const own = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(" ");
        return [...document.querySelectorAll("body *")]
          .filter((el) => !bar.contains(el) && (el as HTMLElement).checkVisibility({ visibilityProperty: true }) && /\bsign(ed|ing)?[ -]out\b|\bclose (this|the|your) session\b/i.test(own(el)))
          .map((el) => el.textContent!.replace(/\s+/g, " ").trim());
      });
      expect(told, at).toEqual(TOLD[at] ?? []);
    });
  }
  await signOut(page);
});
