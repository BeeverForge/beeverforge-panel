import { expect, test } from "@playwright/test";
import { seriousViolations } from "./a11y";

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

test("the requirements are the product's own", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await expect(page.getByText("Finance can download the week's reconciled lines")).toBeVisible();
  await expect(page.getByText("read from the code", { exact: false })).toBeVisible();
});

// BeeverForge/beeverforge-panel#73. A card the seed put on harbour-ledger's board, opened in the
// product room and read by the core's own `product_board`.
test("a card opens in the product room with its text and the controls the server offers", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await page.getByRole("tab", { name: "Cards" }).click();
  await page.getByRole("button", { name: /Flag duplicate supplier invoices/ }).click();
  const card = page.getByRole("article");
  await expect(card.getByRole("heading", { name: /^#\S+ Flag duplicate supplier invoices$/ })).toBeVisible();
  await expect(card.getByText("Warn the clerk when an incoming invoice matches one already booked for the same supplier.")).toBeVisible();
  await expect(card.getByRole("button", { name: /close/i }).first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
  await card.getByRole("button", { name: "All cards" }).click();
  await expect(page.getByRole("button", { name: /Flag duplicate supplier invoices/ })).toBeVisible();
});

test("the product room has no serious accessibility violation", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await page.getByText("Finance can download the week's reconciled lines").waitFor();
  expect(await seriousViolations(page)).toEqual([]);
});

// #33. Below the width where the product sits beside the conversation, a named control switches
// between the two, and a half-written message survives the switch.
for (const width of [375, 930]) test(`at ${width}px the conversation and the product are two named views and the draft is kept`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/p/harbour-ledger/product");
  const box = page.getByLabel(/^Message /);
  await box.fill("A draft I have not sent");
  await page.getByRole("button", { name: "Product: requirements, pending, documents, cards, system", exact: true }).click();
  await expect(box).toBeHidden();
  for (const name of ["Requirements", "Pending", "Documents", "Cards", "System"]) await expect(page.getByRole("tab", { name })).toBeVisible();
  await page.getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(box).toHaveValue("A draft I have not sent");
  await expect(page.getByText("counterparty's VAT number")).toHaveCount(0);
});

const PRODUCT = "Product: requirements, pending, documents, cards, system";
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
    await page.getByRole("button", { name: PRODUCT, exact: true }).click();
    await expect(box).toBeHidden();
    await page.getByRole("button", { name: /^Ask/ }).first().click();
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();
    await expect(box).toHaveValue(/^A draft I have not sent\nAbout /);
    await expect(box).toBeInViewport();
  });

  test(`at ${width}px the switch and the tabs work from the keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/p/harbour-ledger/product");
    const product = page.getByRole("button", { name: PRODUCT, exact: true });
    await product.focus();
    await page.keyboard.press("Enter");
    await expect(product).toHaveAttribute("aria-pressed", "true");
    const reqs = page.getByRole("tab", { name: "Requirements" });
    await reqs.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Pending" })).toBeFocused();
    await expect(page.getByRole("tab", { name: "Pending" })).toHaveAttribute("aria-selected", "true");
    const chat = page.getByRole("button", { name: "Conversation", exact: true });
    await chat.focus();
    await page.keyboard.press("Space");
    await expect(chat).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel(/^Message /)).toBeVisible();
  });
}

test("at 1440px there is no view switch and both sides show", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/p/harbour-ledger/product");
  await expect(page.getByRole("button", { name: "Conversation", exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: PRODUCT, exact: true })).toBeHidden();
  await expect(page.getByLabel(/^Message /)).toBeVisible();
  await expect(page.getByRole("tab", { name: "Requirements" })).toBeVisible();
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
