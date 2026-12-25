import { type Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";

// BeeverForge/beeverforge-panel#264. The tech lead from a line's board and costs: a button that
// says how many of its questions wait on a person, and opens the conversation beside the page.
const PROJECT = "harbour-ledger";

/** The conversation as the test serves it: two questions waiting. The floor socket's conversation
 *  frames are held back, so nothing the tech lead says on its own replaces it. */
async function twoWaiting(page: Page) {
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
  const ask = (token: string, text: string, ts: string) => ({ token, text, ts, options: [{ key: "approve", label: "Approve" }, { key: "reject", label: "Reject" }] });
  await page.route(`**/api/v1/messages/${PROJECT}`, (route) =>
    route.fulfill({
      json: {
        project: PROJECT,
        messages: [{ kind: "said", text: "▶ Picking up #9", ts: "2026-12-03T10:00:00Z" }],
        pending: [ask("t1", "Merge #9 into main?", "2026-12-03T10:01:00Z"), ask("t2", "Ship #9 to production?", "2026-12-03T10:02:00Z")],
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
    await twoWaiting(page);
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
