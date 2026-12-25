import { expect, test } from "../test";

// BeeverForge/beeverforge-panel#263. The tech lead's narration, as the core's
// `coordinator_messages` lists it: by project, then id, each project numbering its own from 1. The
// feed is the test's, so what is new between two reads is known; the second read comes when the
// engine's stream changes, as it does on any page, or from the slow timer.
const before = [
  { project: "atlas-docs", id: 1, text: "▶ Picking up #3", kind: "pickup" },
  { project: "atlas-docs", id: 2, text: "✅ #3 merged to main", kind: "merge" },
  { project: "harbour-ledger", id: 1, text: "▶ Picking up #9", kind: "pickup" },
];
const after = [
  ...before.slice(0, 2),
  { project: "atlas-docs", id: 3, text: "▶ Picking up #4", kind: "pickup" },
  before[2]!,
  { project: "harbour-ledger", id: 2, text: "✗ #9 production deploy failure", kind: "deploy" },
];

test("each project's new narration is announced though another project used its id, and a failure stays until dismissed", async ({ page }) => {
  test.setTimeout(120_000);
  let reads = 0;
  await page.route("**/api/v1/coordinator/messages", (route) => route.fulfill({ json: reads++ === 0 ? before : after }));
  await page.goto("/");
  const toasts = page.getByRole("region", { name: "Notifications" }).getByRole("listitem");

  // The second read can wait for the slow timer, a minute.
  const pickup = toasts.filter({ hasText: "▶ Picking up #4" });
  await expect(pickup).toBeVisible({ timeout: 75_000 });
  await expect(pickup).toHaveAttribute("data-tone", "info");
  // Its id is atlas-docs' merge's too: one set of ids for every project never said it.
  const failed = toasts.filter({ hasText: "✗ #9 production deploy failure" });
  await expect(failed).toBeVisible();
  await expect(failed).toHaveAttribute("data-tone", "alarm");
  await expect(failed).toContainText("harbour-ledger");
  // What was said before the page opened is not news.
  await expect(toasts.filter({ hasText: "Picking up #3" })).toHaveCount(0);
  await expect(toasts.filter({ hasText: "Picking up #9" })).toHaveCount(0);

  // An error stays until it is dismissed; the rest leave by themselves.
  await expect(pickup).toHaveCount(0, { timeout: 10_000 });
  await expect(failed).toBeVisible();
  await failed.getByRole("button", { name: "Dismiss" }).click();
  await expect(failed).toHaveCount(0);
});
