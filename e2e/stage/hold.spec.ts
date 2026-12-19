// BeeverForge/beeverforge-panel#22, part 2. A job whose agent stopped without finishing, and without a
// question, is held for a person after the core's own recovery passes. The panel says it stopped and
// will not restart by itself, and offers Retry from the top and Skip; each goes to the core and the
// job does what the answer says. The card asks for the outcome `holds`: its first run stops, and so
// do the recovery passes, and the run a person's Retry starts delivers.
import { expect } from "@playwright/test";
import { answered, askOf, inboxItem, test } from "./stage";

const project = "stage";

test("a held card says why it stopped, and Retry from the top runs it again to the gate", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Held ${Date.now()}`, outcome: "holds" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");

  const sent = await inboxItem(request, card);
  expect(sent?.note, "the core says what stopped it").toBeTruthy();
  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  await expect(ask).toContainText(sent!.note!);
  await expect(ask.getByRole("button", { name: "Skip", exact: true })).toBeVisible();

  const { sent: body } = await answered(page, new RegExp(`^/api/temporal/act/${project}/${card.issue}$`), () =>
    ask.getByRole("button", { name: "Retry from the top" }).click(),
  );
  expect(body).toMatchObject({ action: "resume" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
});

test("a held card is skipped, and the lane is free for the next card", async ({ page, request, stage }) => {
  // Three waits in one test (to the hold, to the skip, then the next card to the gate) can add up
  // past the configuration's 120 s on a slow engine, so the budget is the sum of the waits below
  // (60 + 60 + 60 + 90 s) and a slow run fails on an assertion, not on the clock.
  test.setTimeout(300_000);
  const card = await stage({ project, title: `Held, skipped ${Date.now()}`, outcome: "holds" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
  expect((await inboxItem(request, card))?.note).toBeTruthy();

  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  const { sent: body } = await answered(page, new RegExp(`^/api/temporal/act/${project}/${card.issue}$`), async () => {
    // Skip asks once more before it ends the job.
    await ask.getByRole("button", { name: "Skip", exact: true }).click();
    await ask.getByRole("button", { name: "Skip — free the floor" }).click();
  });
  expect(body).toMatchObject({ action: "skip" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("skipped");
  await expect(ask).toHaveCount(0);

  // The floor is free: the next card is picked up and reaches the gate.
  const next = await stage({ project, title: `After the skip ${Date.now()}`, outcome: "delivers" });
  await expect.poll(async () => next.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");
});
