// BeeverForge/beeverforge-panel#260 (part of #82), and #15's carrier for the last three cases of the
// core's tests/test_a_projects_board_columns_are_read_and_set_through_the_catalogue.py, which ran the
// old page's `paintBoardMap`: a line's page asks `project_board_columns` for the project and draws
// every stage with its column, a stage no column is as "unmapped", and the pickup column, flagged
// ("not a column of this board") when the board lacks it, its names as text; a refused read is said
// in the server's words, never as an empty map; a project with no board says it has none. Against
// the simulator, which passes the row through to the rig's own board; a pickup column the board
// lacks, a refusal and a project with no board are written over the row's own answer, since the
// rig's boards are whole.
import { type Page } from "@playwright/test";
import { expect, test } from "../test";

interface Outcome {
  ok: boolean;
  message: string;
  data: { board: unknown; mapping: Record<string, string | null>; pickup: string; pickup_on_board: boolean };
}

const PROJECT = "harbour-ledger";

const strip = (page: Page) => page.getByRole("region", { name: "Board columns" });
const said = (page: Page, stage: string) => strip(page).locator("dt", { hasText: new RegExp(`^${stage}$`) }).locator("xpath=following-sibling::dd[1]");

/** The row's answer for the project, as the server gives it. */
async function columnsOf(page: Page): Promise<Outcome> {
  const res = await page.request.post("/api/act/project_board_columns", { data: { params: { project: PROJECT } } });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()) as Outcome;
}

test("a line's page draws every stage with its column, and the pickup column, as the catalogue's row reads them", async ({ page }) => {
  const outcome = await columnsOf(page);
  expect(outcome.data.board, "the rig's projects have a board").toBeTruthy();
  await page.goto(`/p/${PROJECT}`);
  for (const [stage, column] of Object.entries(outcome.data.mapping)) {
    await expect(said(page, stage.replaceAll("_", " "))).toHaveText(column ?? "unmapped");
  }
  await expect(said(page, "pickup")).toHaveText(outcome.data.pickup + (outcome.data.pickup_on_board ? "" : "not a column of this board"));
});

test("a pickup column the board does not have is flagged, and a stage no column is reads unmapped", async ({ page }) => {
  await page.route("**/api/act/project_board_columns", async (route) => {
    const outcome = (await (await route.fetch()).json()) as Outcome;
    outcome.data.mapping = { ...outcome.data.mapping, in_review: null };
    outcome.data.pickup = "Ready <now>";
    outcome.data.pickup_on_board = false;
    await route.fulfill({ json: outcome });
  });
  await page.goto(`/p/${PROJECT}`);
  await expect(said(page, "in review")).toHaveText("unmapped");
  await expect(said(page, "pickup")).toHaveText("Ready <now>not a column of this board");
  await expect(strip(page).getByText("not a column of this board")).toBeVisible();
});

test("a board the row could not read is said in the server's words, and no map is drawn", async ({ page }) => {
  const why = `${PROJECT}'s board could not be read, so its columns are not known. Run \`beeverforge doctor ${PROJECT}\` for what stopped the read.`;
  await page.route("**/api/act/project_board_columns", (route) =>
    route.fulfill({ status: 503, json: { ok: false, code: "unavailable", message: why, detail: why, data: {} } }),
  );
  await page.goto(`/p/${PROJECT}`);
  await expect(strip(page).getByText(`beeverforge doctor ${PROJECT}`, { exact: true })).toBeVisible();
  await expect(strip(page)).toContainText(`${PROJECT}'s board could not be read, so its columns are not known.`);
  await expect(strip(page).locator("dt")).toHaveCount(0);
});

test("a project with no board says it has none, in the server's words", async ({ page }) => {
  const none = `${PROJECT} has no board configured — its tickets are named directly`;
  await page.route("**/api/act/project_board_columns", (route) =>
    route.fulfill({ json: { ok: true, message: none, data: { project: PROJECT, board: null, columns: [], mapping: {}, pickup: null, pickup_on_board: false } } }),
  );
  await page.goto(`/p/${PROJECT}`);
  await expect(strip(page).getByText(none)).toBeVisible();
  await expect(strip(page).locator("dt")).toHaveCount(0);
});
