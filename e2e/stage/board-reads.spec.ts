import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { boardRead, cardAnswer, cardRead, cardsIn, editBoard, heldBoard, isBoardRead, quietEngine } from "../board-routes";

// The board as a page of the panel, held here for the core's guards that read panel.html (#15,
// #230): tests/test_the_board_is_a_page_on_the_panel.py and tests/test_the_board_keeps_your_place.py.
// Unreadable is never drawn as empty, the board is watched only as often as its row says, every
// write is a catalogued action, and a read that lands leaves the person where they were.

const column = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${name},`) });

/** Counts the reads of the board itself, not of a card or a pull request on it. */
function countReads(page: Page, project: string) {
  const reads = { n: 0 };
  page.on("request", (request) => {
    if (isBoardRead(project)(request)) reads.n++;
  });
  return reads;
}

test.describe("what a read says", () => {
  test("a board that could not be read says so, and is never drawn as empty", async ({ page }) => {
    await page.route(boardRead("harbour-ledger"), (route) =>
      route.fulfill({ json: { project: "harbour-ledger", board: true, columns: null, column_keys: null, cards: null, poll_seconds: 0 } }),
    );
    await page.goto("/p/harbour-ledger/board");
    await expect(page.getByText(/^The board could not be read — this is not evidence that it is empty\./)).toBeVisible();
    await expect(page.getByRole("region", { name: /cards$/ })).toHaveCount(0);
    await expect(page.getByText("Read fine — nothing here")).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
  });

  test("a board read fine and empty says each column holds nothing, and nothing about a failure", async ({ page }) => {
    await editBoard(page, "harbour-ledger", (read) => ({ ...read, cards: [] }));
    await page.goto("/p/harbour-ledger/board");
    await expect(column(page, "Backlog")).toContainText("Read fine — nothing here");
    await expect(column(page, "TO-DO")).toContainText("Empty — the next pickup has nothing to take");
    await expect(page.getByText(/could not be read/)).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
  });

  test("a card's thread that could not be read says so, offers no box to add to it, and an empty one says there are no comments", async ({ page }) => {
    const [ref] = await cardsIn(page, "harbour-ledger", "Backlog", 1);
    let comments: unknown = null;
    await page.route(cardRead("harbour-ledger", ref), (route) => route.fulfill({ json: cardAnswer(ref!, { comments }) }));
    await page.locator(`[data-card="${ref}"]`).click();
    const drawer = page.getByRole("dialog", { name: new RegExp(`^#${ref}\\b`) });
    await expect(drawer.getByText("The thread could not be read — this is not the same as no comments.")).toBeVisible();
    await expect(drawer.getByText("No comments yet.")).toHaveCount(0);
    await expect(drawer.getByLabel(`Comment on #${ref}`)).toHaveCount(0);

    comments = [];
    await page.keyboard.press("Escape");
    await page.locator(`[data-card="${ref}"]`).click();
    await expect(drawer.getByText("No comments yet.")).toBeVisible();
    await expect(drawer.getByText(/The thread could not be read/)).toHaveCount(0);
    await expect(drawer.getByLabel(`Comment on #${ref}`)).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });
  });
});

// The board is answered from memory after its first read, so the count is the page's cadence alone:
// on a busy runner the core took two seconds a read, and the page asks a whole interval after each
// answer.
test.describe("how often the board is read", () => {
  test("as often as its row says", async ({ page }) => {
    await quietEngine(page);
    await heldBoard(page, "harbour-ledger", (read) => ({ ...read, poll_seconds: 1 }));
    const reads = countReads(page, "harbour-ledger");
    await page.goto("/p/harbour-ledger/board");
    await expect(page.getByText("Read every 1s")).toBeVisible();
    const first = reads.n;
    await page.waitForTimeout(3500);
    expect(reads.n - first).toBeGreaterThanOrEqual(2);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  for (const every of [0, null]) {
    test(`not at all when its row says ${every === null ? "nothing" : "0"}`, async ({ page }) => {
      await quietEngine(page);
      await heldBoard(page, "harbour-ledger", (read) => ({ ...read, poll_seconds: every }));
      const reads = countReads(page, "harbour-ledger");
      await page.goto("/p/harbour-ledger/board");
      await expect(page.getByText("Read on change")).toBeVisible();
      const first = reads.n;
      await page.waitForTimeout(3500);
      expect(reads.n).toBe(first);
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });
  }
});

test("every write a person makes on the board is a catalogued action, through /api/act/", async ({ page }) => {
  // Every write is answered here, so nothing on the stage's board changes and no card reaches pickup.
  const writes: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() !== "GET" && url.pathname.startsWith("/api/") && url.pathname !== "/api/act/card_check") writes.push(url.pathname);
  });
  await page.route("**/api/act/*", async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    if (name === "card_check") return route.fallback();
    await route.fulfill({ json: { ok: true, message: `${name} done`, code: "", data: {} } });
  });
  const [ref] = await cardsIn(page, "atlas-docs", "Backlog", 1);
  // Once the card is closed, its reads say so, so that it is offered Reopen.
  let closed = false;
  await page.route(cardRead("atlas-docs", ref), async (route) => {
    const response = await route.fetch();
    const read = (await response.json()) as { card: Record<string, unknown> };
    await route.fulfill({ response, json: closed ? { ...read, card: { ...read.card, open: false, state: "closed" } } : read });
  });

  await page.locator(`[data-card="${ref}"]`).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => writes).toEqual(["/api/act/card_move"]);

  await page.getByRole("button", { name: "New card" }).click();
  const form = page.getByRole("dialog", { name: "New card" });
  await form.getByLabel("Title").fill("A card that is never written");
  await form.getByRole("button", { name: "Create card" }).click();
  await expect.poll(() => writes.at(-1)).toBe("/api/act/card_create");
  await expect(form).toBeHidden();

  await page.locator(`[data-card="${ref}"]`).click();
  const drawer = page.getByRole("dialog", { name: new RegExp(`^#${ref}\\b`) });
  await drawer.getByLabel(`Comment on #${ref}`).fill("A comment that is never posted");
  await drawer.getByRole("button", { name: "Post comment" }).click();
  await expect.poll(() => writes.at(-1)).toBe("/api/act/card_comment");

  await drawer.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: `Edit #${ref}` });
  await expect(edit.getByRole("button", { name: "Save" })).toBeEnabled();
  await edit.getByLabel("Title").fill("A title that is never saved");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => writes.at(-1)).toBe("/api/act/card_edit");

  await drawer.getByRole("button", { name: /^Close card/ }).click();
  // The dialog's words are the server's; its one field and its submit button are the page's.
  const reason = page.locator("form:has(#reason)");
  await reason.locator("#reason").fill("closed by a test");
  closed = true;
  await reason.locator('button[type="submit"]').click();
  await expect.poll(() => writes.at(-1)).toBe("/api/act/card_close");

  await drawer.getByRole("button", { name: "Reopen" }).click();
  await expect.poll(() => writes.at(-1)).toBe("/api/act/card_reopen");

  expect(writes).toEqual(["/api/act/card_move", "/api/act/card_create", "/api/act/card_comment", "/api/act/card_edit", "/api/act/card_close", "/api/act/card_reopen"]);
  await page.unrouteAll({ behavior: "wait" });
});

test("pickup's verdict on a draft is the one the server gives, and the page has none of its own", async ({ page }) => {
  // The gate is answered here the other way round from what a reading of the text would say: a
  // draft with criteria is refused, one with none is taken. The page must say what it was told.
  const REFUSED = "the gate's own sentence, which only the server writes";
  const asked: string[] = [];
  await page.route("**/api/act/card_check", async (route) => {
    const body = String((route.request().postDataJSON() as { params: { body?: string } }).params.body ?? "");
    asked.push(body);
    await route.fulfill({ json: { ok: true, message: "", code: "", data: { refusal: /^- \S/m.test(body) ? REFUSED : "", fields: null } } });
  });
  await page.goto("/p/atlas-docs/board?create=true");
  const form = page.getByRole("dialog", { name: "New card" });
  await form.getByLabel("Title").fill("A draft the gate judges");
  await expect(form.getByRole("status").filter({ hasText: /Pickup would/ })).toContainText("Pickup would take this card");
  await form.getByLabel("Criterion 1").fill("a criterion a reading of the text would take");
  await expect(form.getByRole("status").filter({ hasText: /Pickup would/ })).toContainText(`Pickup would refuse it: ${REFUSED}`);
  // Asked about the draft on the screen, as it was typed.
  expect(asked.at(-1)).toContain("a criterion a reading of the text would take");
  await page.unrouteAll({ behavior: "wait" });
});

test("a card being edited keeps what was typed when the board and the card are read again", async ({ page }) => {
  const [ref] = await cardsIn(page, "harbour-ledger", "Backlog", 1);
  let renamed = false;
  await editBoard(page, "harbour-ledger", (read) => ({ ...read, poll_seconds: 1 }));
  await page.route(cardRead("harbour-ledger", ref), async (route) => {
    const response = await route.fetch();
    const read = (await response.json()) as { card: Record<string, unknown> };
    await route.fulfill({ response, json: renamed ? { ...read, card: { ...read.card, title: "Renamed by somebody else" } } : read });
  });
  await page.reload();
  await page.locator(`[data-card="${ref}"]`).click();
  await page.getByRole("dialog", { name: new RegExp(`^#${ref}\\b`) }).getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: `Edit #${ref}` });
  await expect(edit.getByRole("button", { name: "Save" })).toBeEnabled();
  await edit.getByLabel("Title").fill("What the person is typing");
  renamed = true;
  const after = page.waitForResponse((r) => cardRead("harbour-ledger", ref)(new URL(r.url())));
  await after;
  await page.waitForResponse((r) => cardRead("harbour-ledger", ref)(new URL(r.url())));
  await expect(edit.getByLabel("Title")).toHaveValue("What the person is typing");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a card the product role opened is offered no Edit, and once closed no Reopen, and says who reopens it", async ({ page }) => {
  const [ref] = await cardsIn(page, "harbour-ledger", "Backlog", 1);
  let open = true;
  await page.route(cardRead("harbour-ledger", ref), (route) =>
    route.fulfill({ json: cardAnswer(ref!, { opened_by_product: "request", open, state: open ? "open" : "closed" }) }),
  );
  await page.locator(`[data-card="${ref}"]`).click();
  const drawer = page.getByRole("dialog", { name: new RegExp(`^#${ref}\\b`) });
  await expect(drawer.getByText("opened by the product role from request")).toBeVisible();
  await expect(drawer.getByRole("button", { name: /^Close card/ })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Edit" })).toHaveCount(0);

  open = false;
  await page.keyboard.press("Escape");
  await page.locator(`[data-card="${ref}"]`).click();
  await expect(drawer.getByText("This card was opened by the product role: ask the product role to reopen it.")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Reopen" })).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
});

test("a product credential is offered its board, read only, and no page of the floor", async ({ page }) => {
  await page.route("**/api/v1/whoami", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...((await response.json()) as object), scopes: ["product"] } });
  });
  await page.goto("/p/harbour-ledger/product");
  const pages = page.getByRole("banner").getByRole("navigation", { name: "Pages of harbour-ledger" }).getByRole("link");
  // The product's requirements are a page of their own beside its room (#225, decision 7).
  await expect(pages).toHaveText(["Board", "Product", "Requirements"]);
  await pages.filter({ hasText: "Board" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/p/harbour-ledger/board");
  await expect(column(page, "Backlog")).toBeVisible();
  await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
  // It says so, and why (#435), as the core's page heads it "read only".
  await expect(page.getByText(/^Read only — this sign-in is for the product/)).toBeVisible();
  // Nor is a card moved: neither dragged with the mouse nor moved with the arrow keys. A move is
  // answered here, so a page that sent one would reach nothing.
  const moves: unknown[] = [];
  await page.route("**/api/act/card_move", async (route) => {
    moves.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
  });
  const card = column(page, "Backlog").locator("[data-card]").first();
  const ref = (await card.getAttribute("data-card"))!;
  const from = (await card.boundingBox())!;
  const to = (await column(page, "TO-DO").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  // A press with no drag in it opens the card, which this credential may read: close it again.
  if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
  await column(page, "Backlog").locator(`[data-card="${ref}"]`).focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(500);
  expect(moves).toEqual([]);
  await expect(column(page, "Backlog").locator(`[data-card="${ref}"]`)).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
});

// The core's tests/test_the_board_keeps_your_place.py.
test.describe("a read of the board leaves the person where they were", () => {
  test("a read that changed nothing draws nothing again", async ({ page }) => {
    await quietEngine(page);
    await page.goto("/p/harbour-ledger/board");
    const card = column(page, "Backlog").locator("[data-card]").first();
    // A node drawn again is a new node, without the mark.
    await card.evaluate((el) => el.setAttribute("data-kept", "yes"));
    const read = page.waitForResponse((r) => isBoardRead("harbour-ledger")(r.request()));
    await page.getByRole("button", { name: "Read again" }).click();
    await read;
    await page.waitForTimeout(300);
    await expect(page.locator('[data-kept="yes"]')).toHaveCount(1);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a read that moved a card draws it where it is now", async ({ page }) => {
    await quietEngine(page);
    let moved = "";
    await editBoard(page, "harbour-ledger", (read) => ({ ...read, cards: read.cards?.map((c) => (c.ref === moved ? { ...c, column: "In review" } : c)) }));
    const [ref] = await cardsIn(page, "harbour-ledger", "Backlog", 1);
    moved = ref!;
    await page.getByRole("button", { name: "Read again" }).click();
    await expect(column(page, "In review").locator(`[data-card="${ref}"]`)).toBeVisible();
    await expect(column(page, "Backlog").locator(`[data-card="${ref}"]`)).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a board that could not be read is drawn once it can be", async ({ page }) => {
    let fail = true;
    await page.route(boardRead("harbour-ledger"), (route) =>
      fail ? route.fulfill({ status: 404, json: { detail: "the tracker did not answer" } }) : route.fallback(),
    );
    await page.goto("/p/harbour-ledger/board");
    await expect(page.getByText(/^The board could not be read/)).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: "Read again" }).click();
    await expect(column(page, "Backlog")).toBeVisible();
    await expect(page.getByText(/could not be read/)).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
  });

  test.describe("on a narrow screen", () => {
    test.use({ viewport: { width: 900, height: 600 } });

    test("a read that changed something keeps the page's scroll, the columns' scroll and the focused card", async ({ page }) => {
      await quietEngine(page);
      // Enough cards for the page to scroll, and a title that changes on the next read.
      let changed = false;
      await editBoard(page, "harbour-ledger", (read) => {
        const base = read.cards![0]!;
        const many = Array.from({ length: 30 }, (_, i) => ({ ...base, ref: String(9100 + i), column: "Done", title: i === 0 && changed ? "Renamed while somebody read" : `Delivered card ${i}` }));
        // Read every second, so the change arrives by itself: a button would take the focus.
        return { ...read, poll_seconds: 1, cards: [...read.cards!, ...many] };
      });
      await page.goto("/p/harbour-ledger/board");
      const done = column(page, "Done");
      await expect(done.locator("[data-card]")).not.toHaveCount(0);
      const where = await page.evaluate(() => {
        const strip = document.querySelector('section[aria-label^="Backlog"]')!.parentElement!;
        const card = document.querySelector<HTMLElement>('section[aria-label^="Done"] [data-card="9110"]')!;
        card.focus({ preventScroll: true });
        strip.scrollLeft = 300;
        window.scrollTo(0, 400);
        return { x: strip.scrollLeft, y: window.scrollY };
      });
      expect(where.x).toBeGreaterThan(0);
      expect(where.y).toBeGreaterThan(0);

      changed = true;
      await expect(done.getByText("Renamed while somebody read")).toBeAttached();
      const after = await page.evaluate(() => ({
        x: document.querySelector('section[aria-label^="Backlog"]')!.parentElement!.scrollLeft,
        y: window.scrollY,
        focus: (document.activeElement as HTMLElement | null)?.dataset.card ?? null,
      }));
      expect(after).toEqual({ ...where, focus: "9110" });
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });
  });

  test("a card being dragged is not dropped by a read that lands mid-drag, and its drop moves it", async ({ page }) => {
    await quietEngine(page);
    let changed = false;
    await editBoard(page, "atlas-docs", (read) => ({ ...read, poll_seconds: 1, cards: read.cards?.map((c, i) => (i === 0 && changed ? { ...c, title: "Renamed during the drag" } : c)) }));
    const moves: string[] = [];
    await page.route("**/api/act/card_move", async (route) => {
      moves.push((route.request().postDataJSON() as { params: { column: string } }).params.column);
      await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
    });
    const [ref] = await cardsIn(page, "atlas-docs", "Backlog", 1);
    const card = page.locator(`[data-card="${ref}"]`);
    const from = (await card.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 20, { steps: 5 });
    changed = true;
    await expect(page.getByText("Renamed during the drag")).toBeAttached();
    const to = (await column(page, "TO-DO").locator("header").boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => moves).toEqual(["TO-DO"]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});

// BeeverForge/beeverforge-panel#302. A `whoami` that could not be read is said as a failure, with a
// way to ask again; the board is read only on no guess, and follows the scopes once it answers.
test("a board whose credential could not be read says so, offers no write control, and reads again", async ({ page }) => {
  let failing = true;
  await page.route("**/api/v1/whoami", (route) => (failing ? route.fulfill({ status: 500, json: { detail: "the credential store is locked" } }) : route.continue()));
  await page.goto("/p/harbour-ledger/board");
  await expect(page.getByText(/^Who you are could not be read \(the credential store is locked\)/)).toBeVisible();
  await expect(column(page, "Backlog")).toBeVisible();
  await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
  const card = column(page, "Backlog").locator("[data-card]").first();
  await expect(card).toBeVisible();
  // Nothing is moved by the arrow keys either: a move is answered here, so one sent would be seen.
  const moves: unknown[] = [];
  await page.route("**/api/act/card_move", async (route) => {
    moves.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
  });
  await card.focus();
  await page.keyboard.press("ArrowRight");
  // A move would be sent as the key is handled; a board read that has come back since is after it.
  const reread = page.waitForResponse((response) => isBoardRead("harbour-ledger")(response.request()));
  await page.getByRole("button", { name: "Read again" }).click();
  await reread;
  expect(moves).toEqual([]);
  // Asked again, the stage's own (unscoped) credential answers and the board follows it as today.
  failing = false;
  await page.getByRole("button", { name: "Read who you are again" }).click();
  await expect(page.getByRole("button", { name: "New card" })).toBeVisible();
  await expect(page.getByText(/Who you are could not be read/)).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
});
