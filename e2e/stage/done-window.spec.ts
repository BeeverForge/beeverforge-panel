import { type Page } from "@playwright/test";
import { boardRead, type BoardCard, type BoardRead } from "../board-routes";
import { expect, test } from "../test";

// BeeverForge/beeverforge-panel#383. The Done column is read through its window (core `done_of`,
// 9d040c7d): the header says the server's sentence, and the delivered cards before the window are
// read a page at a time.
const WINDOW = /^(\d+) delivered in the last 14 days, (\d+) in all$/;

interface DoneWindow {
  shown: number;
  total: number | null;
  offset: number;
  more: boolean;
  said: string;
}
type Windowed = BoardRead & { windows: { done: DoneWindow } };

/** How many cards are added as delivered before the window opened, and the most a page shows. */
const EARLIER = 44;
const PAGE = 30;

/** THE STAGE IS MINUTES OLD, SO NOTHING IN IT WAS DELIVERED TWO WEEKS AGO: a card is delivered only by
 *  its merge, now. `EARLIER` cards are added to what the core answers for the line. Each answer is
 *  still the core's to the same question, its cards and its sentence included; only its page and its
 *  counts are changed to count them. Where the page starts is one of those: the core starts a page
 *  asked past its own last card right after that card, and says so. */
async function withEarlierDeliveries(page: Page, project: string) {
  const { cards, windows } = (await (await page.request.get(`/api/v1/board/${project}?done=all&done_offset=0`)).json()) as Windowed;
  const delivered = cards!.filter((card) => card.column === "Done");
  expect(windows.done.more, "the core's own delivered cards fit on one page").toBe(false);
  expect(delivered.length, "the world has cards delivered on this line").toBeGreaterThan(0);
  const day = 86_400_000;
  const earlier = Array.from({ length: EARLIER }, (_, i): BoardCard => ({
    ...delivered[0]!, ref: String(9000 + i), title: `Delivered earlier, number ${i + 1}`, updated_at: new Date(Date.now() - (15 + i) * day).toISOString(),
  }));
  const all = [...delivered, ...earlier];
  await page.route(boardRead(project), async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const response = await route.fetch();
    const read = (await response.json()) as Windowed;
    const done = read.windows.done;
    const counted = { ...done, total: all.length, unlisted: 0, total_is_a_floor: false, said: done.said.replace(/, [^,]* in all.*$/, `, ${all.length} in all`) };
    if (asked.get("done") !== "all") return route.fulfill({ response, json: { ...read, windows: { done: counted } } });
    const offset = Number(asked.get("done_offset") ?? 0);
    const shown = all.slice(offset, offset + PAGE);
    await route.fulfill({
      response,
      json: {
        ...read,
        cards: [...read.cards!.filter((card) => card.column !== "Done"), ...shown],
        windows: { done: { ...counted, shown: shown.length, offset, more: all.length > offset + PAGE, said: counted.said.replace(/^\d+/, String(shown.length)).replace(/from number \d+/, `from number ${offset + 1}`) } },
      },
    });
  });
}

test("Done says what its window holds, and its older delivered cards are read a page at a time", async ({ page }) => {
  await withEarlierDeliveries(page, "quarry-api");
  await page.goto("/p/quarry-api/board");
  const done = page.getByRole("region", { name: /^Done, / });
  const said = done.locator('[data-part="window"] p');
  await expect(said).toHaveText(WINDOW);
  const [, recent, all] = WINDOW.exec((await said.textContent()) ?? "")!.map(Number) as [number, number, number];
  // More were delivered than the window holds: the header is not a count of the column it read.
  expect(all).toBe(recent + EARLIER);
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
  await page.unrouteAll({ behavior: "wait" });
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
