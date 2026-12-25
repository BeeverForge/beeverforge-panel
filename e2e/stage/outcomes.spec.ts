// BeeverForge/beeverforge-panel#22. What the scripted harness (stage/harness-scripted) says a card or a
// message comes to, held against the real core: a spec that asks for an outcome can count on it, and
// when the core reads one differently this fails by its name, and not a page three screens away.
// `delivers`, `decides`, `pauses`, `holds` and `hangs` have a spec of their own beside this one.
import { type APIRequestContext } from "@playwright/test";
import { bubbles, newConversation } from "../conversation";
import { expect } from "../test";
import { askOf, inboxItem, journal, outcomeLine, test } from "./stage";

const project = "tidepool-mobile";

test("a review that approves with findings, and one that rejects, stand at the merge gate", async ({ page, request, stage }) => {
  for (const [outcome, word] of [["flags", "Review approved it, with flags"], ["rejects", "Review rejected it"]] as const) {
    const card = await stage({ project, title: `A review that ${outcome} ${Date.now()}`, outcome });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
    expect((await inboxItem(request, card))?.review?.word).toBe(word);
    await page.goto("/");
    await expect(askOf(page, card).getByText(word, { exact: true })).toBeVisible();
    await card.settle();
  }
});

test("a check that stays red holds the card with what the check printed, and a Retry delivers it", async ({ page, request, stage }) => {
  const card = await stage({ project, title: `A red check ${Date.now()}`, outcome: "fails" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
  const printed = `FAILED tests/card-${card.issue}.sh - AssertionError: the marker names no card`;
  expect((await inboxItem(request, card))?.note).toContain(printed);
  await page.goto("/");
  await expect(askOf(page, card)).toContainText(printed);
  await askOf(page, card).getByRole("button", { name: "Retry from the top" }).click();
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("awaiting_your_merge");
});

test("a card that lacks material ends its run and goes back to be refined", async ({ request, stage }) => {
  const card = await stage({ project, title: `Material missing ${Date.now()}`, outcome: "refines" });
  await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("needs_refinement");
  const written = (await journal(request, card)).filter((e) => e.kind === "agent_action");
  expect(written, "the run changed nothing").toEqual([]);
});

/** What the product role answers a message, by the panel's own route for one. */
async function says(request: APIRequestContext, message: string) {
  const response = await request.post("/api/act/product_say", { data: { params: { project, message, thread: `outcomes-${Date.now()}` } }, timeout: 60_000 });
  return ((await response.json()) as { message: string }).message;
}

test("the product role answers a message, and proposes a requirement that waits for a yes", async ({ request }) => {
  expect(await says(request, "How are the maps going?")).toBe("Scripted answer to: How are the maps going?");
  const waiting = async () => {
    const response = await request.post("/api/act/product_pending", { data: { params: { project } } });
    return ((await response.json()) as { data: { pending: { kind: string; text: string }[] } }).data.pending;
  };
  const before = (await waiting()).length;
  expect(await says(request, `I want markers to name their card.\n${outcomeLine("proposes")}`)).toContain("Shall I write it down?");
  const after = await waiting();
  expect(after).toHaveLength(before + 1);
  expect(after.at(-1)).toMatchObject({ kind: "requirement", text: "The marker says which card wrote it" });
});

test("a slow answer is on the page while it is written, and is kept once", async ({ page }) => {
  const box = await newConversation(page, project);
  await box.fill(`Tell me slowly.\n${outcomeLine("streams")}`);
  await box.press("Enter");
  const written = page.getByRole("log", { name: /^Conversation with / }).locator('[data-who="writing"]');
  await expect(written).toContainText("Sentence 2 of the scripted answer");
  await expect(written, "the whole answer came at once").not.toContainText("Sentence 16 of");
  await expect(bubbles(page, "agent", /Sentence 16 of the scripted answer/)).toHaveCount(1, { timeout: 40_000 });
  await expect(written).toHaveCount(0);
});
