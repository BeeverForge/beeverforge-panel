import { expect, test } from "@playwright/test";
import { seriousViolations } from "./a11y";
import { productView, viewButton } from "./conversation";

for (const choice of [
  { button: "Do not record", answer: "reject", result: "Not recorded. Nothing was written." },
  { button: "Confirm and record", answer: "approve", result: "Recorded: a proposed requirement" },
]) test(`the product role sends ${choice.answer} for the person's choice`, async ({ page }) => {
  await page.goto("/p/tidepool-mobile/product");
  await page.getByRole("button", { name: /Your first conversation/ }).click();
  const box = page.getByLabel(/^Message /);
  await box.fill("I need the trail list to show which trails close today.");
  await box.press("Enter");
  await expect(page.getByRole("main").getByText("I need the trail list to show which trails close today.").first()).toBeVisible();
  const waiting = page.getByRole("group", { name: "Waiting for your answer" });
  await expect(waiting).toBeVisible({ timeout: 20_000 });
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/act/product_answer");
  await waiting.getByRole("button", { name: choice.button }).click();
  expect((await request).postDataJSON()).toMatchObject({ params: { answer: choice.answer, yes: true } });
  await expect(page.getByText(choice.result, { exact: false }).last()).toBeVisible();
});

// BeeverForge/beeverforge-panel#75. A file attached in a new conversation, kept by the core for that
// conversation (its session named), and the message that carries it shows it at once.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
test("a file attached in a new conversation is kept for it and goes with the message", async ({ page }) => {
  await page.goto("/p/tidepool-mobile/product");
  await page.getByRole("button", { name: "New conversation" }).click();
  const upload = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/product/tidepool-mobile/attachments");
  await page.locator('input[type="file"]').setInputFiles({ name: "trail-map.png", mimeType: "image/png", buffer: PNG });
  const asked = new URL((await upload).url()).searchParams;
  expect(asked.get("room")).toBe("0");
  expect(asked.get("session")).toMatch(/^[0-9a-f]{16}$/);
  const chip = page.getByRole("list", { name: "Files for this message" }).getByRole("listitem");
  await expect(chip).toHaveAttribute("data-status", "ready");
  await expect(chip.locator("img")).toBeVisible();
  await page.getByLabel(/^Message /).press("Enter");
  await expect(page.getByRole("main").getByRole("list", { name: "Files" }).getByText("trail-map.png")).toBeVisible();
  await expect(page.getByRole("list", { name: "Files for this message" })).toHaveCount(0);
});

// BeeverForge/beeverforge-panel#94. Core: tests/test_the_product_owner_s_page.py. A file sent in a
// conversation is opened with the credential in a header and none in its address; the conversation's
// files are listed, and one discarded reads as discarded in the thread.
test("a file sent in a conversation is opened without a token in its address, and discarded", async ({ page }) => {
  await page.goto("/p/tidepool-mobile/product");
  await page.getByRole("button", { name: "New conversation" }).click();
  // The core at `contract/core-ref` cannot answer the conversation's files read for a file nobody has
  // filed: it declares `filed` a boolean and sends the filed path, "" for none, so the answer fails its own
  // response validation (HTTP 500). The list is written into what the page reads, in the shape the
  // core's page reads (`filed`: the path, or ""), until the core answers it; the discard is the rig's own.
  let held: { id: string; size: number } | null = null;
  let discarded = false;
  await page.route(
    (url) => url.pathname === "/api/product/tidepool-mobile/attachments" && url.searchParams.has("room"),
    // Only the list is written in: the upload is the same address, and the core answers it.
    (route) => route.request().method() !== "GET" ? route.fallback() : route.fulfill({ json: { files: held && !discarded ? [{ id: held.id, name: "trail-map.png", type: "image/png", size: held.size, filed: "" }] : [] } }),
  );
  page.on("response", (r) => void (new URL(r.url()).pathname === "/api/act/product_discard_attachment" && r.ok() && (discarded = true)));
  const kept = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/product/tidepool-mobile/attachments");
  await page.locator('input[type="file"]').setInputFiles({ name: "trail-map.png", mimeType: "image/png", buffer: PNG });
  held = (await (await kept).json()) as { id: string; size: number };
  await expect(page.getByRole("list", { name: "Files for this message" }).getByRole("listitem")).toHaveAttribute("data-status", "ready");
  await page.getByLabel(/^Message /).press("Enter");
  const sent = page.getByRole("main").getByRole("list", { name: "Files" });
  await expect(sent.getByText("trail-map.png")).toBeVisible();

  const fetched = page.waitForRequest((r) => r.method() === "GET" && /\/api\/product\/tidepool-mobile\/attachments\/[0-9a-f]{64}/.test(r.url()));
  const saved = page.waitForEvent("download");
  await sent.getByRole("button", { name: /trail-map\.png/ }).click();
  const asked = await fetched;
  expect(asked.url(), "a file's address carries no credential").not.toMatch(/token|access_token|authorization|key=/i);
  expect((await saved).suggestedFilename()).toBe("trail-map.png");

  await (await productView(page, "Documents")).getByRole("button", { name: "Discard" }).waitFor();
  page.once("dialog", (d) => void d.accept());
  await (await productView(page, "Documents")).getByRole("button", { name: "Discard" }).click();
  await expect(sent.getByText("discarded")).toBeVisible();
  await expect(sent.getByRole("button", { name: /trail-map\.png/ })).toHaveCount(0);
});

test("the requirements are the product's own", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  const requirements = await productView(page, "Requirements");
  await expect(requirements.getByText("Finance can download the week's reconciled lines")).toBeVisible();
  await expect(requirements.getByText("read from the code", { exact: false })).toBeVisible();
});

// BeeverForge/beeverforge-panel#73. A card the seed put on harbour-ledger's board, opened in the
// product room and read by the core's own `product_board`.
test("a card opens in the product room with its text and the controls the server offers", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await productView(page, "Cards");
  await page.getByRole("button", { name: /Flag duplicate supplier invoices/ }).click();
  const card = page.getByRole("article");
  await expect(card.getByRole("heading", { name: /^#\S+ Flag duplicate supplier invoices$/ })).toBeVisible();
  await expect(card.getByText("Warn the clerk when an incoming invoice matches one already booked for the same supplier.")).toBeVisible();
  await expect(card.getByRole("button", { name: /close/i }).first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await card.getByRole("button", { name: "All cards" }).click();
  await expect(page.getByRole("button", { name: /Flag duplicate supplier invoices/ })).toBeVisible();
});

test("the product room has no serious accessibility violation, with its panel closed or open", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await expect(page.getByRole("complementary", { name: "Conversations" }).getByRole("button", { name: /# Project room/ })).toBeVisible();
  await expect(viewButton(page, "For you")).toHaveAccessibleName(/^For you \d+ waiting$/);
  expect(await seriousViolations(page)).toEqual([]);
  const requirements = await productView(page, "Requirements");
  await requirements.getByText("Finance can download the week's reconciled lines").waitFor();
  expect(await seriousViolations(page)).toEqual([]);
});

// #33, and #225's frame. On every width the product's five views are reached from the
// conversation's head: beside the conversation where there is room for both, a sheet over it on a
// phone, with a way back. A half-written message survives either.
const VIEWS = ["For you", "Requirements", "Cards", "Documents", "System"] as const;
const PHONE = 760;
for (const width of [375, 930]) test(`at ${width}px the conversation and the product's views are each reached by name and the draft is kept`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/p/harbour-ledger/product");
  const box = page.getByLabel(/^Message /);
  await box.fill("A draft I have not sent");
  for (const name of VIEWS) {
    await productView(page, name);
    // A phone holds one of the two at a time; wider, the conversation stays beside the view.
    if (width <= PHONE) await expect(box).toBeHidden();
    else await expect(box).toBeVisible();
    if (width <= PHONE) await page.getByRole("button", { name: "Back to the conversation" }).click();
  }
  if (width > PHONE) await page.getByRole("button", { name: "Close the panel" }).click();
  await expect(page.getByRole("complementary", { name: /^(For you|Requirements|Cards|Documents|System)$/ })).toHaveCount(0);
  await expect(box).toBeVisible();
  await expect(box).toHaveValue("A draft I have not sent");
  await expect(page.getByText("counterparty's VAT number")).toHaveCount(0);
});

for (const width of [375, 930]) {
  test(`at ${width}px the message box is on screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/p/harbour-ledger/product");
    await expect(page.getByLabel(/^Message /)).toBeInViewport();
  });

  test(`at ${width}px Ask from the product opens the conversation and keeps an unsent draft`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/p/harbour-ledger/product");
    const box = page.getByLabel(/^Message /);
    await box.fill("A draft I have not sent");
    const requirements = await productView(page, "Requirements");
    if (width <= PHONE) await expect(box).toBeHidden();
    await requirements.getByRole("button", { name: /^Ask/ }).first().click();
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(/^A draft I have not sent\nAbout /);
    await expect(box).toBeInViewport();
  });

  test(`at ${width}px the switch works from the keyboard, and Escape gives the focus back`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/p/harbour-ledger/product");
    const reqs = viewButton(page, "Requirements");
    await reqs.focus();
    await page.keyboard.press("Enter");
    // On a phone the view is a sheet over the conversation, its switch out of reach behind it.
    if (width > PHONE) await expect(reqs).toHaveAttribute("aria-pressed", "true");
    // The view takes the focus on its title, so what is read next is what it holds.
    await expect(page.getByRole("heading", { name: "Requirements", level: 2 })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("complementary", { name: "Requirements", exact: true })).toHaveCount(0);
    await expect(reqs).toBeFocused();
    await expect(reqs).toHaveAttribute("aria-pressed", "false");
    const forYou = viewButton(page, "For you");
    await forYou.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("heading", { name: "For you", level: 2 })).toBeFocused();
    if (width > PHONE) await expect(forYou).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(forYou).toBeFocused();
    await expect(page.getByLabel(/^Message /)).toBeVisible();
  });
}

test("at 1440px the conversations, the conversation and an opened view stand side by side", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/p/harbour-ledger/product");
  const rail = page.getByRole("complementary", { name: "Conversations" });
  const box = page.getByLabel(/^Message /);
  await expect(rail).toBeVisible();
  await expect(box).toBeVisible();
  // Nothing of the product is open until it is asked for.
  await expect(page.getByRole("complementary", { name: "Requirements", exact: true })).toHaveCount(0);
  const requirements = await productView(page, "Requirements");
  await expect(box).toBeVisible();
  // The conversation is the page's inner landmark, inside the shell's own.
  const conversation = page.getByRole("main").last();
  const [left, middle, right] = await Promise.all([rail.boundingBox(), conversation.boundingBox(), requirements.boundingBox()]);
  expect(left!.x + left!.width).toBeLessThanOrEqual(middle!.x + 1);
  expect(middle!.x + middle!.width).toBeLessThanOrEqual(right!.x + 1);
  expect(right!.width).toBeGreaterThanOrEqual(440 - 1);
});

// #225. The panel's edge is a separator a pointer drags and the keyboard moves, between 320 and
// 720 px, and its width is kept for the next visit.
test("the panel is resized by its edge, by pointer and by keyboard, and keeps its width", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/p/harbour-ledger/product");
  const panel = await productView(page, "System");
  const edge = page.getByRole("separator", { name: "Resize the panel" });
  await expect(edge).toHaveAttribute("aria-valuenow", "440");
  const at = (await edge.boundingBox())!;
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  // To the left widens it: the panel is on the right.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y, { steps: 4 });
  await page.mouse.up();
  await expect(edge).toHaveAttribute("aria-valuenow", "560");
  await expect.poll(async () => Math.round((await panel.boundingBox())!.width)).toBe(560);
  await edge.focus();
  await page.keyboard.press("Home");
  await expect(edge).toHaveAttribute("aria-valuenow", "320");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(edge).toHaveAttribute("aria-valuenow", "384");
  await page.reload();
  await expect(page.getByRole("separator", { name: "Resize the panel" })).toHaveAttribute("aria-valuenow", "384");
});

// Earlier messages put above the one being read leave it where it was: the page adds the height
// by hand, and the browser's own scroll anchoring is off so it does not add it again.
test("loading earlier messages keeps the message being read where it was", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await page.evaluate(
    (n) =>
      new Promise<void>((done) => {
        const u = new URL("/api/product/stream", location.href);
        u.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        const ws = new WebSocket(u);
        ws.onopen = () => {
          ws.send(JSON.stringify({ kind: "subscribe", project: "harbour-ledger", room: true }));
          for (let i = 0; i < n; i++) ws.send(JSON.stringify({ kind: "say", id: `scroll-${i}`, text: `scrolling line ${i}` }));
          setTimeout(() => (ws.close(), done()), 4500);
        };
      }),
    24,
  );
  await page.reload();
  const thread = page.locator('div[aria-live="polite"]');
  const earlier = page.getByRole("button", { name: "Earlier messages" });
  await expect(earlier).toBeVisible();
  await thread.evaluate((el) => (el.scrollTop = 0));
  const read = page.getByRole("main").getByText(/^scrolling line \d+$/).first();
  const text = (await read.textContent())!;
  const top = async () => (await page.getByRole("main").getByText(text, { exact: true }).first().boundingBox())!.y;
  const before = await top();
  const lines$ = page.getByRole("main").getByText(/^scrolling line \d+$/);
  const drawn = await lines$.count();
  await earlier.click();
  await expect.poll(() => lines$.count()).toBeGreaterThan(drawn);
  await expect.poll(async () => Math.abs((await top()) - before), { timeout: 3000 }).toBeLessThan(3);
  // No message is drawn twice.
  const lines = await lines$.allTextContents();
  expect(new Set(lines).size).toBe(lines.length);
});

// A message is drawn as its author wrote it: a line break in it is a line break on screen, on
// either side of the conversation.
test("a message of two lines is drawn on two lines, mine and another person's", async ({ page }) => {
  // The simulator says every message is the viewer's own, so another person's is added to the
  // stream the page hears, after the history, the way the core would send it.
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((data) => {
      ws.send(data);
      if (typeof data === "string" && JSON.parse(data).kind === "history") ws.send(JSON.stringify({ kind: "said", id: "other-1", text: "from ana\nsecond line", speaker: "ana", mine: false }));
    });
    ws.onMessage((data) => server.send(data));
  });
  await page.goto("/p/harbour-ledger/product");
  const box = page.getByLabel(/^Message /);
  await box.fill("first line");
  await box.press("Shift+Enter");
  await box.pressSequentially("second line");
  await box.press("Enter");
  const drawn = async (who: string, text: RegExp) => {
    const p = page.getByRole("main").locator(`[data-who="${who}"] p`).filter({ hasText: text }).first();
    await expect(p).toBeVisible();
    return p.evaluate((el) => ({ whiteSpace: getComputedStyle(el).whiteSpace, height: el.getBoundingClientRect().height, fontSize: parseFloat(getComputedStyle(el).fontSize) }));
  };
  for (const seen of [await drawn("me", /first line/), await drawn("person", /from ana/)]) {
    expect(seen.whiteSpace).toBe("pre-wrap");
    // Two lines of text and the bubble's 10px padding above and below: more than one line could be.
    expect(seen.height).toBeGreaterThan(2 * seen.fontSize + 20);
  }
});
