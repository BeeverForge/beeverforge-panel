// BeeverForge/beeverforge-panel#22, part 3 (#459). A job that runs at no gate for longer than the core
// allows is stuck: the core says so and offers one answer, Stop, which the panel asks about first,
// because the job does not resume. The stage's core allows 36 seconds (scripts/stage.bash), and the
// card asks for the outcome `hangs`: an agent's pass that does not end.
import { expect } from "@playwright/test";
import { answered, askOf, inboxItem, test } from "./stage";

const project = "stage";

test("a stuck job is offered Stop, and Stop frees the lane for the next card", async ({ page, request, stage }) => {
  // The waits below add up past the configuration's 120 s (to running, to stuck, then the next card
  // to the gate), so the budget is their sum and a slow run fails on an assertion, not on the clock.
  test.setTimeout(300_000);
  const card = await stage({ project, title: `Stuck ${Date.now()}`, outcome: "hangs" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("running");
  await expect.poll(async () => (await inboxItem(request, card))?.kind, { timeout: 90_000 }).toBe("wedged");

  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  // The word for why it asks is the server's own, read from its vocabulary and not restated here.
  const words = (await (await request.get("/api/v1/vocabulary")).json()) as { needs: { key: string; label: string }[] };
  await expect(ask).toContainText(words.needs.find((n) => n.key === "wedged")!.label);

  const { sent } = await answered(page, /^\/api\/act\/stop$/, async () => {
    await ask.getByRole("button", { name: "Stop…" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("It does not resume");
    await dialog.getByLabel("Why (written on the card, optional)").fill("The job is stuck.");
    await dialog.getByRole("button", { name: "Stop the job" }).click();
  });
  expect(sent).toMatchObject({ params: { project, issue: card.issue, reason: "The job is stuck." } });
  await expect(ask).toHaveCount(0);

  const next = await stage({ project, title: `After the stop ${Date.now()}`, outcome: "delivers" });
  await expect.poll(async () => next.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");
});
