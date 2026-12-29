import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";

// BeeverForge/beeverforge-panel#264. The tech lead from a line's board and costs: a button that
// says how many of its questions wait on a person, and opens the conversation beside the page.
const PROJECT = "harbour-ledger";

interface Waits {
  token: string;
  text: string;
  /** The row its answer runs and the card that row's answer depends on, which a core up to 0.4.2 does not say. */
  action?: string;
  issue?: string;
}
const TWO: Waits[] = [
  { token: "t1", text: "Merge #9 into main?", action: "ask", issue: "" },
  { token: "t2", text: "Ship #9 to production?", action: "ask", issue: "" },
];

/** The conversation as the test serves it, with these questions waiting. The floor socket's conversation
 *  frames are held back, so nothing the tech lead says on its own replaces it. */
async function waiting(page: Page, questions: Waits[]) {
  await page.routeWebSocket(/\/api\/stream/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((data) => {
      if (typeof data !== "string") return ws.send(data);
      const frame = JSON.parse(data) as { chat?: unknown };
      delete frame.chat;
      ws.send(JSON.stringify(frame));
    });
    ws.onMessage((data) => server.send(data));
  });

  await page.route(`**/api/v1/messages/${PROJECT}`, (route) =>
    route.fulfill({
      json: {
        project: PROJECT,
        messages: [{ kind: "said", text: "▶ Picking up #9", ts: "2026-12-03T10:00:00Z" }],
        pending: questions.map((asked, i) => ({ ...asked, ts: `2026-12-03T10:0${i + 1}:00Z`, options: [{ key: "approve", label: "Approve" }, { key: "reject", label: "Reject" }] })),
        suggestion: null,
      },
    }),
  );
}

for (const [page$, path, ready] of [
  ["board", `/p/${PROJECT}/board`, (page: Page) => page.getByRole("region", { name: /^Backlog/ })],
  ["costs", `/p/${PROJECT}/costs`, (page: Page) => page.getByRole("group", { name: "Filters" })],
] as const) {
  test(`the ${page$} page opens the tech lead, and says how many of its questions wait`, async ({ page }) => {
    await waiting(page, TWO);
    await page.goto(path);
    await expect(ready(page)).toBeVisible();
    const door = page.getByRole("main").getByRole("button", { name: "Tech lead 2 questions wait on you" });
    await expect(door).toBeVisible();

    await door.click();
    const drawer = page.getByRole("dialog", { name: `Tech lead · ${PROJECT} 2 questions wait on you` });
    const thread = drawer.getByRole("list", { name: "The tech lead's conversation" });
    await expect(thread.getByText("Merge #9 into main?")).toBeVisible();
    await expect(thread.getByText("Ship #9 to production?")).toBeVisible();
    await expect(thread.getByRole("button", { name: /Approve/ })).toHaveCount(2);
    await expect(drawer.getByRole("textbox", { name: "Ask the tech lead", exact: true })).toBeEditable();
    expect(await seriousViolations(page)).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(door).toBeFocused();
  });
}

// BeeverForge/beeverforge-panel#334. Each question is offered by what the core says of the row it names, on the card
// it names. This one's administrator may accept a change to a card and record no requirement, which is a product
// owner's. #9999 is on no board and "CSV" is no number: the core has no answer of either, and the row's own stands.
const STAGED: (Waits & { offered: boolean })[] = [
  { token: "panel:ana|1", text: "Record a requirement for the week's file?", action: "product_propose", issue: "", offered: false },
  { token: "panel:ana|2", text: "Accept what changed on #1?", action: "product_accept_change", issue: "1", offered: true },
  { token: "panel:ana|3", text: "Accept what changed on #9999?", action: "product_accept_change", issue: "9999", offered: true },
  { token: "panel:ana|4", text: "Accept what changed on CSV?", action: "product_accept_change", issue: "CSV", offered: true },
  { token: "notice:1", text: "Is the registry back?", action: "ask", issue: "", offered: true },
];
for (const [which, named] of [["whose own row the core lets this person run", true], ["offered before, on a core whose questions name no row", false]] as const) {
  test(`the questions that can be answered, and their number, are those ${which}`, async ({ page }) => {
    const answers: number[] = [];
    page.on("response", (r) => void (new URL(r.url()).pathname === "/api/v1/may" && answers.push(r.status())));
    await waiting(page, STAGED.map(({ token, text, action, issue }) => ({ token, text, ...(named ? { action, issue } : {}) })));
    const offered = STAGED.filter((asked) => !named || asked.offered);
    await page.goto(`/p/${PROJECT}/costs`);
    await page.getByRole("main").getByRole("button", { name: `Tech lead ${offered.length} questions wait on you`, exact: true }).click();
    const thread = page.getByRole("dialog").getByRole("list", { name: "The tech lead's conversation" });
    for (const asked of STAGED) {
      await expect(thread.getByText(asked.text)).toBeVisible();
      await expect(thread.getByRole("listitem").filter({ hasText: asked.text }).getByRole("button")).toHaveCount(offered.includes(asked) ? 2 : 0);
    }
    expect(answers.sort(), "the core was asked of the project, and once of each card").toEqual(named ? [200, 200, 400, 404] : [200]);
    await expect(page.getByText(/^What you may do could not be read/)).toHaveCount(0);
  });
}
