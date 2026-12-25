// BeeverForge/beeverforge-panel#100 (part of #15): the carrier of the core's
// tests/test_the_board_is_a_page_on_the_panel.py::test_the_how_to_names_the_panels_own_board_first.
// A line's "How to change any of this" says the panel's own board, which needs no account, before the
// hosted boards, and the hosted boards it names are the ones the server sends (`hosted_boards`), none
// spelled by the page (tests/test_a_provider_is_named_by_its_own_row.py).
import { expect, test } from "../test";

const PROJECT = "harbour-ledger";

test("the how-to names the panel's own board before the hosted ones, which are the server's", async ({ page }) => {
  const hosted = ((await (await page.request.get(`/api/factory/${PROJECT}`)).json()) as { hosted_boards?: string[] }).hosted_boards ?? [];
  expect(hosted.length, "the server names the boards it hosts").toBeGreaterThan(0);

  await page.goto(`/p/${PROJECT}`);
  await page.getByText("How to change any of this").click();
  const said = page.locator("details p", { hasText: "Tracker, forge and board." });
  // The page draws this paragraph before its own read of the line answers, and adds the hosted
  // boards when it does. Waited for, one by one, before the order is read: a text taken once could
  // be the one from before the answer.
  for (const name of hosted) await expect(said, `${name} is named`).toContainText(name);
  const board = (await said.textContent()) ?? "";
  const own = board.indexOf("a board of its own");
  expect(own, "the paragraph names this panel's own board").toBeGreaterThan(0);
  for (const name of hosted) {
    expect(board.indexOf(name), `${name} is named, after the panel's own board`).toBeGreaterThan(own);
  }
});
