// BeeverForge/beeverforge-panel#315 (#225, slice b). What only a browser can say of the conversation:
// where the ask is drawn and whether a reader who left it finds it again, how long a line is, and what
// becomes of a message sent while the connection is down. THE LINES AND THE PROPOSAL ARE THE TEST'S, told
// in the core's shapes (`api/product_chat.py`): the stage's panel is open, and the core offers its buttons
// to a person it can name. Every other promise of the slice is held by the unit tests of
// `src/features/product/Conversation.test.tsx`.
import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { bubbles, type Frame, newConversation, productStream } from "../conversation";
import { expect, test } from "../test";

const PRODUCT = "tidepool-mobile";
const thread = (page: Page) => page.getByRole("log", { name: /^Conversation with / });
const waiting = (page: Page) => page.getByRole("group", { name: "Waiting for your answer" });
const pill = (page: Page) => page.getByRole("button", { name: /waits for your answer$/ });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const words = (n: number) => Array.from({ length: n }, (_, i) => ["the", "report", "counts", "each", "open", "invoice", "once"][i % 7]).join(" ");

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const agent = (id: string, text: string, minutes: number): Frame => ({ id, role: "agent", actor: "Nina", text, ts: ago(minutes), in_reply_to: `m-${id}`, mine: false });
const person = (id: string, text: string, minutes: number): Frame => ({ id, role: "person", actor: "you", text, ts: ago(minutes), in_reply_to: "", mine: true });

/** A conversation that holds `turns`, whatever the core has of it. */
async function holding(page: Page, turns: Frame[]) {
  const stream = await productStream(page);
  stream.toPage = (f) => (f.kind === "history" ? { ...f, turns, staged: null, earlier: "" } : f);
  const box = await newConversation(page, PRODUCT);
  await expect.poll(() => stream.connections > 0 && stream.historyOn === stream.connections).toBe(true);
  return { stream, box };
}

const STAGED = { token: "e2e|315", approve: "Confirm and record", reject: "Do not record", proposal: null };
/** The role asks, and then `after` more lines are said. */
async function asks(page: Page, after = 0) {
  const held = await holding(page, [person("p1", "I need the totals in the export.", 9)]);
  held.stream.tell({ kind: "reply", seq: 1, id: "1.0", text: "Shall I record it?", type: "answer", in_reply_to: "p1", options: { ...STAGED, typed: "Or say yes, and I record it." }, final: true });
  held.stream.tell({ kind: "staged", staged: STAGED });
  await expect(waiting(page)).toBeVisible();
  for (let n = 0; n < after; n++) held.stream.tell({ kind: "reply", seq: n + 2, id: `${n + 2}.0`, text: `Line ${n + 1}, about something else.`, type: "answer", in_reply_to: `q${n}`, options: null, final: true });
  return held;
}

test("the ask is printed on the reply that asked, and keeps what the server said of the answer", async ({ page }) => {
  await asks(page, 2);
  const asked = bubbles(page, "agent", "Shall I record it?");
  await expect(asked.getByRole("button")).toHaveText(["Confirm and record", "Do not record"]);
  await expect(bubbles(page, "agent", "Line 2, about something else.").getByRole("button")).toHaveCount(0);
  // Under the message, with nothing between the two but the notch that points at it.
  const strip = (await waiting(page).boundingBox())!;
  const said = (await asked.getByText("Shall I record it?").boundingBox())!;
  expect(strip.y).toBeGreaterThan(said.y + said.height);
  expect(strip.y - (said.y + said.height)).toBeLessThan(40);

  await page.route("**/api/act/product_answer", (route) => route.fulfill({ json: { ok: true, message: "Recorded: a proposed requirement.", code: "", data: {} } }));
  await asked.getByRole("button", { name: "Confirm and record" }).click();
  await expect(asked.getByRole("group", { name: "Your answer" })).toContainText("Recorded: a proposed requirement.");
  await expect(asked.getByRole("group", { name: "Your answer" })).toHaveAttribute("data-state", "recorded");
  await expect(asked.getByRole("group", { name: "Your answer" })).toBeFocused();
  await expect(waiting(page)).toHaveCount(0);
});

test("a pill leads back to an ask that was scrolled away, and goes once it is in view", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await asks(page, 30);
  await expect(bubbles(page, "agent", "Line 30, about something else.")).toBeInViewport();
  await expect(waiting(page)).not.toBeInViewport();
  await expect(pill(page)).toBeVisible();
  await pill(page).click();
  await expect(waiting(page)).toBeInViewport({ ratio: 1 });
  await expect(waiting(page)).toBeFocused();
  await expect(pill(page)).toHaveCount(0);
});

test("a long answer opens and closes in place", async ({ page }) => {
  await holding(page, [...Array.from({ length: 6 }, (_, n) => agent(`a${n}`, `${words(60)}.`, 20 - n)), agent("long", `${words(110)}.\n\n${words(150)}.\n\n${words(150)} end.`, 2)]);
  const open = page.getByRole("button", { name: "Read the rest of the answer" });
  await expect(open).toBeInViewport();
  await expect(page.getByText("about 301 more words")).toBeVisible();
  const cut = await open.evaluate((el) => el.getBoundingClientRect().top);
  await open.press("Enter");
  const close = page.getByRole("button", { name: "Show less" });
  await expect(close).toBeFocused();
  await close.scrollIntoViewIfNeeded();
  const before = await close.evaluate((el) => el.getBoundingClientRect().top);
  await close.press("Enter");
  await expect(open).toBeFocused();
  // Where the hand is: at the button that closed it, or as far down as the thread still goes.
  const after = await open.evaluate((el) => el.getBoundingClientRect().top);
  expect(after).toBeGreaterThanOrEqual(Math.min(before, cut) - 2);
  await expect(open).toBeInViewport();
});

for (const width of [1440, 1024]) {
  test(`a line of prose holds about 75 characters at ${width}px, and a reply is drawn as it was written`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await holding(page, [person("p1", "First line.\nSecond line.", 3), agent("a1", `${words(80)}\n\nOne line.\nThe next.\n\n- a thing\n- another`, 2)]);
    const reply = page.getByRole("main").locator('[data-who="agent"]').first();
    /** The characters of the paragraph's first line, told by where each is drawn. */
    const held = await reply.locator("p").first().evaluate((p) => {
      const text = p.firstChild as Text;
      const at = document.createRange();
      let top: number | null = null;
      for (let i = 0; i < text.length; i++) {
        at.setStart(text, i);
        at.setEnd(text, i + 1);
        const y = at.getBoundingClientRect().top;
        top ??= y;
        if (y > top + 4) return i;
      }
      return text.length;
    });
    expect(held).toBeGreaterThanOrEqual(66);
    expect(held).toBeLessThanOrEqual(84);
    const lines = (text: string) => reply.getByText(text).evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(await lines("One line.")).toBe(2);
    await expect(reply.getByRole("listitem")).toHaveText(["a thing", "another"]);
    const mine = bubbles(page, "me", "First line.").locator("p");
    expect(await mine.evaluate((el) => el.getClientRects()[0]!.height)).toBeGreaterThan(50);
  });
}

test("a message sent while the connection is down waits in the thread, and goes when it is back", async ({ page }) => {
  let down = false;
  const said: Frame[] = [];
  let live: { close: () => Promise<void> } | null = null;
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
    if (down) return void ws.close();
    const server = ws.connectToServer();
    live = ws;
    ws.onMessage((data) => {
      const f = JSON.parse(String(data)) as Frame;
      if (f.kind === "say") said.push(f);
      server.send(data);
    });
  });
  const box = await newConversation(page, PRODUCT);
  const connection = page.getByRole("group", { name: "The connection" });
  await expect(thread(page)).toBeVisible();
  await expect(connection).toHaveCount(0);
  await expect(page.getByRole("main").locator("header").getByRole("status")).toHaveText("");

  down = true;
  await live!.close();
  await expect(connection).toBeVisible();
  await expect(box).toBeEnabled();
  await box.fill("Are the tide tables in the next release?");
  await box.press("Enter");
  const mine = bubbles(page, "me", "Are the tide tables in the next release?");
  await expect(mine).toContainText("Waits to send");
  await expect(box).toHaveValue("");
  await expect(box).toBeEnabled();
  await expect(page.getByRole("region", { name: "Notifications" }).locator('[data-tone="alarm"]').filter({ hasText: "Not sent" })).toHaveCount(0);
  expect(said).toHaveLength(0);

  down = false;
  await expect.poll(() => said.length, { timeout: 40_000 }).toBe(1);
  await expect(mine).not.toContainText("Waits to send");
  await expect(mine).not.toContainText("sending…");
  await expect(connection).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test(`the ask, its pill and a cut answer have no serious accessibility violation in ${theme}`, async ({ page }) => {
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    const { stream } = await asks(page);
    stream.tell({ kind: "reply", seq: 2, id: "2.0", text: `${words(110)}.\n\n${words(90)}.`, type: "answer", in_reply_to: "q", options: null, final: true });
    await expect(page.getByRole("button", { name: "Read the rest of the answer" })).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
    await page.route("**/api/act/product_answer", (route) => route.fulfill({ status: 403, json: { ok: false, detail: "only an approver of this product says yes" } }));
    await waiting(page).getByRole("button", { name: "Confirm and record" }).click();
    await expect(waiting(page)).toContainText("Refused");
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the ask fits the screen, and its buttons and the pill are a finger tall", async ({ page }) => {
    await asks(page, 20);
    await expect(pill(page)).toBeVisible();
    expect((await pill(page).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await pill(page).tap();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await sideways(page), `${width}px`).toBeLessThanOrEqual(0);
      const strip = (await waiting(page).boundingBox())!;
      expect(strip.x + strip.width, `${width}px`).toBeLessThanOrEqual(width);
      for (const button of await waiting(page).getByRole("button").all()) expect((await button.boundingBox())!.height, `${width}px`).toBeGreaterThanOrEqual(43.5);
    }
  });
});
