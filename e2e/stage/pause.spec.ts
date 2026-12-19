// BeeverForge/beeverforge-panel#22, part 2. A job whose agent hit a usage limit is paused, and the
// panel says it retries by itself and offers Retry now. The limit the scripted agent reports lifts in
// an hour, so the retry the spec sees is the person's: the core lets a person retry at once, and the
// job carries on without waiting for the clock.
import { expect } from "@playwright/test";
import { answered, askOf, inboxItem, test } from "./stage";

const project = "stage";

test("a paused job says it retries by itself, and Retry now carries it on at once", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Paused ${Date.now()}`, outcome: "pauses" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("paused");

  const sent = await inboxItem(request, card);
  expect(sent?.kind).toBe("rate_limit");
  expect(sent?.note, "the core says when it retries").toBeTruthy();

  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  await expect(ask).toContainText(`Paused on a usage limit — ${sent!.note}. It retries by itself.`);
  await expect(ask.getByRole("button", { name: "Skip", exact: true })).toBeVisible();

  const { sent: body } = await answered(page, new RegExp(`^/api/temporal/act/${project}/${card.issue}$`), () =>
    ask.getByRole("button", { name: "Retry now" }).click(),
  );
  expect(body).toMatchObject({ action: "resume" });

  // Seconds, not the hour the limit named.
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
});
