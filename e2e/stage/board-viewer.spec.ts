import { type APIRequestContext, type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { expect } from "../test";
import { asViewer } from "../viewer";
import { act, inboxItem, stagedForAll, test } from "./stage";

// BeeverForge/beeverforge-panel#331. The board, a card's drawer and a pull request's drawer offer what the
// core lets this person do, control by control. The same three pages are opened as the stage's
// administrator, who is offered every control, and as its viewer, who is offered none and reads the rest:
// a card nobody has started, a card that is closed, and the pull request of a card at the merge gate.
const project = "stage";
const BOARD = `/p/${project}/board`;
const run = Date.now();

test.describe("the board's controls", () => {
  const gate = stagedForAll({ project, title: `Board viewer, at the gate ${run}`, outcome: "delivers" }, "awaiting_your_merge");
  let request: APIRequestContext;
  /** A card in the backlog, one that is closed, and the pull request at the gate, by the board's names. */
  let waiting = "";
  let closed = "";
  let pr = "";

  test.beforeAll(async ({ playwright, baseURL }) => {
    request = await playwright.request.newContext({ baseURL });
    const file = async (title: string) => {
      const { data } = await act(request, "card_create", { project, title, body: "## Objective\nStay in the backlog.\n\n## Acceptance criteria\n- nothing starts it\n" });
      return String(data.issue ?? data.ref).replace(/^#/, "");
    };
    waiting = await file(`Board viewer, waiting ${run}`);
    closed = await file(`Board viewer, closed ${run}`);
    await act(request, "card_close", { project, issue: closed, reason: "the spec needs a closed card" });
    const asked = await inboxItem(request, gate());
    pr = /\/pr\/(\d+)$/.exec(asked?.pr_url ?? "")?.[1] ?? "";
    expect(pr, `the number of the pull request at the gate: ${asked?.pr_url}`).not.toBe("");
  });
  test.afterAll(async () => {
    if (waiting) await act(request, "card_remove", { project, issue: waiting, reason: "the spec ended" });
    await request?.dispose();
  });

  const drawer = (page: Page) => page.getByRole("dialog");
  const face = (page: Page) => page.locator(`[data-card="${waiting}"]`);
  const opened = (page: Page, search: string, heading: string) =>
    test.step(`${BOARD}?${search}`, async () => {
      await page.goto(`${BOARD}?${search}`);
      await expect(drawer(page).getByRole("heading", { name: heading, exact: true })).toBeVisible();
    });
  /** What changes something in a drawer: its own way out and the way to the product room do not. */
  const controls = (page: Page) => drawer(page).getByRole("button").filter({ hasNotText: /^Ask the product/ }).and(page.locator(':not([aria-label="Close"])'));

  async function fits(page: Page) {
    expect(await seriousViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
  }

  for (const width of [360, 768, 1440]) {
    test(`are all there for who may use them, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(BOARD);
      await expect(face(page)).toHaveAttribute("aria-roledescription", "draggable");
      await expect(page.getByRole("button", { name: "New card" })).toBeVisible();
      await fits(page);

      await opened(page, `card=${waiting}`, "Thread");
      for (const name of ["Edit", "Add to TO-DO", /^Close card/, /^Remove/, "Post comment"]) await expect(drawer(page).getByRole("button", { name })).toBeVisible();
      await expect(drawer(page).getByLabel(`Comment on #${waiting}`)).toBeVisible();
      await expect(drawer(page).getByText(/^Close takes the card off the list/)).toBeVisible();
      await fits(page);

      await opened(page, `card=${closed}`, "Thread");
      await expect(drawer(page).getByRole("button", { name: "Reopen" })).toBeVisible();

      await opened(page, `pr=${pr}`, "Reviews");
      await expect(drawer(page).getByRole("button", { name: "Merge", exact: true })).toBeVisible();
      await fits(page);
    });

    test(`are not there for who may only read, and every page is, at ${width}px`, async ({ page }) => {
      const written: string[] = [];
      page.on("request", (r) => void (r.method() !== "GET" && r.url().includes("/api/") && written.push(new URL(r.url()).pathname)));
      await asViewer(page);
      await page.setViewportSize({ width, height: 900 });
      const answer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may");
      await page.goto(BOARD);
      const { roles, actions } = (await (await answer).json()) as { roles: string[]; actions: Record<string, { allowed: boolean }> };
      expect(roles).toEqual(["viewer"]);
      const refused = ["card_create", "card_move", "card_edit", "card_close", "card_remove", "card_reopen", "card_comment", "pr_merge"];
      expect(refused.filter((name) => actions[name]?.allowed !== false), "the core refuses each of them to a viewer").toEqual([]);

      await expect(face(page)).toBeVisible();
      await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
      await expect(page.locator('[aria-roledescription="draggable"]')).toHaveCount(0);
      await face(page).focus();
      await page.keyboard.press("ArrowRight");
      await fits(page);

      // A card opens by its face and gives the focus back to it, as for everybody.
      await page.keyboard.press("Enter");
      await expect(drawer(page).getByRole("heading", { name: "Thread" })).toBeVisible();
      await expect(drawer(page).getByText("nothing starts it")).toBeVisible();
      await expect(controls(page)).toHaveCount(0);
      // Nor the way to a conversation they may not write in (#335).
      await expect(drawer(page).getByRole("button", { name: /^Ask the product/ })).toHaveCount(0);
      await expect(drawer(page).getByRole("textbox")).toHaveCount(0);
      // Nor is what Close and Remove do explained to a person who has neither.
      await expect(drawer(page).getByText(/^Close takes the card off the list/)).toHaveCount(0);
      await fits(page);
      await page.keyboard.press("Escape");
      await expect(drawer(page)).toHaveCount(0);
      await expect(face(page)).toBeFocused();

      await opened(page, `card=${closed}`, "Thread");
      await expect(controls(page)).toHaveCount(0);

      await opened(page, `pr=${pr}`, "Reviews");
      await expect(drawer(page).getByLabel("The change")).toBeVisible();
      await expect(controls(page)).toHaveCount(0);
      await fits(page);
      expect(written).toEqual([]);
    });
  }
});
