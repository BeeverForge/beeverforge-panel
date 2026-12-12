// BeeverForge/beeverforge-panel#259 (part of #82). "How this line runs" says what the line runs on
// as the server gives it: the project row's tracker, forge and board, and the cockpit's auth route,
// the credential that pays and the box image, with "unknown" or "the deployment's default" where
// the server left one empty. The rig is a deployment with no cloud, so it has no region, and none
// is drawn. Against the simulator, which passes both reads through from the rig.
import { expect, test } from "@playwright/test";

interface Row {
  name: string;
  tracker?: string | null;
  forge?: string | null;
  board?: string | number | null;
}

interface Cockpit {
  auth_format?: string;
  auth_credential?: string;
  box_image?: string;
  region?: string;
}

test("a line's page says what it runs on, as the server gives it, and no region where there is none", async ({ page }) => {
  const row = ((await (await page.request.get("/api/v1/projects")).json()) as Row[])[0]!;
  const cockpit = (await (await page.request.get(`/api/factory/${encodeURIComponent(row.name)}`)).json()) as Cockpit;
  await page.goto(`/p/${encodeURIComponent(row.name)}`);
  const panel = page.getByRole("region", { name: "How this line runs" });
  const said = (label: string) => panel.locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");

  await expect(said("Tracker")).toHaveText(row.tracker || "unknown");
  await expect(said("Forge")).toHaveText(row.forge || "unknown");
  await expect(said("Board")).toHaveText(row.board != null && row.board !== "" ? String(row.board) : "none named");
  await expect(said("Auth route")).toHaveText(cockpit.auth_format || "unknown");
  await expect(said("Paid with")).toHaveText(cockpit.auth_credential || "unknown");
  await expect(said("Box image")).toHaveText(cockpit.box_image || "the deployment's default");

  // The rig runs in no cloud: the server sends no region, and the page draws none of anybody's.
  expect(cockpit.region ?? "").toBe("");
  await expect(panel.locator("dt", { hasText: /^Region$/ })).toHaveCount(0);
});
