// BeeverForge/beeverforge-panel#318: the product room as it is when it has nothing to show, checked by axe with ALL
// its rules, best practices included, and not only the serious ones. The four states a room is in without its
// content, each on the whole room at once: the conversation, the conversations and every view of the panel. THE
// ANSWERS ARE THE TEST'S, in the core's shapes, because the stage's world is a room at work.
import type { Locator, Page } from "@playwright/test";
import { violations } from "../a11y";
import { bubbles, newConversation, productStream, productView, viewButton } from "../conversation";
import { expect, test } from "../test";

const ROOM = "/p/harbour-ledger/product";
const VIEWS = ["For you", "Requirements", "Cards", "Documents", "System"] as const;
const WHY = "only the owner of this product may open it";

type State = "empty" | "loading" | "failed" | "refused";

/** What each read of the room holds with nothing in it, as the core answers it. */
const NOTHING: Record<string, unknown> = {
  product_sessions: { sessions: [], room: {}, agent: "Nina", keyed: true },
  product_agenda: { about: "What waits between you and the product role, and since when.", empty: "Nothing waits on you or on the role.", items: [] },
  product_requirements: { requirements: [], findings: [] },
  product_board: { cards: [] },
  product_status: { requirements: 0 },
};

/** Has every read of the room, and its conversation, come to `state`. What the shell reads is the core's. */
async function roomIn(page: Page, state: State) {
  const reads = (url: URL) => /^\/api\/(act\/product_|v1\/product\/[^/]+\/|product\/[^/]+\/)/.test(url.pathname);
  await page.route(reads, async (route) => {
    // Never answered: the test lets go of it as it ends (e2e/test.ts).
    if (state === "loading") return;
    if (state === "failed") return route.fulfill({ status: 500, json: { detail: "the product's repository did not answer" } });
    if (state === "refused") return route.fulfill({ status: 403, json: { detail: WHY } });
    const path = new URL(route.request().url()).pathname;
    const name = path.split("/").at(-1)!;
    if (path.startsWith("/api/act/")) return route.fulfill({ json: { ok: true, message: "", code: "", data: NOTHING[name] ?? {} } });
    if (name === "documents") return route.fulfill({ json: { checked_at: new Date().toISOString(), documents: [], documents_internal: [], unreadable: [], unreadable_internal: [], listed_all: true, read: 0 } });
    if (name === "system") return route.fulfill({ json: { state: "absent", why: "No system map is published yet." } });
    return route.fallback();
  });
  if (state !== "empty")
    await page.route(
      (url) => url.pathname === "/api/v1/may",
      async (route) => {
        if (state === "loading") return;
        if (state === "failed") return route.fulfill({ status: 500, json: { detail: "the grants could not be read" } });
        const response = await route.fetch();
        const said = (await response.json()) as { actions?: Record<string, object> };
        await route.fulfill({ response, json: { ...said, actions: Object.fromEntries(Object.keys(said.actions ?? {}).map((name) => [name, { allowed: false, why: WHY }])) } });
      },
    );
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
    if (state === "failed") return void ws.close();
    ws.onMessage((data) => {
      const { kind } = JSON.parse(String(data)) as { kind: string };
      if (kind !== "subscribe" || state === "loading") return;
      const tell = (frame: object) => ws.send(JSON.stringify(frame));
      if (state === "refused") return tell({ kind: "refused", why: WHY });
      tell({ kind: "subscribed", private: false, room: true, session: "" });
      tell({ kind: "history", turns: [], staged: null, earlier: "" });
      tell({ kind: "presence", state: "idle", ahead: 0, stage: null });
    });
  });
}

/** What says the state in the conversation, and what says it in a view: read before axe is, so that what it
 *  measures is the state and not the moment before it. */
const SAYS: Record<State, { room: (page: Page) => Promise<void>; view: RegExp | null }> = {
  empty: { room: (page) => expect(page.getByText("Nobody has said anything in the room yet.")).toBeVisible(), view: /Nothing waits on you|Nothing is written down yet|No open cards|holds no document yet|No system map is published yet/ },
  loading: { room: (page) => expect(page.getByRole("textbox", { name: /^Message / })).toHaveAttribute("aria-busy", "true"), view: null },
  failed: { room: (page) => expect(page.getByRole("group", { name: "The connection" })).toBeVisible(), view: /did not answer/ },
  refused: { room: (page) => expect(page.getByRole("log").getByText(WHY)).toBeVisible(), view: new RegExp(WHY) },
};

for (const theme of ["dark", "light"] as const) {
  for (const state of Object.keys(SAYS) as State[]) {
    test(`a room that is ${state} breaks no rule of axe's in ${theme}, with each view open, and has one main landmark`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await page.addInitScript(() => localStorage.setItem("bf.prod.room", "1"));
      await roomIn(page, state);
      await page.goto(ROOM);
      await SAYS[state].room(page);
      await expect.poll(() => page.locator("html").getAttribute("data-theme")).toBe(theme === "light" ? "light" : null);
      const found: Record<string, string[]> = {};
      const check = async (where: string) => {
        await expect(page.locator("main, [role=main]"), where).toHaveCount(1);
        const broken = await violations(page);
        if (broken.length) found[where] = broken;
      };
      await check("the conversation");
      for (const name of VIEWS) {
        const view = await productView(page, name);
        if (SAYS[state].view) await expect(view.getByText(SAYS[state].view!).first()).toBeVisible();
        await check(name);
      }
      // A phone's: the views are sheets over the conversation.
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByRole("button", { name: "Back to the conversation" })).toBeVisible();
      await check("System, on a phone");
      await page.getByRole("button", { name: "Back to the conversation" }).click();
      await SAYS[state].room(page);
      await check("the conversation, on a phone");
      await page.getByRole("button", { name: "Show the conversations" }).click();
      await expect(page.getByRole("complementary", { name: "Conversations" })).toBeVisible();
      await check("the conversations, on a phone");
      expect(found).toEqual({});
    });
  }
}
// Forced colours (Windows' contrast themes) take away every background, and what only a background says goes with it.
test("with forced colours, the conversation and the view that are open are marked, and a message has an edge", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  const stream = await productStream(page);
  const box = await newConversation(page, "harbour-ledger");
  await productView(page, "Requirements");
  const edges = (at: Locator) => at.evaluate((el) => (({ borderLeftWidth, borderBottomWidth }) => [parseFloat(borderLeftWidth), parseFloat(borderBottomWidth)])(getComputedStyle(el)));
  const rail = page.getByRole("complementary", { name: "Conversations" });
  const [open] = await edges(rail.locator("button[aria-current]"));
  const [other] = await edges(rail.getByRole("button", { name: /# Project room/ }));
  expect(open! - other!, "the open conversation looks like any other").toBeGreaterThanOrEqual(3);
  const [, pressed] = await edges(viewButton(page, "Requirements"));
  const [, not] = await edges(viewButton(page, "Cards"));
  expect(pressed! - not!, "the open view's button looks like any other").toBeGreaterThanOrEqual(3);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await box.fill("Is it built?");
  await box.press("Enter");
  const [edge] = await edges(bubbles(page, "me", "Is it built?").locator("p"));
  expect(edge, "a message has no edge").toBeGreaterThan(0);
});