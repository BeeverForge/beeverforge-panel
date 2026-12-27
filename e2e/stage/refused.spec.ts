// BeeverForge/beeverforge-panel#338. A role is taken away while the page is open: what it offers was right
// when it was drawn, and the server refuses it now. The person is `otto` (e2e/viewer.ts), who operates one
// line until the stage takes the role away. The sentence is that core's own, no answer is altered in the
// browser, and nothing tells the page before it is refused.
import { expect, type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { asOperator, operatorRole } from "../viewer";
import { act, askOf, stagedForAll, test } from "./stage";

const project = "quarry-api";
const run = Date.now();

test.describe("an act refused because a role was taken away", () => {
  const held = stagedForAll({ project, title: `Refused, held ${run}`, outcome: "holds" }, "on_hold");
  let waiting = "";
  test.beforeAll(async ({ request }) => {
    const { data } = await act(request, "card_create", { project, title: `Refused, waiting ${run}`, body: "## Objective\nStay in the backlog.\n\n## Acceptance criteria\n- nothing starts it\n" });
    waiting = String(data.issue ?? data.ref).replace(/^#/, "");
  });
  // Whatever the verdict: the next test, and the next spec, find the role as the stage gave it.
  test.afterEach(() => operatorRole("give"));
  test.afterAll(async ({ request }) => {
    if (waiting) await act(request, "card_remove", { project, issue: waiting, reason: "the spec ended" });
  });

  /** Takes the role away, does `press`, and returns the sentence the server refused it with. */
  async function refused(page: Page, press: () => Promise<void>) {
    operatorRole("take");
    const answer = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/api/"));
    await press();
    const no = await answer;
    expect(no.status(), "the server refuses it").toBe(403);
    const { detail } = (await no.json()) as { detail: string };
    expect(detail, "the server says why").toBeTruthy();
    return detail;
  }

  async function sound(page: Page) {
    // No word a program branches on is shown, and the focus is not lost with the control.
    await expect(page.locator("body")).not.toContainText("not_role");
    expect(await page.evaluate(() => document.activeElement === document.body), "the focus was lost").toBe(false);
    expect(await seriousViolations(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
  }

  for (const width of [360, 768, 1440]) {
    test(`is said in the server's words, and the control goes and the sentence stays, at ${width}px`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 900 });
      await asOperator(page);
      const said = page.getByRole("region", { name: "Notifications" });

      // The board's move, by the keyboard.
      await page.goto(`/p/${project}/board`);
      const face = page.locator(`[data-card="${waiting}"]`);
      await expect(face).toHaveAttribute("aria-roledescription", "draggable");
      await face.focus();
      const move = await refused(page, () => page.keyboard.press("ArrowRight"));
      await expect(said).toContainText(move);
      await expect(page.locator('[aria-roledescription="draggable"]')).toHaveCount(0);
      await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
      await expect(said.getByText(move, { exact: true })).toHaveCount(1);
      await expect(face).toBeFocused();
      await sound(page);

      // The floor's resume, by the pointer.
      operatorRole("give");
      await page.goto("/");
      const ask = askOf(page, held());
      const retry = ask.getByRole("button", { name: "Retry from the top" });
      await expect(retry).toBeVisible();
      const resume = await refused(page, () => retry.click());
      await expect(ask.getByRole("alert")).toHaveText(resume);
      await expect(retry).toHaveCount(0);
      await expect(ask.getByRole("alert")).toHaveText(resume);
      await expect(ask.getByRole("alert")).toBeFocused();
      await sound(page);

      // Neither was done.
      expect(await held().state()).toBe("on_hold");
      const board = (await (await request.get(`/api/v1/board/${project}`)).json()) as { cards: { ref: string; column: string }[]; backlog_column: string };
      expect(board.cards.find((card) => card.ref.replace(/^#/, "") === waiting)?.column).toBe(board.backlog_column);
    });
  }
});