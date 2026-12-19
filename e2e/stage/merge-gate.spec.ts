// BeeverForge/beeverforge-panel#22, part 1. A card goes through a real core and a real engine to the
// merge gate, and the panel shows it there and merges it, as a person would. Nothing is simulated:
// the worker's agent is the scripted harness (stage/harness-scripted), which calls no model, and the
// card asks for the outcome `delivers` in its own text, so no state is shared with any other card.
import { expect } from "@playwright/test";
import { answered, askOf, inboxItem, test } from "./stage";

const project = "stage";

test("a card reaches the merge gate, and a person merges it from the panel", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `Merge gate ${Date.now()}`, outcome: "delivers" });

  // The job is at the gate, as the engine says it.
  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");

  await page.goto("/");
  const ask = askOf(page, card);
  await expect(ask).toBeVisible();
  await expect(ask.getByRole("button", { name: "Merge", exact: true })).toBeVisible();

  // The review's verdict is beside Merge, in the server's own words (read from the inbox, not
  // restated here): its word and its sentence.
  const sent = await inboxItem(request, card);
  expect(sent?.kind).toBe("merge");
  expect(sent?.review?.word, "the inbox carries the review's verdict at the gate").toBeTruthy();
  await expect(ask.getByText(sent!.review!.word!, { exact: true })).toBeVisible();
  if (sent!.review!.clause) await expect(ask.getByText(sent!.review!.clause, { exact: false })).toBeVisible();

  // Merge, as a person presses it: the panel asks the core, and the core's answer is said.
  const { sent: body } = await answered(page, /^\/api\/act\/merge$/, () => ask.getByRole("button", { name: "Merge", exact: true }).click());
  expect(body).toMatchObject({ params: { project, issue: card.issue } });

  // The engine finishes the job, the gate is no longer asking, and the line's page lists the run as
  // merged.
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("merged");
  await expect(ask).toHaveCount(0);
  await page.goto(`/p/${project}/logs`);
  const run = page.getByRole("complementary", { name: "Runs" }).locator("li").filter({ hasText: `${project} #${card.issue}` });
  await expect(run).toContainText("merged");
});
