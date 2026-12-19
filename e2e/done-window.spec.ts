import { expect, test } from "@playwright/test";

// BeeverForge/beeverforge-panel#383. The Done column is read through its window (core `done_of`,
// 9d040c7d): the header says the server's sentence, and the delivered cards before the window are
// read a page at a time. quarry-api delivered 44 cards before the window opened (`sim/done.ts`), so
// its column is cut by the window and paged on; atlas-docs has none, so its window holds everything.
const WINDOW = /^(\d+) delivered in the last 14 days, (\d+) in all$/;

test("Done says what its window holds, and its older delivered cards are read a page at a time", async ({ page }) => {
  await page.goto("/p/quarry-api/board");
  const done = page.getByRole("region", { name: /^Done, / });
  const said = done.locator('[data-part="window"] p');
  await expect(said).toHaveText(WINDOW);
  const [, recent, all] = WINDOW.exec((await said.textContent()) ?? "")!.map(Number) as [number, number, number];
  // More were delivered than the window holds: the header is not a count of the column it read.
  expect(all).toBe(recent + 44);
  await expect(done.locator("header")).not.toContainText(`${recent}/${recent}`);

  await done.getByRole("button", { name: "Show every delivered card" }).click();
  await expect(said).toHaveText(`30 delivered shown, newest first, ${all} in all`);
  await expect(done.locator("[data-card]")).toHaveCount(30);
  await expect(done.getByRole("button", { name: "Newer" })).toHaveCount(0);

  // Every page is read in turn, whatever the seed holds: each says where it starts, and the last has
  // no Older. What was shown over all of them is everything delivered.
  let offset = 0;
  let shown = 30;
  while ((await done.getByRole("button", { name: "Older" }).count()) > 0) {
    offset += 30;
    await done.getByRole("button", { name: "Older" }).click();
    await expect(said).toHaveText(new RegExp(`^\\d+ delivered shown, from number ${offset + 1}, newest first, ${all} in all$`));
    shown += Number(/^(\d+) delivered/.exec((await said.textContent()) ?? "")![1]);
  }
  expect(shown).toBe(all);
  // The rest of the board is as it was.
  await expect(page.getByRole("region", { name: /^Backlog/ })).toBeVisible();
  await done.getByRole("button", { name: "Only the recent ones" }).click();
  await expect(said).toHaveText(WINDOW);
});

test("a column the window holds whole offers no further page", async ({ page }) => {
  await page.goto("/p/atlas-docs/board");
  const done = page.getByRole("region", { name: /^Done, / });
  const said = done.locator('[data-part="window"] p');
  await expect(said).toHaveText(WINDOW);
  const [, recent, all] = WINDOW.exec((await said.textContent()) ?? "")!.map(Number) as [number, number, number];
  expect(all).toBe(recent);
  // The cards of the column are buttons too: it is the paging controls that are not there.
  await expect(done.getByRole("button", { name: /^(Show every delivered card|Older|Newer|Only the recent ones)$/ })).toHaveCount(0);
});
