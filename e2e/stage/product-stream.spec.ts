// BeeverForge/beeverforge-panel#317. The role's answer is read as it is written. The core tells it
// while the scripted harness writes a slow answer (`streams`, some eight seconds): `reply_partial`, the
// text so far; `status`, what the role is doing; and then the answer (`reply`), which is what the
// conversation keeps.
import type { Page } from "@playwright/test";
import { expect, test } from "../test";
import { seriousViolations } from "../a11y";
import { bubbles, firstStage, type Frame, newConversation, productStream } from "../conversation";
import { outcomeLine } from "./stage";

const PRODUCT = "tidepool-mobile";
/** A question the role takes its time to answer. */
const SLOWLY = `How far along is the offline map?\n${outcomeLine("streams")}`;
const thread = (page: Page) => page.getByRole("log", { name: /^Conversation with / });
const written = (page: Page) => thread(page).locator('[data-who="writing"]');
const pill = (page: Page) => page.getByRole("button", { name: /Jump to the newest/ });
const caret = (page: Page) => written(page).locator('span[aria-hidden="true"]').last();
/** How far the thread is from its end. */
const left = (page: Page) => thread(page).evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));

/** Asks, and stops the answer before it lands: what the page was told of it by then stays on screen
 *  for as long as the test needs, and `land` lets the rest through. */
async function midAnswer(page: Page, question = SLOWLY) {
  const stream = await productStream(page);
  const box = await newConversation(page, PRODUCT);
  const held: Frame[] = [];
  let holding = true;
  stream.toPage = (f) => {
    const ends = f.kind === "reply" || f.kind === "staged" || (f.kind === "presence" && f.state !== "thinking") || (f.kind === "status" && !f.text);
    if (!holding || !ends) return f;
    held.push(f);
    return null;
  };
  await box.fill(question);
  await box.press("Enter");
  await expect.poll(() => held.some((f) => f.kind === "status"), { message: "the role did not finish its answer", timeout: 40_000 }).toBe(true);
  const turn = String(stream.says()[0]!.id);
  return {
    stream,
    box,
    /** The role writes on: the text so far, whole. */
    write: (text: string) => stream.tell({ kind: "reply_partial", conversation: "", turn, text, n: text.length }),
    land() {
      holding = false;
      for (const f of held) stream.tell(f);
    },
  };
}
const LONG = Array.from({ length: 40 }, (_, n) => `Paragraph ${n + 1} of an answer that is longer than the screen it is read on.`);

test("an answer is read as it is written, and the conversation keeps it once", async ({ page }) => {
  const stream = await productStream(page);
  const box = await newConversation(page, PRODUCT);
  const first = firstStage(stream);
  await box.fill(SLOWLY);
  await box.press("Enter");
  // What it is doing before it writes, in the server's words.
  await expect(written(page)).toContainText(`is ${await first.words()}`);
  first.release();
  await expect(written(page), "no word of the answer was drawn before it was whole").toContainText("answering…");
  await expect(bubbles(page, "agent", /./)).toHaveCount(1, { timeout: 40_000 });
  await expect(written(page)).toHaveCount(0);

  const partials = stream.received.filter((f) => f.kind === "reply_partial").map((f) => String(f.text));
  const reply = String(stream.received.find((f) => f.kind === "reply")!.text);
  expect(partials.length).toBeGreaterThan(1);
  expect(partials.every((text) => reply.startsWith(text))).toBe(true);
});

test("while an answer is written the person scrolls, writes and sends, and a pill brings them back to the newest", async ({ page }) => {
  const answer = await midAnswer(page);
  answer.write(LONG.slice(0, 30).join("\n\n"));
  await expect(written(page)).toContainText("Paragraph 30 of");
  await expect.poll(() => left(page), { message: "the thread did not follow the words" }).toBeLessThan(2);
  await expect(pill(page)).toHaveCount(0);

  await thread(page).hover();
  await page.mouse.wheel(0, -600);
  await expect.poll(() => left(page)).toBeGreaterThan(300);
  const top = await thread(page).evaluate((el) => el.scrollTop);
  answer.write(LONG.join("\n\n"));
  await expect(written(page)).toContainText("Paragraph 40 of");
  expect(await thread(page).evaluate((el) => el.scrollTop), "the words moved the page under the reader").toBe(top);

  await answer.box.fill("And the tide tables?");
  await answer.box.press("Enter");
  await expect(bubbles(page, "me", "And the tide tables?")).toHaveCount(1);
  await expect(pill(page)).toHaveText(/is still answering · Jump to the newest$/);
  await pill(page).click();
  await expect.poll(() => left(page)).toBeLessThan(2);
  await expect(pill(page)).toHaveCount(0);
  await expect(thread(page)).toBeFocused();

  answer.land();
  await expect(bubbles(page, "agent", /./).first()).toBeVisible();
});

test("what was read of an answer stays when the connection drops, and the answer that landed meanwhile replaces it", async ({ page }) => {
  const answer = await midAnswer(page);
  await expect(written(page)).toContainText("answering…");
  await answer.stream.drop();
  // The history handed on coming back holds the answer: the core recorded it, and only the page was kept from it.
  await expect(bubbles(page, "agent", /./)).toHaveCount(1);
  await expect(written(page)).toHaveCount(0);
});

test("a page that opens the conversation in the middle of an answer is told what was written so far", async ({ page, context }) => {
  const box = await newConversation(page, PRODUCT);
  await box.fill(SLOWLY);
  await box.press("Enter");
  await expect(written(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/p/${PRODUCT}/product`);
  await expect(written(other)).toBeVisible();
  await expect(bubbles(other, "agent", /./)).toHaveCount(1, { timeout: 40_000 });
  await expect(written(other)).toHaveCount(0);
});

for (const theme of ["dark", "light"] as const) {
  test(`an answer being written has no serious accessibility violation in ${theme}, and no motion for who asks for none`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
    const answer = await midAnswer(page);
    answer.write(`${LONG.join("\n\n")}\n\n- the last item`);
    await expect(written(page)).toContainText("the last item");
    await expect(written(page)).toHaveAttribute("aria-busy", "true");
    await expect(caret(page)).toBeVisible();
    await expect.poll(() => caret(page).evaluate((el) => el.getAnimations().length), { message: "the caret still blinks" }).toBe(0);
    await thread(page).hover();
    await page.mouse.wheel(0, -600);
    answer.write(`${LONG.join("\n\n")}\n\n- the last item, and more`);
    await expect(pill(page)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

test("on a phone the pill is inside the screen and over nothing but the thread", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const stream = await productStream(page);
  // The answer is this test's: the core says the role rests, which ends an answer being written.
  stream.toPage = (f) => (f.kind === "presence" ? null : f);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect(thread(page)).toBeVisible();
  await expect.poll(() => stream.histories.length).toBeGreaterThan(0);
  stream.tell({ kind: "presence", state: "thinking", ahead: 0, stage: "writing the answer" });
  stream.tell({ kind: "reply_partial", conversation: "", turn: "m", text: LONG.join("\n\n"), n: 1 });
  await expect(written(page)).toContainText("Paragraph 40 of");
  await thread(page).hover();
  await page.mouse.wheel(0, -600);
  stream.tell({ kind: "reply_partial", conversation: "", turn: "m", text: `${LONG.join("\n\n")} More.`, n: 2 });
  await expect(pill(page)).toBeVisible();
  // Both at one moment. The person's role gives a phone's bar a row more as it lands, which pushes the room down until it
  // measures itself again (--room-top): before that is painted, and not before a test can ask.
  const [on, over] = await pill(page).evaluate((el) => [el, el.parentElement!.querySelector("[role=log]")!].map((e) => e.getBoundingClientRect().toJSON() as DOMRect) as [DOMRect, DOMRect]);
  expect(on.x).toBeGreaterThanOrEqual(0);
  expect(on.x + on.width).toBeLessThanOrEqual(390);
  expect(on.height, "the pill's words broke in two").toBeLessThan(34);
  expect(on.y).toBeGreaterThan(over.y);
  expect(on.y + on.height).toBeLessThanOrEqual(over.y + over.height);
});
