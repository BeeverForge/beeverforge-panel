// BeeverForge/beeverforge-panel#224. A product's requirements on a page of their own, read by the
// core's own `product_requirements` from the files `stage/world/requirements/<project>/` committed into each
// product's context repository: harbour-ledger holds accepted, proposed and observed requirements,
// one replaced and one dropped with a reason, and two cards on its board that execute requirements;
// tidepool-mobile holds one dropped with no reason; quarry-api holds none.
import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";
import { productView } from "../conversation";

const PAGE = (project: string, query = "") => `/p/${project}/product/requirements${query}`;

const list = (page: Page) => page.getByRole("list", { name: /^(Requirements valid today|Archived requirements)$/ });
/** The requirements listed, by the name the page gives each. */
async function listed(page: Page) {
  const names = await list(page).locator("button[aria-expanded]").allTextContents();
  return names.map((n) => n.match(/REQ-\d{4}/)?.[0]).sort();
}
const count = (page: Page) => page.getByRole("status").filter({ hasText: /valid today|archived/ });

test("the product room's Requirements view opens their own page, under the product", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  await (await productView(page, "Requirements")).getByRole("link", { name: "All requirements, with filters" }).click();
  await expect(page).toHaveURL(/\/p\/harbour-ledger\/product\/requirements$/);
  await expect(page.getByRole("heading", { name: "Requirements", level: 1 })).toBeVisible();
  // A page of the line beside the product's (#225, decision 7): marked as the page on screen, alone.
  const pages = page.getByRole("navigation", { name: "Pages of harbour-ledger" }).first();
  await expect(pages.getByRole("link", { name: "Requirements" })).toHaveAttribute("aria-current", "page");
  await expect(pages.getByRole("link", { name: "Product" })).not.toHaveAttribute("aria-current", "page");
  // at the page's full width, not the room's side column
  const width = await list(page).evaluate((el) => el.getBoundingClientRect().width);
  expect(width).toBeGreaterThan(1000);
});

test("the top bar opens a product's requirements, and the product room again", async ({ page }) => {
  await page.goto("/p/harbour-ledger/product");
  const pages = page.getByRole("navigation", { name: "Pages of harbour-ledger" }).first();
  await expect(pages.getByRole("link", { name: "Product" })).toHaveAttribute("aria-current", "page");
  await pages.getByRole("link", { name: "Requirements" }).click();
  await expect(page).toHaveURL(/\/p\/harbour-ledger\/product\/requirements$/);
  await expect.poll(() => listed(page)).toContain("REQ-0001");
  await pages.getByRole("link", { name: "Product" }).click();
  await expect(page).toHaveURL(/\/p\/harbour-ledger\/product$/);
  await expect(page.getByLabel(/^Message /)).toBeVisible();
});

test("the find palette opens a product's requirements by name", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("region", { name: "Production lines" }).waitFor();
  await page.keyboard.press("Control+K");
  await page.getByPlaceholder(/Find a card/).fill("tide requirements");
  await page.getByRole("option", { name: "tidepool-mobile · Requirements" }).click();
  await expect(page).toHaveURL(/\/p\/tidepool-mobile\/product\/requirements$/);
  await expect.poll(() => listed(page)).toEqual(["REQ-0001", "REQ-0002", "REQ-0003"]);
});

test("lists what is valid today with a count, and keeps the replaced and dropped ones behind their view, read-only", async ({ page }) => {
  await page.goto(PAGE("harbour-ledger"));
  await expect.poll(() => listed(page)).toEqual(["REQ-0001", "REQ-0002", "REQ-0003", "REQ-0004", "REQ-0006"]);
  await expect(count(page)).toHaveText("5 valid today");
  await expect(page.getByText("read from the code — not a promise until someone accepts it")).toBeVisible();

  await page.getByRole("button", { name: /^Archived 2$/ }).click();
  await expect.poll(() => listed(page)).toEqual(["REQ-0005", "REQ-0007"]);
  await expect(count(page)).toHaveText("2 archived");
  const rows = list(page).getByRole("listitem");
  await expect(rows.nth(0)).toContainText("Replaced by REQ-0006 — End-of-day bank statements are imported from CAMT.053 files");
  await expect(rows.nth(1)).toContainText("Dropped: the last supplier that faxed moved to e-mail");
  await expect(page.getByRole("button", { name: /^(Accept|Drop|Break down)/ })).toHaveCount(0);

  // what replaced it opens where it is valid, with the one it replaced as its history
  await rows.nth(0).getByRole("button", { name: /^REQ-0006 — / }).click();
  const detail = page.getByRole("region", { name: "REQ-0006 in detail" });
  await expect(detail).toBeVisible();
  await expect(list(page)).toHaveAttribute("aria-label", "Requirements valid today");
  await expect(detail.getByRole("button", { name: "REQ-0005 — Bank statements are keyed in by hand from the bank's PDF" })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test("narrows by state, by who asked and by words, and a reload keeps what was chosen", async ({ page }) => {
  await page.goto(PAGE("harbour-ledger"));
  await expect.poll(() => listed(page)).toHaveLength(5);
  await page.getByRole("combobox", { name: "State" }).selectOption("accepted");
  await expect.poll(() => listed(page)).toEqual(["REQ-0001", "REQ-0002", "REQ-0006"]);
  await expect(count(page)).toHaveText("Showing 3 of 5 valid today");
  await page.getByRole("combobox", { name: "Asked by" }).selectOption("controller");
  await expect.poll(() => listed(page)).toEqual(["REQ-0006"]);
  await page.reload();
  await expect.poll(() => listed(page)).toEqual(["REQ-0006"]);
  await expect(page.getByRole("combobox", { name: "State" })).toHaveValue("accepted");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("searchbox").fill("invoice");
  await expect.poll(() => listed(page)).toEqual(["REQ-0002", "REQ-0004"]);
  await page.getByRole("searchbox").fill("nothing has these words");
  await expect(page.getByText("No requirement valid today matches these filters.")).toBeVisible();
});

/** One part of what an opened requirement says: its heading and what stands under it. */
const part = (page: Page, req: string, title: string) =>
  page.getByRole("region", { name: `${req} in detail` }).locator("div", { has: page.locator(":scope > h2", { hasText: new RegExp(`^${title}$`) }) });

test("a requirement opens to its text, the decisions taken while it was built and the question they answered", async ({ page }) => {
  await page.goto(PAGE("harbour-ledger"));
  await page.getByRole("button", { name: /^REQ-0006 / }).click();
  await expect(part(page, "REQ-0006", "Why")).toContainText("The bank now sends a CAMT.053 file every evening.");
  const must = part(page, "REQ-0006", "What must be true").getByRole("listitem");
  await expect(must).toHaveCount(2);
  // its card on the board carries both, and has not been delivered
  await expect(must.nth(0)).toContainText("a valid CAMT.053 file creates one statement line per entry");
  await expect(must.nth(0)).toContainText("On a card, not delivered yet");
  await expect(part(page, "REQ-0006", "Out of scope")).toContainText("other statement formats");
  const taken = part(page, "REQ-0006", "Decisions").getByRole("listitem");
  await expect(taken).toHaveCount(2);
  await expect(taken.nth(0)).toContainText("the whole file is refused, naming both balances");
  await expect(taken.nth(0)).toContainText("2026-10-28 · controller, in the product room");
  await expect(part(page, "REQ-0006", "Answered questions")).toContainText("Is a file imported when its opening balance is not the last closing balance?");
  await expect(part(page, "REQ-0006", "Open questions")).toContainText("No question is open.");
  expect(await seriousViolations(page)).toEqual([]);
});

test("a requirement with a question open and no decision says both, and one with neither says so", async ({ page }) => {
  await page.goto(PAGE("harbour-ledger", "?open=3"));
  await expect(part(page, "REQ-0003", "Open questions").getByRole("listitem")).toHaveText(["Should a correcting entry be allowed into a locked period with a second approval?"]);
  await expect(part(page, "REQ-0003", "Decisions")).toContainText("No decision is recorded.");
  await page.goto(PAGE("tidepool-mobile", "?open=1"));
  await expect(part(page, "REQ-0001", "Why")).toContainText("There is no signal on the north reef trail");
  await expect(part(page, "REQ-0001", "Open questions")).toContainText("No question is open.");
  await expect(part(page, "REQ-0001", "Decisions")).toContainText("No decision is recorded.");
});

test("a requirement whose text could not be read says so, never that it has none, and is read again", async ({ page }) => {
  let down = true;
  await page.route("**/api/act/product_requirement", (route) =>
    down ? route.fulfill({ status: 409, json: { ok: false, message: "the product corpus could not be read." } }) : route.continue(),
  );
  await page.goto(PAGE("harbour-ledger", "?open=6"));
  const detail = page.getByRole("region", { name: "REQ-0006 in detail" });
  await expect(detail.getByText("The server refused to read this requirement: the product corpus could not be read.")).toBeVisible();
  await expect(detail.getByText("No decision is recorded.")).toHaveCount(0);
  // its facts and its cards are the list's, and stay
  await expect(detail).toContainText("src/ledger/statements.py");
  down = false;
  await detail.getByRole("button", { name: "Read it again" }).click();
  await expect(part(page, "REQ-0006", "Decisions").getByRole("listitem")).toHaveCount(2);
});

test("a requirement opens to where its cards are on the board, and a card opens there", async ({ page }) => {
  const vocabulary = (await (await page.request.get("/api/v1/vocabulary")).json()) as { board_stages: { key: string; meaning: string }[] };
  const meaning = (key: string) => vocabulary.board_stages.find((s) => s.key === key)!.meaning;
  await page.goto(PAGE("harbour-ledger"));
  await page.getByRole("button", { name: /^REQ-0001 / }).click();
  const detail = page.getByRole("region", { name: "REQ-0001 in detail" });
  const card = detail.getByRole("listitem").filter({ has: page.getByRole("link", { name: /^#\S+$/ }) });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(meaning("todo"));
  await expect(card).toContainText("Weekly reconciliation export");
  await expect(detail).toContainText("src/ledger/export.py");
  await card.getByRole("link").click();
  await expect(page).toHaveURL(/\/p\/harbour-ledger\/board\?card=/);
  await expect(page.getByRole("heading", { name: /Weekly reconciliation export/ })).toBeVisible();

  await page.goto(PAGE("harbour-ledger", "?open=6"));
  await expect(page.getByRole("region", { name: "REQ-0006 in detail" }).getByRole("listitem").filter({ has: page.getByRole("link", { name: /^#\S+$/ }) })).toContainText(meaning("backlog"));
  await page.goto(PAGE("harbour-ledger", "?open=3"));
  await expect(page.getByRole("region", { name: "REQ-0003 in detail" })).toContainText("No card on the board executes it yet.");
});

test("another product keeps its own requirements, and says a drop nobody gave a reason for", async ({ page }) => {
  await page.goto(PAGE("tidepool-mobile"));
  await expect.poll(() => listed(page)).toEqual(["REQ-0001", "REQ-0002", "REQ-0003"]);
  await expect(count(page)).toHaveText("3 valid today");
  await page.getByRole("button", { name: /^Archived 1$/ }).click();
  await expect.poll(() => listed(page)).toEqual(["REQ-0004"]);
  await expect(list(page).getByRole("listitem")).toContainText("Its file names no replacement and gives no reason.");
});

test("a product with nothing written down says so", async ({ page }) => {
  await page.goto(PAGE("quarry-api"));
  await expect(page.getByText("Nothing is written down for this product yet.", { exact: false })).toBeVisible();
});

for (const width of [320, 375, 768]) {
  test(`at ${width}px the page fits and its filters are reachable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(PAGE("harbour-ledger"));
    await expect.poll(() => listed(page)).toHaveLength(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    for (const name of ["State", "Asked by"]) await expect(page.getByRole("combobox", { name })).toBeInViewport();
    await page.getByRole("searchbox").fill("CAMT");
    await expect.poll(() => listed(page)).toEqual(["REQ-0006"]);
    await page.getByRole("button", { name: /^REQ-0006 / }).click();
    await expect(page.getByRole("region", { name: "REQ-0006 in detail" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test("the keyboard alone narrows the list and opens a requirement", async ({ page }) => {
  await page.goto(PAGE("harbour-ledger"));
  await expect.poll(() => listed(page)).toHaveLength(5);
  await page.getByRole("searchbox").focus();
  await page.keyboard.type("duplicate");
  await expect.poll(() => listed(page)).toEqual(["REQ-0002"]);
  // past the two lists and the clear button to the requirement itself
  const toggle = page.getByRole("button", { name: /^REQ-0002 / });
  for (let i = 0; i < 6 && !(await toggle.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("region", { name: "REQ-0002 in detail" })).toBeVisible();
});
