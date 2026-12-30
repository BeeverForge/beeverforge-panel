// The product beside the conversation: its requirements, what waits on the person, its documents,
// its cards and its system map. These carry the promises the core's guards hold `panel.html` to
// (#16, slice c); each test names the core's file it carries. The reads are the stage's own (the
// core at `contract/core-ref`); where its world does not hold a state (a document the role could not
// read, a card a person may queue) the core's answer is written into what the page reads, in the
// core's shape.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Locator, type Page, type Route } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect, test } from "../test";
import { bubbles, type Frame, productStream, productView, type ProductView, viewButton } from "../conversation";

const PRODUCT = "harbour-ledger";
const HOSTILE = "<img src=x onerror=alert(1)>";
/** One part of the product beside the conversation, opened as a person opens it: a view of the
 *  panel since #225 (`productView`, the one place that knows how the page lays them out). */
const part = (page: Page, name: ProductView) => productView(page, name);
/** The hostile value drawn as an image: it is one only if it became HTML. */
const hostileImage = (page: Page) => page.locator("img[src='x']");
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`);
/** The conversations beside the one open: the room, one's own, and a new one. */
const rail = (page: Page) => page.getByRole("complementary", { name: "Conversations" });
const pathOf = (url: string) => new URL(url).pathname;

/** Every path the page asked for, in order, from the moment this is called. */
function asked(page: Page) {
  const paths: string[] = [];
  page.on("request", (r) => paths.push(pathOf(r.url())));
  return paths;
}

/** The read at `path`, as the server answered it, changed by `edit`. */
async function edited(page: Page, path: string | RegExp, edit: (body: Frame) => Frame) {
  await page.route((url) => (typeof path === "string" ? url.pathname === path : path.test(url.pathname)), async (route: Route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: edit(((await res.json().catch(() => ({}))) ?? {}) as Frame) });
  });
}

/** A product owner, whose it is to settle a requirement and to have it broken down. The stage's administrator is
 *  none, and the core says so in `/api/v1/may`: of these three acts the test answers, over what the core says of
 *  the rest (#335). */
const asProductOwner = (page: Page) =>
  edited(page, "/api/v1/may", (body) => ({ ...body, actions: { ...(body.actions as Frame), ...Object.fromEntries(["product_accept", "product_break_down", "product_drop"].map((name) => [name, { allowed: true }])) } }));

/** No script ran and no image the data named was drawn: the alert would be a dialog. */
function noScript(page: Page) {
  const dialogs: string[] = [];
  page.on("dialog", (d) => void (dialogs.push(d.message()), d.dismiss()));
  return dialogs;
}

// ── requirements ─────────────────────────────────────────────────────────────────────────────────

// Core: tests/test_a_front_not_filed_stays_where_the_requirement_is.py (the rows read again after a
// breakdown; what was not filed is not drawn yet: see the pull request).
test("a breakdown asked from the room reads the requirements again", async ({ page }) => {
  await asProductOwner(page);
  // Answered here as the core does when it filed: a real breakdown would leave cards on the line's board.
  await page.route("**/api/act/product_break_down", (r) => r.fulfill({ json: { ok: true, message: "Filed 2 cards for requirement 1.", data: {} } }));
  await page.goto(`/p/${PRODUCT}/product`);
  const row = (await part(page, "Requirements")).getByRole("listitem").filter({ hasText: "Finance can download the week's reconciled lines" });
  await expect(row).toBeVisible();
  const paths = asked(page);
  await row.getByRole("button", { name: "Break down…" }).click();
  const question = row.getByRole("group", { name: "Break requirement 1 down into work?" });
  await expect(question).toContainText("into Backlog");
  expect(paths, "cards were filed before the person said yes").not.toContain("/api/act/product_break_down");
  await question.getByRole("button", { name: "File the cards" }).click();
  await expect.poll(() => paths.indexOf("/api/act/product_break_down")).toBeGreaterThanOrEqual(0);
  await expect.poll(() => paths.slice(paths.indexOf("/api/act/product_break_down")).includes("/api/act/product_requirements"), { message: "the rows were not read again after the breakdown" }).toBe(true);
});

// Core: tests/test_a_front_not_filed_stays_where_the_requirement_is.py (what was not filed, on the
// room's row beside the retry, #265)
test("the room's row, where a breakdown is retried, says which fronts its last breakdown left out", async ({ page }) => {
  await asProductOwner(page);
  const LEFT = [
    { front: "Export the audit trail", why: "the review refused the card: it has no criterion", found: "no acceptance criterion" },
    { front: "Mail the export to finance", why: "the breakdown ran out of time" },
  ];
  await edited(page, "/api/act/product_requirements", (body) => {
    const data = body.data as { requirements?: Frame[] } | undefined;
    for (const r of data?.requirements ?? []) if (r.number === 1) r.filed = { cards: [], not_filed: LEFT.length, left_out: LEFT };
    return body;
  });
  await page.goto(`/p/${PRODUCT}/product`);
  const rows = (await part(page, "Requirements")).getByRole("listitem");
  const row = rows.filter({ hasText: "Finance can download the week's reconciled lines" });
  await expect(row.getByText(/2 not filed by the last breakdown/)).toBeVisible();
  await expect(row.getByRole("button", { name: "Break down…" })).toBeVisible();
  await row.getByText("why", { exact: true }).click();
  for (const f of LEFT) await expect(row).toContainText(`${f.front} — ${f.why}`);
  // what the checks found stands beside the reason, where the server sent it
  await expect(row).toContainText(`${LEFT[0]!.why} · ${LEFT[0]!.found}`);
  // a row none was left out of says nothing of it
  await expect(rows.filter({ hasNotText: "Finance can download the week's reconciled lines" }).getByText(/not filed/)).toHaveCount(0);
});

// Core: tests/test_the_requirements_tab_says_what_each_status_allows.py (#370). What each status
// allows is the vocabulary's `requirement_statuses`, read from the stage's core: the room draws each
// row's buttons and the legend from it, and has no rule of its own for a status.
test("the room's Requirements offer what each status allows, as the core's vocabulary says it, and a legend says what each means", async ({ page }) => {
  await asProductOwner(page);
  const words = ((await (await page.request.get("/api/v1/vocabulary")).json()) as { requirement_statuses: { status: string; meaning: string; allows: string; acts: string[] }[] }).requirement_statuses;
  const offered = (acts: string[]) => ["Ask", ...(acts.includes("product_break_down") ? [/^Break down/] : []), ...(acts.includes("product_accept") ? ["Accept"] : []), ...(acts.includes("product_drop") ? ["Drop"] : [])];
  // THE SEED DOES NOT HOLD A REQUIREMENT OF EVERY STATUS, so the read's rows are given one each,
  // in turn: every status the vocabulary names, then one it does not (`archived`), written into the read
  // the way the core would send it. What each row must offer is still the vocabulary's, read above.
  const statuses = [...words.map((w) => w.status), "archived"];
  await edited(page, "/api/act/product_requirements", (body) => {
    const data = body.data as { requirements?: Frame[] } | undefined;
    (data?.requirements ?? []).forEach((r, i) => (r.status = statuses[i % statuses.length]!));
    return body;
  });
  await page.goto(`/p/${PRODUCT}/product`);
  const view = await part(page, "Requirements");
  const rows = view.locator("li[data-status]");
  await expect(rows.first()).toBeVisible();
  const seen = new Set<string>();
  for (const row of await rows.all()) {
    const status = (await row.getAttribute("data-status"))!;
    seen.add(status);
    const buttons = row.getByRole("button");
    const wanted = offered(words.find((w) => w.status === status)?.acts ?? []);
    await expect(buttons, `${status} offers what the vocabulary allows`).toHaveCount(wanted.length);
    for (const [i, name] of wanted.entries()) await expect(buttons.nth(i)).toHaveText(name);
  }
  // every kind of row was there to be checked: one a person cannot act on, and the unnamed one
  for (const status of statuses) expect(seen.has(status), `no ${status} row to check`).toBe(true);

  const legend = view.getByLabel("What each status means and allows");
  for (const w of words) {
    await expect(legend).toContainText(w.status);
    await expect(legend).toContainText(`${w.meaning}. Allows: ${w.allows}.`);
  }
});

// Core: tests/test_a_front_not_filed_stays_where_the_requirement_is.py (what was not filed, on the
// requirement's own page)
test("a requirement's own page says which fronts its last breakdown left out, and why", async ({ page }) => {
  const LEFT = [
    { front: "Export the audit trail", why: "the review refused the card: it has no criterion", found: "no acceptance criterion" },
    { front: "Mail the export to finance", why: "the breakdown ran out of time" },
  ];
  await edited(page, "/api/act/product_requirements", (body) => {
    const data = body.data as { requirements?: Frame[] } | undefined;
    for (const r of data?.requirements ?? []) if (r.number === 1) r.filed = { cards: [], not_filed: LEFT.length, left_out: LEFT };
    return body;
  });
  await page.goto(`/p/${PRODUCT}/product/requirements`);
  await page.getByRole("list", { name: "Requirements valid today" }).getByRole("button", { name: /^REQ-0001/ }).click();
  const detail = page.getByRole("region", { name: "REQ-0001 in detail" });
  await expect(detail.getByText(/did not file these 2 fronts/)).toBeVisible();
  for (const f of LEFT) {
    const item = detail.getByRole("listitem").filter({ hasText: f.front });
    await expect(item, `${f.front} is not said`).toBeVisible();
    await expect(item).toContainText(f.why);
    if (f.found) await expect(item).toContainText(f.found);
  }
});

// Core: tests/test_the_product_role_lives_outside_slack.py
test.describe("a requirements read the server refuses", () => {
  for (const said of ["The requirements directory is missing.", HOSTILE]) {
    test(`is said in its words, as text: ${said.startsWith("<") ? "a hostile sentence" : said}`, async ({ page }) => {
      const dialogs = noScript(page);
      await page.route("**/api/act/product_requirements", (r) => r.fulfill({ json: { ok: false, message: said, data: {} } }));
      await page.goto(`/p/${PRODUCT}/product`);
      await expect((await part(page, "Requirements")).getByText(said, { exact: true })).toBeVisible();
      await expect(hostileImage(page)).toHaveCount(0);
      expect(dialogs).toEqual([]);
    });
  }

  test("that says nothing is still said as not read, never as nothing written", async ({ page }) => {
    // The core's own shape for a refusal with no sentence (`test_requirements_panel_keeps_the_actions_diagnosis_and_findings`).
    await page.route("**/api/act/product_requirements", (r) => r.fulfill({ json: { ok: false, message: "", data: {} } }));
    await page.goto(`/p/${PRODUCT}/product`);
    const requirements = await part(page, "Requirements");
    // A read that failed is said as one (the page's alarm note is a status).
    await expect(requirements.getByRole("status")).toBeVisible();
    await expect(requirements.getByText("Nothing is written down yet")).toHaveCount(0);
  });
});

// ── For you and Cards: read when opened and when asked, never on a clock ────────────────────────

// Core: tests/test_events_and_the_agenda.py. The core's page read the agenda when it opened
// (`bootProduct`); so does this one since #225, for the count in the conversation's head.
test("For you draws the agenda, read when the page opens and never on a clock", async ({ page }) => {
  // The stage's agenda waits on nobody, so the agenda drawn is the core's shape with two items in it
  // (`product/agenda.py`, as the core's own test of the page builds one).
  const AGENDA = {
    about: "What waits between you and the product role, and since when.",
    empty: "Nothing waits on you or on the role.",
    items: [
      { direction: "awaited", what: "Which week should the export start from?", said: "a decision from you", chip: "awaited from you", when: "since 2026-12-01" },
      { direction: "owed", what: "The duplicate-invoice flag, for you to try", said: "a change for you to try", chip: "owed to you", when: "since 2026-12-03" },
    ],
  };
  await edited(page, "/api/act/product_agenda", (body) => ({ ...body, ok: true, data: { ...((body.data as Frame | undefined) ?? {}), ...AGENDA } }));
  await page.clock.install();
  const paths = asked(page);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect(page.getByLabel(/^Message /)).toBeVisible();
  // Counted in the conversation's head, before anything is opened.
  await expect(viewButton(page, "For you")).toHaveAccessibleName(`For you ${AGENDA.items.length} waiting`);
  await expect.poll(() => paths.filter((p) => p === "/api/act/product_agenda").length).toBe(1);
  const pending = await part(page, "For you");
  // In the server's own words: what the list is about, and each item with what it is and whose move.
  await expect(pending.getByText(AGENDA.about)).toBeVisible();
  for (const item of AGENDA.items) {
    const drawn = pending.getByRole("listitem").filter({ hasText: item.what });
    await expect(drawn, `${item.what} is not drawn`).toBeVisible();
    await expect(drawn).toContainText(item.chip);
  }
  await page.clock.runFor(10 * 60_000);
  expect(paths.filter((p) => p === "/api/act/product_agenda"), "the agenda was read on a clock").toHaveLength(1);
});

// Core: tests/test_accepting_what_the_code_already_does_files_nothing.py (#102): the yes says what it does
test("accepting a requirement read from the code says no work is filed, and the button says how many are written down", async ({ page }) => {
  await asProductOwner(page);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect(viewButton(page, "Requirements")).toHaveAccessibleName(/^Requirements \d+ written down$/);
  const requirements = await part(page, "Requirements");
  const row = requirements.getByRole("listitem").filter({ hasText: "read from the code" });
  const accept = row.getByRole("button", { name: "Accept", exact: true });
  await accept.click();
  // Asked in the requirement's own row (#316), and withdrawn from the keyboard: the focus goes back to
  // the button that asked, and the panel the row is in stays open.
  const question = row.getByRole("group", { name: /^Accept requirement \d+\?$/ });
  await expect(question).toContainText("no work is filed");
  await expect(question.getByRole("button", { name: /^Accept requirement/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await expect(accept).toBeFocused();
  // Dropping asks for its reason there too, and cannot be sent without one.
  await row.getByRole("button", { name: "Drop", exact: true }).press("Enter");
  const drop = row.getByRole("group", { name: /^Drop requirement \d+\?$/ });
  await expect(drop.getByLabel("Why is it dropped?")).toBeFocused();
  await expect(drop.getByRole("button", { name: /^Drop requirement/ })).toBeDisabled();
  await page.keyboard.type("the report it describes is gone");
  await expect(drop.getByRole("button", { name: /^Drop requirement/ })).toBeEnabled();
  expect(await seriousViolations(page)).toEqual([]);
  await drop.getByRole("button", { name: "Cancel" }).click();
  await expect(row.getByRole("button", { name: "Drop", exact: true })).toBeFocused();
});

// The sentence about the product is a read of its own, drawn above the list. Landed once a question was open, it
// pushed the question's yes under the edge of the phone. THE TEST HOLDS THAT READ until the question is open, so what
// comes first is never up to the machine.
test.describe("a question open in Requirements on a phone, before the rest of the sheet has landed", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** Opens it, and says how far its sheet is scrolled. `land` lets the held read through, with `more` after what the
   *  server says. `two` opens another first, on the row above. */
  async function askedEarly(page: Page, height: number, { two = false, more = "" } = {}) {
    await page.setViewportSize({ width: 390, height });
    await asProductOwner(page);
    let go = () => {};
    const held = new Promise<void>((through) => (go = through));
    await page.route("**/api/act/product_status", async (route) => {
      await held;
      const response = await route.fetch();
      const said = (await response.json()) as { message: string };
      await route.fulfill({ response, json: { ...said, message: said.message + more } });
    });
    await page.goto(`/p/${PRODUCT}/product`);
    const sheet = await part(page, "Requirements");
    const above = sheet.getByRole("listitem").filter({ hasText: "Nobody posts into a month finance has closed" });
    const older = above.getByRole("group", { name: /^Accept requirement \d+\?$/ });
    if (two) {
      await above.getByRole("button", { name: "Accept", exact: true }).tap();
      await expect(older).toBeInViewport({ ratio: 1 });
    }
    const row = sheet.getByRole("listitem").filter({ hasText: "read from the code" });
    await row.getByRole("button", { name: "Accept", exact: true }).tap();
    const question = row.getByRole("group", { name: /^Accept requirement \d+\?$/ });
    await expect(question).toBeInViewport({ ratio: 1 });
    const landed = sheet.getByText(/requirements written down/);
    await expect(landed, "the sentence was there before the question").toHaveCount(0);
    const scroll = (to?: number) =>
      question.evaluate((el, to) => {
        let list = el.parentElement!;
        while (getComputedStyle(list).overflowY !== "auto") list = list.parentElement!;
        if (to !== undefined) list.scrollTop = to;
        return list.scrollTop;
      }, to);
    return {
      sheet,
      question,
      older,
      scroll,
      top: async (of = question) => (await of.boundingBox())!.y,
      land: async () => {
        go();
        await expect(landed).toHaveCount(1);
      },
    };
  }

  /** The stream of jobs, lost and back when the test says so: a route cannot cut one that is open. A phone's bar says on
   *  a row of its own that it is lost. */
  async function connection(page: Page) {
    await page.addInitScript(() => {
      class Jobs {
        static readonly CLOSED = 2;
        readyState = 1;
        onopen: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() {
          (window as unknown as { jobs: Jobs }).jobs = this;
          void Promise.resolve().then(() => this.onopen?.());
        }
        addEventListener() {}
        close() {}
      }
      window.EventSource = Jobs as unknown as typeof EventSource;
    });
    const says = async (what: "onopen" | "onerror", word: string) => {
      await page.evaluate((what) => (window as unknown as { jobs: Record<string, () => void> }).jobs[what]!(), what);
      await expect(page.getByRole("banner").getByRole("status")).toHaveText(word);
      // The room measures where it starts before the bar is painted, and not before a test can ask.
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    };
    return { lost: () => says("onerror", "reconnecting"), back: () => says("onopen", "live") };
  }

  // What the bar takes moves the sheet's upper edge and not its lower one. At its end a list that gets taller is scrolled
  // back by the browser too.
  for (const where of ["at its top", "scrolled", "scrolled to its end"] as const) {
    test(`stays where it was as the bar takes a row and gives it back over a sheet ${where}`, async ({ page }) => {
      const { lost, back } = await connection(page);
      const { sheet, question, scroll, top } = await askedEarly(page, where === "scrolled" ? 700 : 844);
      if (where === "scrolled to its end") {
        // A window as tall as leaves 60px to scroll, for the question to be in view there.
        await page.setViewportSize({ width: 390, height: 844 + (await scroll(10_000)) - 60 });
        await scroll(10_000);
      }
      expect((await scroll()) > 0).toBe(where !== "at its top");
      await expect(question).toBeInViewport({ ratio: 1 });
      const [was, started] = [await top(), await top(sheet)];
      for (const [what, happens, taken] of [["lost", lost, true], ["back", back, false]] as const) {
        await happens();
        expect((await top(sheet)) - started > 10, `the bar's row, the connection ${what}`).toBe(taken);
        await expect(question).toBeInViewport({ ratio: 1 });
        expect(Math.abs((await top()) - was), `it moved under the finger, the connection ${what}`).toBeLessThanOrEqual(1);
      }
    });
  }

  // The browser holds the place by itself in a list that is scrolled, and never in one at its top.
  for (const [where, height] of [["at its top", 844], ["scrolled", 700]] as const) {
    test(`stays where it was as the rest lands in a sheet ${where}`, async ({ page }) => {
      const { question, scroll, top, land } = await askedEarly(page, height);
      expect((await scroll()) > 0).toBe(where === "scrolled");
      const was = await top();
      await land();
      await expect(question).toBeInViewport({ ratio: 1 });
      expect(Math.abs((await top()) - was), "it moved under the finger").toBeLessThanOrEqual(1);
    });
  }

  /** A window whose edge is as far down `question` as `part` of its height, 0 at its top. Where that is, the fonts say. */
  const edgeAt = async (question: Locator, part: number) => {
    const { y, height } = (await question.boundingBox())!;
    return { width: 390, height: Math.floor(y + part * height) };
  };

  test("stays whole when the sheet gets shorter", async ({ page }) => {
    const { question } = await askedEarly(page, 844);
    await page.setViewportSize(await edgeAt(question, 0.5));
    await expect(question).toBeInViewport({ ratio: 1 });
  });

  test("does not bring back a person who has scrolled away from it", async ({ page }) => {
    const { question, scroll, land } = await askedEarly(page, 580);
    await scroll(0);
    await expect(question).not.toBeInViewport();
    await land();
    expect(await scroll()).toBe(0);
    await expect(question).not.toBeInViewport();
  });

  test("does not move what a person who has scrolled away from it is reading", async ({ page }) => {
    const { sheet, question, scroll, land } = await askedEarly(page, 580);
    await scroll(40);
    await expect(question).not.toBeInViewport();
    const read = async () => (await sheet.getByRole("listitem").first().boundingBox())!.y;
    const was = await read();
    await land();
    expect(Math.abs((await read()) - was), "it moved under the eyes").toBeLessThanOrEqual(1);
  });

  test("stays where it was at the very edge, and is not moved clear of it", async ({ page }) => {
    const { sheet, question, scroll, top, land } = await askedEarly(page, 700);
    const edge = (await sheet.boundingBox())!;
    const box = (await question.boundingBox())!;
    await scroll((await scroll()) + box.y + box.height + 3 - edge.y - edge.height);
    await expect(question).toBeInViewport({ ratio: 1 });
    const was = await top();
    expect(Math.round(edge.y + edge.height - was - box.height), "it is not at the edge").toBe(3);
    await land();
    expect(Math.abs((await top()) - was), "it moved under the finger").toBeLessThanOrEqual(1);
  });

  // As it can on a phone, whose own bar comes and goes while the page is scrolled.
  test("stays whole when the sheet gets shorter in the frame it is scrolled in", async ({ page }) => {
    const { sheet, question, scroll, top } = await askedEarly(page, 844);
    const was = await top();
    const edge = await sheet.evaluate((el) => {
      const list = [...el.querySelectorAll("*")].find((e) => getComputedStyle(e).overflowY === "auto")!;
      list.scrollTop += 1;
      el.style.height = el.style.maxHeight = "430px";
      return el.getBoundingClientRect().bottom;
    });
    expect(edge, "it is still in view where it was").toBeLessThan(was);
    await expect(question).toBeInViewport({ ratio: 1 });
    expect(await scroll()).toBeGreaterThan(1);
  });

  // Of two, the one opened last is the one held: the other is above it, and stays whole by itself in the first of these.
  for (const [how, part] of [["a little", 0.5], ["past the whole of it", 0]] as const) {
    test(`stays whole when the sheet gets shorter ${how}, with another opened before it`, async ({ page }) => {
      const { question } = await askedEarly(page, 844, { two: true });
      await page.setViewportSize(await edgeAt(question, part));
      await expect(question).toBeInViewport({ ratio: 1 });
    });
  }

  test("stays where it was when what lands is taller than it is, with another opened before it", async ({ page }) => {
    const { question, scroll, top, land } = await askedEarly(page, 844, { two: true, more: "\n\nAnd a line more.".repeat(14) });
    const [was, from] = [await top(), await scroll()];
    await land();
    await expect(question).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await top()) - was), "it moved under the finger").toBeLessThanOrEqual(1);
    expect((await scroll()) - from, "what landed was not taller").toBeGreaterThan((await question.boundingBox())!.height);
  });

  for (const closes of ["last", "first"] as const) {
    test(`of two, the one left keeps its place as the one opened ${closes} is closed, and after it`, async ({ page }) => {
      const { question, older, top, land } = await askedEarly(page, 700, { two: true });
      const [gone, left] = closes === "last" ? [question, older] : [older, question];
      await expect(left).toBeInViewport({ ratio: 1 });
      const was = await top(left);
      await gone.getByRole("button", { name: "Cancel" }).tap();
      await expect(gone).toHaveCount(0);
      expect(Math.abs((await top(left)) - was), "it moved as the other closed").toBeLessThanOrEqual(1);
      await land();
      await expect(left).toBeInViewport({ ratio: 1 });
      expect(Math.abs((await top(left)) - was), "it moved under the finger").toBeLessThanOrEqual(1);
    });
  }
});

// Core: tests/test_events_and_the_agenda.py
test("the Cards view is read again when it is opened again, and never on a clock", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/p/${PRODUCT}/product`);
  const paths = asked(page);
  const boardReads = () => paths.filter((p) => p === "/api/act/product_board").length;
  // The first read's answer is in before the page's time moves on, so what the view holds is ten
  // minutes old when it is opened again; an answer landing after the jump would be fresh, and
  // rightly not read again (CI, Windows). Another view opened in its place closes it, as a tab did,
  // and the view opened again is read again at once, as the core's page read a tab (#371).
  const answered = page.waitForResponse((r) => pathOf(r.url()) === "/api/act/product_board");
  await part(page, "Cards");
  await (await answered).finished();
  await expect.poll(boardReads).toBe(1);
  await page.clock.runFor(10 * 60_000);
  expect(boardReads(), "the cards were read on a clock").toBe(1);
  // A view opened again while its read is still on its way joins that read, so each reopening waits
  // for the answer before the next: what is held is that a landed answer never stands for a second.
  const reopened = async (reads: number, message: string) => {
    const landed = page.waitForResponse((r) => pathOf(r.url()) === "/api/act/product_board");
    await part(page, "Requirements");
    await part(page, "Cards");
    await landed;
    await expect.poll(boardReads, { message }).toBe(reads);
  };
  await reopened(2, "opening the view again showed what the page read when it first opened");
  // and again at once: no read is held back for a few seconds
  await reopened(3, "the view opened again within seconds showed its last read");
});

// Core: tests/test_a_refusal_is_not_an_answer.py (a read the server refused says its sentence, #97)
test("a list of conversations the server refused says its sentence, not no conversations", async ({ page }) => {
  const said = "the product role is not set up for this project";
  await page.route("**/api/act/product_sessions", (r) => r.fulfill({ json: { ok: false, message: said, data: {} } }));
  await page.goto(`/p/${PRODUCT}/product`);
  await expect(rail(page).getByText(said)).toBeVisible();
});

// Core: tests/test_the_product_role_lives_outside_slack.py
test.describe("the product role's reading buttons", () => {
  for (const [button, row] of [["Triage the board", "product_triage"], ["What is waiting on me", "product_pending"]] as const) {
    test(`"${button}" asks ${row}, and a dropped connection leaves it ready to be pressed again`, async ({ page }) => {
      let drop = true;
      await page.route(`**/api/act/${row}`, (r) => (drop ? r.abort("failed") : r.fulfill({ json: { ok: true, message: `${row} answered`, data: {} } })));
      await page.goto(`/p/${PRODUCT}/product`);
      const cards = await part(page, "Cards");
      const press = cards.getByRole("button", { name: button });
      const first = page.waitForRequest((r) => pathOf(r.url()) === `/api/act/${row}`);
      await press.click();
      await first;
      // Said under the buttons, where it stays, and not in a toast (#338).
      await expect(cards.getByRole("alert")).toContainText("the panel could not reach its API");
      await expect(press, "a failed read left the button busy").toBeEnabled();
      drop = false;
      const again = page.waitForRequest((r) => pathOf(r.url()) === `/api/act/${row}`);
      await press.click();
      await again;
      await expect(cards.getByRole("alert")).toHaveCount(0);
      // The report is a line of the conversation, which stays: a toast left after a few seconds (#97).
      await expect(bubbles(page, "agent", `${row} answered`)).toBeVisible();
      await viewButton(page, "Requirements").click();
      await expect(bubbles(page, "agent", `${row} answered`), "the report did not stay").toBeVisible();
    });
  }

  test("each product row the page names is in the core's catalogue, and none outlives a request", async ({ page }) => {
    // The rows the source names, as the core's guard finds them in `panel.html`: every literal.
    const rows = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        // The generated types name the routes' operations, not rows: they are not the page's.
        if (statSync(path).isDirectory()) { if (path !== join("src", "api", "generated")) walk(path); }
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) for (const m of readFileSync(path, "utf8").matchAll(/["'`]\s*(product_[a-z_]+)\s*["'`]/g)) rows.add(m[1]!);
      }
    };
    walk("src");
    expect(rows.size, "the scan found no product row: it has broken").toBeGreaterThan(3);
    const catalogue = (await (await page.request.get("/api/v1/actions")).json()) as { actions?: { name?: string }[] } | { name?: string }[];
    const names = new Set((Array.isArray(catalogue) ? catalogue : (catalogue.actions ?? [])).map((a) => a.name));
    expect([...rows].filter((r) => !names.has(r)), "rows the page names that the core does not have: those buttons do nothing").toEqual([]);
    // Each awaits a pass of minutes inside one request (the core's `_TOO_SLOW_FOR_A_BUTTON`).
    expect([...rows].filter((r) => ["product_needs_action", "product_baseline"].includes(r))).toEqual([]);
  });

  test("the conversation's box speaks over the product socket, not through a row", async ({ page }) => {
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    const paths = asked(page);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.locator("[data-first]").click();
    await page.getByLabel(/^Message /).fill("Triage the board, please.");
    await page.getByLabel(/^Message /).press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    expect(paths.filter((p) => /^\/api\/act\/product_(ask|say)$/.test(p))).toEqual([]);
  });
});

// ── a card from the room ─────────────────────────────────────────────────────────────────────────

const QUEUE = { offered: true, words: { queue: "Queue it (TO-DO)", ask: "Putting this card in TO-DO starts the work, and that spends money." } };

/** The first card the room lists opened, by its title, with `queue` as its view offers it. */
async function openCard(page: Page, queue: Frame | undefined) {
  let ref = "";
  let title = "";
  await page.route("**/api/act/product_board", async (route) => {
    const params = (route.request().postDataJSON() as { params?: { card?: string } }).params ?? {};
    // A read still on its way when the test ends has nothing left to answer.
    try {
      const res = await route.fetch();
      const body = (await res.json()) as { data?: { card?: Frame | null; cards?: { title?: string }[] | null } };
      if (!params.card && !title) title = String(body.data?.cards?.[0]?.title ?? "");
      if (params.card && body.data?.card) body.data.card = { ...body.data.card, started: false, state: "open", queue };
      if (params.card) ref = String(params.card);
      await route.fulfill({ response: res, json: body });
    } catch {
      /* the page or the test is gone */
    }
  });
  await page.goto(`/p/${PRODUCT}/product`);
  const cards = await part(page, "Cards");
  await expect.poll(() => title, { message: "the room listed no card" }).not.toBe("");
  await cards.getByRole("button", { name: new RegExp(escapeRe(title)) }).click();
  const card = cards.getByRole("article");
  await expect(card.getByRole("heading", { name: new RegExp(escapeRe(title)) })).toBeVisible();
  return { card, ref: () => ref };
}

// Core: tests/test_the_product_owner_queues_a_card_from_their_page.py
test.describe("a card nobody started, opened in the room", () => {

  test("offers the queue in the board's words, asks before it spends, sends the row with yes and says its answer", async ({ page }) => {
    const { card, ref } = await openCard(page, QUEUE);
    const paths = asked(page);
    await page.route("**/api/act/product_promote", (r) => r.fulfill({ json: { ok: true, message: `started 1 of 1: #${ref()}.`, data: {} } }));
    await card.getByRole("button", { name: QUEUE.words.queue }).click();
    await expect(card.getByText(QUEUE.words.ask)).toBeVisible();
    expect(paths.includes("/api/act/product_promote"), "it spent before it asked").toBe(false);
    const promoted = page.waitForRequest((r) => pathOf(r.url()) === "/api/act/product_promote");
    await card.getByRole("button", { name: QUEUE.words.queue }).click();
    expect((await promoted).postDataJSON()).toEqual({ params: { project: PRODUCT, numbers: [ref()], yes: true } });
    await expect(card.getByRole("status")).toHaveText(`started 1 of 1: #${ref()}.`);
  });

  test("a question declined spends nothing", async ({ page }) => {
    const { card } = await openCard(page, QUEUE);
    const paths = asked(page);
    await card.getByRole("button", { name: QUEUE.words.queue }).click();
    await card.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(card.getByText(QUEUE.words.ask)).toHaveCount(0);
    expect(paths.filter((p) => p === "/api/act/product_promote")).toEqual([]);
  });

  test("a refusal is said on the card as the row said it", async ({ page }) => {
    const { card } = await openCard(page, QUEUE);
    await page.route("**/api/act/product_promote", (r) => r.fulfill({ json: { ok: false, message: "only an approver can start work.", data: {} } }));
    await card.getByRole("button", { name: QUEUE.words.queue }).click();
    await card.getByRole("button", { name: QUEUE.words.queue }).click();
    await expect(card.getByRole("status")).toHaveText("only an approver can start work.");
    await expect(card.getByRole("status")).toHaveAttribute("data-ok", "false");
  });

  test("the board's own drawer offers no queue: that is the product owner's, from the room", async ({ page }) => {
    await page.goto(`/p/${PRODUCT}/board`);
    // A card the seed put on the board.
    await page.getByRole("button", { name: /Flag duplicate supplier invoices/ }).click();
    const drawer = page.getByRole("dialog");
    // The card read: its thread is drawn below everything the card offers.
    await expect(drawer.getByRole("heading", { name: "Thread" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Queue it/ })).toHaveCount(0);
  });

  for (const [what, queue] of [["a note", { offered: false, note: "Ask an approver to queue it." }], ["nothing", { offered: false }], ["no view", undefined]] as const) {
    test(`not offered the queue, with ${what}, it draws no button`, async ({ page }) => {
      const { card } = await openCard(page, queue);
      await expect(card.getByRole("button", { name: /Queue/ })).toHaveCount(0);
      if (queue && "note" in queue) await expect(card.getByText(queue.note)).toBeVisible();
    });
  }
});

// ── documents ────────────────────────────────────────────────────────────────────────────────────

const DOCS = {
  documents: [
    { path: "client/sla.pdf", title: `Service levels ${HOSTILE}`, type: "pdf", audience: "client" },
    { path: "README.md", title: "Harbour ledger", type: "markdown", audience: "internal" },
    { path: "requirements/0001-weekly-reconciliation-export.md", title: "REQ-0001", type: "markdown", audience: "client" },
  ],
  documents_internal: [{ path: "internal/prices.md", title: "Prices", type: "markdown", audience: "internal" }],
  unreadable: [{ path: "client/locked.pdf", type: "pdf", audience: "client", reason: "a protected PDF: it needs a password to be opened" }],
  unreadable_internal: [{ path: "internal/layoffs.pdf", type: "pdf", audience: "internal", reason: "a scanned PDF and no OCR on this deployment" }],
};

async function documents(page: Page) {
  await edited(page, `/api/v1/product/${PRODUCT}/documents`, (d) => ({ ...d, checked_at: d.checked_at || "2026-12-01T10:00:00+00:00", read: 6, listed_all: true, ...DOCS }));
  await page.goto(`/p/${PRODUCT}/product`);
  return part(page, "Documents");
}

// Core: tests/test_the_documents_are_read.py
test("each document the role could not read, internal ones included, is listed with why", async ({ page }) => {
  const tab = await documents(page);
  for (const x of [...DOCS.unreadable, ...DOCS.unreadable_internal]) {
    const row = tab.getByRole("listitem").filter({ hasText: x.path });
    await expect(row, `${x.path} is not listed`).toBeVisible();
    await expect(row).toContainText(x.reason);
  }
});

// Core: tests/test_the_product_owner_s_page.py (the documents)
test.describe("the documents, as the repository holds them", () => {
  test("are grouped by folder, root first, each downloaded or asked about, with the requirements left to their tab", async ({ page }) => {
    const dialogs = noScript(page);
    const tab = await documents(page);
    // Each folder named once, down the page in this order: the repository's root first.
    const tops: number[] = [];
    for (const folder of ["The repository's root", "client/", "internal/"]) {
      const named = tab.getByText(folder, { exact: true });
      await expect(named, `the folder ${folder} is not named`).toHaveCount(1);
      tops.push((await named.boundingBox())!.y);
    }
    expect(tops, "the folders are not in the order root, client/, internal/").toEqual([...tops].sort((a, b) => a - b));
    await expect(tab.getByText("requirements/0001-weekly-reconciliation-export.md")).toHaveCount(0);
    await expect(tab.getByText(`Service levels ${HOSTILE}`)).toBeVisible();
    await expect(hostileImage(page)).toHaveCount(0);
    for (const path of ["client/sla.pdf", "internal/prices.md"]) {
      const row = tab.getByRole("listitem").filter({ hasText: path });
      await expect(row.getByRole("button", { name: `Download ${path}` })).toBeVisible();
      await expect(row.getByRole("button", { name: "Ask" })).toBeVisible();
    }
    // Downloaded with the person's credential, at the document's own address.
    const fetched = page.waitForRequest((r) => pathOf(r.url()) === `/api/product/${PRODUCT}/documents/file/internal/prices.md`);
    await page.route(`**/api/product/${PRODUCT}/documents/file/**`, (r) => r.fulfill({ body: "# Prices", contentType: "text/markdown" }));
    await tab.getByRole("button", { name: "Download internal/prices.md" }).click();
    await fetched;
    expect(dialogs).toEqual([]);
  });

  test("are searched by title and path, and a search that finds none says so", async ({ page }) => {
    const tab = await documents(page);
    // By its title: one word of it.
    await tab.getByRole("searchbox", { name: "Search the documents" }).fill("service levels");
    await expect(tab.getByText("client/sla.pdf")).toBeVisible();
    await expect(tab.getByText("internal/prices.md")).toHaveCount(0);
    // By its path: a folder and the start of a name no title holds.
    await tab.getByRole("searchbox", { name: "Search the documents" }).fill("internal/pri");
    await expect(tab.getByText("internal/prices.md")).toBeVisible();
    await expect(tab.getByText("client/sla.pdf")).toHaveCount(0);
    await tab.getByRole("searchbox", { name: "Search the documents" }).fill("nothing like this");
    await expect(tab.getByText("No document matches.")).toBeVisible();
  });
});

// ── the conversation as the product owner reads it ───────────────────────────────────────────────

// Core: tests/test_the_product_owner_s_page.py
test.describe("the product owner's conversation", () => {
  test("what the role writes is drawn as Markdown, and what anyone typed never becomes HTML", async ({ page }) => {
    const dialogs = noScript(page);
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.locator("[data-first]").click();
    await expect(page.getByLabel(/^Message /)).toBeVisible();
    // The conversation the click opened has been handed its history: a line told before that
    // arrives is repainted away with the conversation the page left.
    await expect.poll(() => stream.sent.filter((f) => f.kind === "subscribe").at(-1)?.room).toBe(false);
    await expect.poll(() => stream.historyOn === stream.connections).toBe(true);
    stream.tell({ kind: "reply", id: "md-1", text: `## Plan\n\n**5** requirements:\n\n- one\n- two\n\n1. first\n\n> quoted\n\n\`code\`\n\nRead [the docs](https://example.com/a), not [this](javascript:alert(3)), [that](data:text/html,hi), [mail](mailto:ana@example.com) or [here](/p/elsewhere).\n\n${HOSTILE}<script>alert(2)</script>` });
    const said = bubbles(page, "agent", "requirements:");
    await expect(said.getByRole("heading", { name: "Plan" })).toBeVisible();
    await expect(said.getByRole("strong").filter({ hasText: "5" })).toBeVisible();
    await expect(said.getByRole("list")).toHaveCount(2);
    await expect(said.getByRole("listitem")).toHaveText(["one", "two", "first"]);
    await expect(said.getByRole("blockquote")).toContainText("quoted");
    await expect(said.getByRole("code")).toHaveText("code");
    await expect(said.locator("script")).toHaveCount(0);
    await expect(hostileImage(page)).toHaveCount(0);
    // Only a web address becomes a link (`safeUrl` on the core's page). A `javascript:` or `data:`
    // address the Markdown reader already drops; `mailto:` and a relative one it keeps, so they are
    // what the panel's own rule is held by.
    await expect(said.getByRole("link")).toHaveCount(1);
    await expect(said.getByRole("link", { name: "the docs" })).toHaveAttribute("href", "https://example.com/a");
    // A person's own words are drawn as they typed them.
    await page.getByLabel(/^Message /).fill(HOSTILE);
    await page.getByLabel(/^Message /).press("Enter");
    await expect(bubbles(page, "me", HOSTILE)).toBeVisible();
    await expect(hostileImage(page)).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  test("a conversation of one's own is renamed in place, and deleting it first says what is erased and what stays", async ({ page }) => {
    // A conversation the core holds, with a line said in it.
    const stream = await productStream(page);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.getByRole("button", { name: "New conversation", exact: true }).click();
    const TITLE = `A conversation to rename (${Date.now()})`;
    await page.getByLabel(/^Message /).fill(TITLE);
    await page.getByLabel(/^Message /).press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    const session = String(stream.sent.filter((f) => f.kind === "subscribe").at(-1)!.session);
    await expect(bubbles(page, "me", TITLE)).not.toContainText("sending…");
    // The core writes a line in the history as it begins to answer it, a moment after it took the message: a
    // reload before that finds no line. Its answer is after both.
    const asked = String(stream.says()[0]!.id);
    await expect.poll(() => stream.received.some((f) => f.kind === "reply" && f.in_reply_to === asked), { timeout: 30_000 }).toBe(true);
    // The list is read when the room opens; a conversation is listed once something was said in it.
    await page.reload();
    const conversations = rail(page);
    const opener = conversations.getByRole("button", { name: TITLE });
    await expect(opener).toBeVisible({ timeout: 20_000 });
    // It is the conversation open, read from the core, which has no name for a visitor: their line is theirs.
    await expect(bubbles(page, "me", TITLE), "the person's own line was drawn as another's after a reload").toHaveCount(1);
    // A conversation's rename and delete are offered while it is pointed at or holds the focus.
    const point = async (at: typeof opener) => (await at.hover(), await at.focus());
    // The project's room is everybody's: nobody renames or deletes it.
    await point(conversations.getByRole("button", { name: /# Project room/ }));
    await expect(conversations.getByRole("button", { name: /^(Rename|Delete)$/ })).toHaveCount(0);

    await point(opener);
    await conversations.getByRole("button", { name: "Rename", exact: true }).click();
    const name = conversations.getByLabel("Conversation name");
    await expect(name).toHaveValue(TITLE);
    const renamed = page.waitForRequest((r) => pathOf(r.url()) === "/api/act/product_session_rename");
    const RENAMED = `Month-end questions (${Date.now()})`;
    await name.fill(RENAMED);
    await name.press("Enter");
    expect((await renamed).postDataJSON()).toEqual({ params: { project: PRODUCT, session, title: RENAMED } });

    const paths = (() => { const p: string[] = []; page.on("request", (r) => p.push(pathOf(r.url()))); return p; })();
    const renamedRow = conversations.getByRole("button", { name: new RegExp(`^${escapeRe(RENAMED)}`) });
    await expect(renamedRow).toBeVisible();
    await point(renamedRow);
    await conversations.getByRole("button", { name: "Delete", exact: true }).click();
    const question = conversations.getByRole("group", { name: `Delete “${RENAMED}”?` });
    await expect(question).toContainText(/is erased.*stays/);
    await question.getByRole("button", { name: "Keep it" }).click();
    await expect(question).toHaveCount(0);
    await expect(conversations.getByRole("button", { name: "Delete", exact: true })).toBeFocused();
    expect(paths.filter((p) => p === "/api/act/product_session_delete"), "a declined delete erased the conversation").toEqual([]);
  });

  // Core: tests/test_the_product_owner_s_page.py (one's conversations are searched, #102)
  test("one's conversations are searched by what they are called and what was last said", async ({ page }) => {
    const stream = await productStream(page);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.getByRole("button", { name: "New conversation" }).click();
    const TITLE = `Quarter close questions (${Date.now()})`;
    await page.getByLabel(/^Message /).fill(TITLE);
    await page.getByLabel(/^Message /).press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    await page.reload();
    const conversations = rail(page);
    await expect(conversations.getByRole("button", { name: TITLE })).toBeVisible({ timeout: 20_000 });
    const find = conversations.getByRole("searchbox", { name: "Search your conversations" });
    await find.fill("no conversation says this");
    await expect(conversations.getByText("No conversation of yours matches.")).toBeVisible();
    await expect(conversations.getByRole("button", { name: TITLE })).toHaveCount(0);
    await find.fill("quarter close");
    await expect(conversations.getByRole("button", { name: TITLE })).toBeVisible();
  });

  test("a new conversation is named by an id of its own, random, that names nobody", async ({ page }) => {
    const stream = await productStream(page);
    await page.goto(`/p/${PRODUCT}/product`);
    for (const nth of [1, 2]) {
      await page.getByRole("button", { name: "New conversation", exact: true }).click();
      // One left before its socket opened is asked of nobody.
      await expect.poll(() => stream.sent.filter((f) => f.kind === "subscribe" && f.session).length).toBe(nth);
    }
    const ids = stream.sent.filter((f) => f.kind === "subscribe" && f.session).map((f) => String(f.session));
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(ids[0]).not.toBe(ids[1]);
  });

  test("a message sends its files by id alone, and a file's name is drawn as text", async ({ page }) => {
    const dialogs = noScript(page);
    const stream = await productStream(page);
    stream.toServer = (f) => (f.kind === "say" ? null : f);
    await page.goto(`/p/${PRODUCT}/product`);
    await page.getByRole("button", { name: "New conversation", exact: true }).click();
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const name = `${HOSTILE}.png`;
    await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "image/png", buffer: PNG });
    const chip = page.getByRole("list", { name: "Files for this message" }).getByRole("listitem");
    await expect(chip).toHaveAttribute("data-status", "ready");
    await expect(chip.getByText(name, { exact: true })).toBeVisible();
    await expect(page.locator("img[src='x']")).toHaveCount(0);
    await page.getByLabel(/^Message /).press("Enter");
    await expect.poll(() => stream.says().length).toBe(1);
    const said = stream.says()[0]!;
    expect(said.attachments, "a file travels as the id the server gave it, and nothing else of it").toEqual([expect.stringMatching(/^\S+$/)]);
    expect(JSON.stringify(said)).not.toContain(".png");
    expect(JSON.stringify(said)).not.toContain("blob:");
    expect(dialogs).toEqual([]);
  });
});

// ── the system map ───────────────────────────────────────────────────────────────────────────────

const CITE = { repo: "acme/ledger-api", path: "deploy/compose.yaml", commit: "c0ffee", line: 3 };
const MAP = {
  state: "published",
  why: "",
  scope_limit: "Only the ledger's own repositories are read; the bank's systems are outside it.",
  not_derived: [{ kind: "unresolved-image", detail: "the image of ledger-worker is built elsewhere", repo: "acme/ledger-api", path: "deploy/compose.yaml" }],
  sources: [{ repo: "acme/ledger-api", commit: "c0ffee", files: 12, left_out: [], missing: "" }],
  components: [{ name: "ledger-api", kind: "service", env: ["LEDGER_DB_URL"], declared_by: [CITE] }],
  links: [],
  http: [{ component: "ledger-api", title: "Ledger API", version: "2", operations: [{ method: "GET", path: "/weeks/{week}/lines", summary: "a week's reconciled lines" }], callers: [], source: CITE }],
  grpc: [],
  events: [],
  databases: [{ name: "ledger", owners: ["ledger-api"], users: [], tables: [{ name: "lines" }], migrations: [CITE] }],
  queues: [],
  infrastructure: [],
  adrs: [],
};

const system = async (page: Page) => {
  await page.goto(`/p/${PRODUCT}/product`);
  return part(page, "System");
};

// Core: tests/test_the_system_layer_is_read_through_the_api.py
test.describe("the System view", () => {
  test("draws the map the API answers, what could not be derived first", async ({ page }) => {
    await edited(page, `/api/v1/product/${PRODUCT}/system`, () => MAP);
    const tab = await system(page);
    await expect(tab.getByRole("heading", { name: "Components" })).toBeVisible();
    const headings = await tab.getByRole("heading").allTextContents();
    expect(headings.indexOf("What could not be derived")).toBeGreaterThanOrEqual(0);
    expect(headings.indexOf("What could not be derived"), "what could not be derived is not read first").toBeLessThan(headings.indexOf("Components"));
    await expect(tab).toContainText(MAP.not_derived[0]!.detail);
    await expect(tab).toContainText("ledger-api");
    await expect(tab).toContainText(CITE.repo);
    await expect(tab).toContainText(CITE.path);
    await expect(tab).toContainText("GET");
    await expect(tab).toContainText("/weeks/{week}/lines");
    await expect(tab).toContainText("ledger");
    await expect(tab).toContainText(MAP.scope_limit);
  });

  test("draws nothing a repository declares as HTML", async ({ page }) => {
    const dialogs = noScript(page);
    const hostile = JSON.parse(JSON.stringify(MAP).replace(/"(acme\/ledger-api|ledger-api|deploy\/compose\.yaml|Ledger API|ledger|lines)"/g, JSON.stringify(HOSTILE))) as Frame;
    await edited(page, `/api/v1/product/${PRODUCT}/system`, () => ({ ...hostile, scope_limit: HOSTILE }));
    const tab = await system(page);
    await expect(tab.getByText(HOSTILE).first()).toBeVisible();
    await expect(hostileImage(page)).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });

  for (const [what, answer] of [
    ["not published", { state: "not-published", why: "no system map is published yet" }],
    ["unreadable", { state: "unreadable", why: "`api.yaml` is not YAML" }],
  ] as const) {
    test(`a map ${what} is said in the server's words, never drawn empty`, async ({ page }) => {
      await edited(page, `/api/v1/product/${PRODUCT}/system`, () => answer);
      const tab = await system(page);
      await expect(tab.getByText(answer.why)).toBeVisible();
      await expect(tab.getByRole("heading", { name: "Components" })).toHaveCount(0);
    });
  }

  test("a map the server refused to read is said with its sentence", async ({ page }) => {
    await page.route(`**/api/v1/product/${PRODUCT}/system`, (r) => r.fulfill({ status: 403, json: { detail: "this credential may not read the system map" } }));
    const tab = await system(page);
    await expect(tab.getByText("this credential may not read the system map", { exact: false })).toBeVisible();
    await expect(tab.getByRole("heading", { name: "Components" })).toHaveCount(0);
  });

  test("opening it reads the map, and nothing reads it on a clock", async ({ page }) => {
    await page.clock.install();
    await page.goto(`/p/${PRODUCT}/product`);
    const paths = asked(page);
    const reads = () => paths.filter((p) => p === `/api/v1/product/${PRODUCT}/system`).length;
    expect(reads()).toBe(0);
    // Answered before the clock jumps: one still on its way would be given up by its limit and asked again (#344).
    const answered = page.waitForResponse((r) => pathOf(r.url()) === `/api/v1/product/${PRODUCT}/system`);
    await part(page, "System");
    await (await answered).finished();
    await expect.poll(reads).toBe(1);
    await page.clock.runFor(10 * 60_000);
    expect(reads(), "the map was read on a clock").toBe(1);
  });
});
