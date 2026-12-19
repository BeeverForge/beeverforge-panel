import { expect, test } from "@playwright/test";
import { seriousViolations } from "./a11y";

test("a new card gets pickup's verdict while it is written, and lands in Backlog", async ({ page }) => {
  await page.goto("/p/atlas-docs/board?create=true");
  const form = page.getByRole("dialog", { name: "New card" });
  const title = `Print-friendly guide pages ${Date.now()}`;
  await form.getByLabel("Title").fill(title);
  await expect(form.getByRole("status")).toContainText(/Pickup would (take|refuse)/);
  await form.getByLabel(/Objective/).fill("Readers print the setup guide for site visits.");
  await form.getByLabel("Criterion 1").fill("printing a guide page drops the navigation");
  await expect(form.getByRole("status")).toContainText("Pickup would take this card");
  await form.getByRole("button", { name: "Create card" }).click();
  // The new card opens in its drawer rather than vanishing into the board.
  const drawer = page.getByRole("dialog", { name: new RegExp(`^#\\d+ — ${title}$`) });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("region", { name: /^Backlog/ }).getByText(title)).toBeVisible();
});

test("a card moves to the queue from the keyboard, and back", async ({ page }) => {
  await page.goto("/p/atlas-docs/board");
  const backlog = page.getByRole("region", { name: /^Backlog/ });
  const card = backlog.locator("[data-card]").first();
  const ref = (await card.getAttribute("data-card"))!;
  await card.focus();
  await page.keyboard.press("ArrowRight");
  const queued = page.getByRole("region", { name: /^TO-DO/ }).locator(`[data-card="${ref}"]`);
  await expect(queued).toBeVisible();
  await queued.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(backlog.locator(`[data-card="${ref}"]`)).toBeVisible();
});

// BeeverForge/beeverforge-panel#34. The rig's boards keep the platform's names, so the read is
// renamed on its way to the browser as a Jira project's would arrive: the names change, the stages
// the server gave stay. The card_create is answered here, because no board holds these names.
test("a board that renamed its columns keeps its stages, and a new card is offered its two columns", async ({ page }) => {
  const renamed: Record<string, string> = { Backlog: "To Do", "TO-DO": "Ready for Work", "Needs Tech Intervention": "Blocked" };
  const rename = (name: string) => renamed[name] ?? name;
  await page.route("**/api/v1/board/atlas-docs", async (route) => {
    const response = await route.fetch();
    const board = (await response.json()) as { columns: string[]; pickup_column: string; backlog_column: string; cards: { column: string }[] };
    await route.fulfill({
      response,
      json: {
        ...board,
        columns: board.columns.map(rename),
        pickup_column: rename(board.pickup_column),
        backlog_column: rename(board.backlog_column),
        cards: board.cards.map((c) => ({ ...c, column: rename(c.column) })),
      },
    });
  });
  const sent: unknown[] = [];
  await page.route("**/api/act/card_create", async (route) => {
    sent.push((route.request().postDataJSON() as { params: { column: string } }).params.column);
    await route.fulfill({ json: { ok: true, message: "opened #99", code: "", data: { refusal: "" } } });
  });

  await page.goto("/p/atlas-docs/board");
  await expect(page.getByRole("region", { name: /^To Do/ })).toHaveAttribute("data-stage", "backlog");
  await expect(page.getByRole("region", { name: /^Ready for Work/ })).toHaveAttribute("data-stage", "todo");
  await expect(page.getByRole("region", { name: /^Blocked/ })).toHaveAttribute("data-stage", "needs_action");

  await page.getByRole("button", { name: "New card" }).click();
  const form = page.getByRole("dialog", { name: "New card" });
  await form.getByLabel("Title").fill("Print-friendly guide pages");
  await expect(form.getByRole("radio", { name: /not queued yet\s*To Do/ })).toBeChecked();
  // A person clicks the segment: the radio inside it is hidden and takes no pointer.
  await form.getByText("the queue — pickup takes it").click();
  await expect(form.getByRole("radio", { name: /Ready for Work/ })).toBeChecked();
  await form.getByRole("button", { name: "Create and queue" }).click();
  await expect.poll(() => sent).toEqual(["Ready for Work"]);
  // The board is read again after a write and on every job that moves. A read still being renamed
  // when the test ends fails whichever test runs next.
  await page.unrouteAll({ behavior: "wait" });
});

test("the board has no serious accessibility violation", async ({ page }) => {
  await page.goto("/p/harbour-ledger/board");
  await page.getByRole("region", { name: /^Backlog/ }).waitFor();
  expect(await seriousViolations(page)).toEqual([]);
});

// BeeverForge/beeverforge-panel#71. A card the seed commented on, read from the rig's tracker.
test("a card's thread says who wrote each comment and when, and that a comment cannot be taken back", async ({ page }) => {
  await page.goto("/p/harbour-ledger/board");
  await page.getByRole("button", { name: /Flag duplicate supplier invoices/ }).click();
  const drawer = page.getByRole("dialog", { name: /Flag duplicate supplier invoices/ });
  const comment = drawer.getByRole("listitem").filter({ hasText: "Finance asked for this after the March double payment." });
  await expect(comment).toBeVisible();
  await expect(comment.locator("time")).toHaveAttribute("datetime", /.+/);
  await expect(drawer.getByText(/^A posted comment cannot be edited or deleted from here/)).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

// BeeverForge/beeverforge-panel#105. Closing a dialog or drawer puts a keyboard user back where they were.
test("a drawer and a dialog by keyboard give focus back to what opened them", async ({ page }) => {
  await page.goto("/p/atlas-docs/board");
  const newCard = page.getByRole("button", { name: "New card" });
  await newCard.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "New card" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(newCard).toBeFocused();

  const card = page.locator("[data-card]").first();
  const ref = (await card.getAttribute("data-card"))!;
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(`[data-card="${ref}"]`)).toBeFocused();
});

test("a real dialog opened from the drawer, and the palette, give focus back by keyboard", async ({ page }) => {
  await page.goto("/p/atlas-docs/board");
  const ref = await page.locator("[data-card]").first().getAttribute("data-card");
  const card = page.locator(`[data-card="${ref}"]`);
  await card.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();

  const closeCard = drawer.getByRole("button", { name: /^Close card/ });
  await closeCard.focus();
  await page.keyboard.press("Enter");
  // The drawer behind is hidden from the role tree while the dialog is open: count the nodes.
  await expect(page.locator('[role="dialog"]')).toHaveCount(2);
  // Radix gives the new dialog focus a render before it moves Escape to it (#202): the listener
  // lives on the highest layer, and changes hands only in the render after the new layer registers,
  // the same render in which the drawer beneath stops taking pointer events. Wait for that, and a
  // frame for its effects, or Escape still closes the drawer and the dialog with it.
  await expect(page.locator('[role="dialog"]').nth(1).locator(":focus")).toHaveCount(1);
  await expect(page.locator('[role="dialog"]').first()).toHaveCSS("pointer-events", "none");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.keyboard.press("Escape");
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  await expect(closeCard).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Radix hands focus back a task after the drawer has left the page: wait for it to land on the
  // card, or it can land after Find is focused below and take Enter, or the palette's opener (#183).
  await expect(card).toBeFocused();

  const find = page.getByRole("button", { name: /^Find/ });
  await find.focus();
  await page.keyboard.press("Enter");
  const palette = page.getByRole("dialog", { name: "Find" });
  await expect(palette).toBeVisible();
  await expect(palette.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(find).toBeFocused();
});

test("only the needs_action column is drawn in the alarm tone; Needs Review is not", async ({ page }) => {
  // The rig's board may hold no card in these columns, so one card is placed in each.
  await page.route("**/api/v1/board/atlas-docs", async (route) => {
    const response = await route.fetch();
    const board = (await response.json()) as { cards: { ref: string; column: string }[] };
    const base = board.cards[0]!;
    const cards = [
      { ...base, ref: "9001", column: "Needs Tech Intervention" },
      { ...base, ref: "9002", column: "Needs Review" },
    ];
    await route.fulfill({ response, json: { ...board, cards } });
  });
  await page.goto("/p/atlas-docs/board");
  const band = (ref: string) => page.locator(`[data-card="${ref}"]`).evaluate((el) => getComputedStyle(el).borderTopColor);
  const alarm = await band("9001");
  const review = await band("9002");
  expect(review).not.toBe(alarm);
  await page.unrouteAll({ behavior: "wait" });
});

// BeeverForge/beeverforge-panel#32. The queue is reachable from a card's details, at phone width,
// without a drag or an arrow key. card_move is answered here, so no pickup can start real work.
test.describe("queueing a card from its details", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  async function openFirstBacklogCard(page: import("@playwright/test").Page) {
    await page.goto("/p/atlas-docs/board");
    const card = page.getByRole("region", { name: /^Backlog/ }).locator("[data-card]").first();
    const ref = (await card.getAttribute("data-card"))!;
    await card.click();
    return { ref, drawer: page.getByRole("dialog", { name: new RegExp(`^#${ref}\\b`) }) };
  }

  test("cancelling the question moves nothing", async ({ page }) => {
    const sent: unknown[] = [];
    await page.route("**/api/act/card_move", async (route) => {
      sent.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
    });
    const { drawer } = await openFirstBacklogCard(page);
    await drawer.getByRole("button", { name: /^Add to TO-DO/ }).click();
    const ask = page.getByRole("dialog", { name: /to TO-DO\?/ });
    await expect(ask).toContainText(/may start/);
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect(ask).toBeHidden();
    expect(sent).toEqual([]);
    await expect(drawer.getByRole("status").filter({ hasText: "In Backlog" })).toBeVisible();
    // Nothing moved, so focus goes back to the button that asked (#179).
    await expect(drawer.getByRole("button", { name: /^Add to TO-DO/ })).toBeFocused();
    await page.unrouteAll({ behavior: "wait" });
  });

  test("confirming moves the card and the drawer says which column it is in", async ({ page }) => {
    const sent: unknown[] = [];
    let moved = "";
    await page.route("**/api/act/card_move", async (route) => {
      sent.push((route.request().postDataJSON() as { params: unknown }).params);
      moved = (route.request().postDataJSON() as { params: { issue: string } }).params.issue;
      await route.fulfill({ json: { ok: true, message: "moved", code: "", data: {} } });
    });
    await page.route("**/api/v1/board/atlas-docs", async (route) => {
      const response = await route.fetch();
      const board = (await response.json()) as { cards: { ref: string; column: string }[] };
      await route.fulfill({ response, json: { ...board, cards: board.cards.map((c) => (c.ref === moved ? { ...c, column: "TO-DO" } : c)) } });
    });
    const { ref, drawer } = await openFirstBacklogCard(page);
    await drawer.getByRole("button", { name: /^Add to TO-DO/ }).click();
    await page.getByRole("dialog", { name: /to TO-DO\?/ }).getByRole("button", { name: /^Add to TO-DO/ }).click();
    await expect(drawer.getByRole("status").filter({ hasText: "In TO-DO" })).toBeFocused();
    expect(sent).toEqual([expect.objectContaining({ issue: ref, column: "TO-DO" })]);
    await page.unrouteAll({ behavior: "wait" });
  });

  test("a refusal is shown as one and the card stays in Backlog", async ({ page }) => {
    await page.route("**/api/act/card_move", (route) => route.fulfill({ status: 403, json: { detail: "the server refuses this move" } }));
    const { drawer } = await openFirstBacklogCard(page);
    await drawer.getByRole("button", { name: /^Add to TO-DO/ }).click();
    await page.getByRole("dialog", { name: /to TO-DO\?/ }).getByRole("button", { name: /^Add to TO-DO/ }).click();
    await expect(drawer.getByRole("alert")).toContainText(/stays in Backlog/);
    await expect(drawer.getByRole("status").filter({ hasText: "In Backlog" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: /^Add to TO-DO/ })).toBeFocused();
    await page.unrouteAll({ behavior: "wait" });
  });
});
