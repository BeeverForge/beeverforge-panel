// BeeverForge/beeverforge-panel#318: the product room walked from end to end by one person, on a wide screen, a
// laptop's and a phone, in front of a real core. Each step has a spec of its own that holds what it promises in
// detail; this one holds that they work ONE AFTER ANOTHER ON ONE PAGE, at every width the room is laid out for.
// The messages, the role's answers and the deletion are the core's. The proposals, the long answer and the
// yes to a requirement are the test's, in the core's shapes: the stage's panel is open, and the core takes those
// from a person it can name.
import type { Locator, Page } from "@playwright/test";
import { aProposal, bubbles, type Frame, newConversation, productStream, productView } from "../conversation";
import { expect, test } from "../test";
import { outcomeLine } from "./stage";

const PRODUCT = "harbour-ledger";
const words = (n: number) => Array.from({ length: n }, (_, i) => ["the", "report", "counts", "each", "open", "invoice", "once"][i % 7]).join(" ");

/** The core's answer to what this person may do, with a requirement theirs to settle, and the acts that settle one
 *  taken in its place. Returns what was sent. */
async function asProductOwner(page: Page) {
  const settled: Frame[] = [];
  await page.route(
    (url) => url.pathname === "/api/v1/may",
    async (route) => {
      const response = await route.fetch();
      const said = (await response.json()) as { actions?: Frame };
      await route.fulfill({ response, json: { ...said, actions: { ...said.actions, product_accept: { allowed: true }, product_drop: { allowed: true } } } });
    },
  );
  for (const name of ["product_accept", "product_drop"])
    await page.route(`**/api/act/${name}`, async (route) => {
      settled.push({ name, ...(route.request().postDataJSON() as { params: Frame }).params });
      await route.fulfill({ json: { ok: true, message: `${name} was done`, code: "", data: {} } });
    });
  return settled;
}

for (const { width, height, finger } of [
  { width: 1440, height: 900, finger: false },
  { width: 1024, height: 768, finger: false },
  { width: 390, height: 844, finger: true },
]) {
  test.describe(`at ${width}px`, () => {
    // Playwright's Firefox has no `isMobile`; the width and the finger are what the room is laid out by.
    test.use({ viewport: { width, height }, hasTouch: finger, isMobile: finger && process.env.STAGE_BROWSER !== "firefox" });

    test("a person talks, answers, reads, settles and tidies up, all in the one room", async ({ page, context }) => {
      const phone = width <= 760;
      const docked = width >= 1280;
      const press = (at: Locator) => (finger ? at.tap() : at.click());
      const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
      /** After each step: nothing hangs over the edge, and the page still has its one `main`. */
      const sound = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
        await expect(page.locator("main, [role=main]")).toHaveCount(1);
      };
      /** Out of the panel: closed beside the conversation, or back from the sheet over it. */
      const leave = () => press(button(phone ? "Back to the conversation" : "Close the panel"));

      const settled = await asProductOwner(page);
      const stream = await productStream(page);
      const box = await newConversation(page, PRODUCT);
      const run = Date.now();
      const first = `How far is the export, ${run}?`;

      await test.step("sends a message while an answer is being written", async () => {
        await box.fill(`${first}\n${outcomeLine("streams")}`);
        await box.press("Enter");
        const writing = page.getByRole("log").locator('[data-who="writing"]');
        await expect(writing).toContainText("answering");
        await box.fill("And the totals?");
        await press(button("Send"));
        await expect(bubbles(page, "me", "And the totals?")).toBeVisible();
        await expect(box).toHaveValue("");
        await expect(writing, "the answer had ended: nothing was sent during it").toContainText("answering");
        // Both are answered, each on its own.
        await expect(bubbles(page, "agent", /./)).toHaveCount(2, { timeout: 60_000 });
        await expect(bubbles(page, "me", "And the totals?")).not.toContainText("sending");
        await sound();
      });

      await test.step("answers a proposal on the reply that asked", async () => {
        const proposal = aProposal();
        await proposal.on(page, stream);
        stream.tell({ kind: "reply", seq: 90, id: "90.0", text: "Shall I record the export?", type: "answer", in_reply_to: "w1", options: { ...proposal.STAGED, typed: "" }, final: true });
        const reply = bubbles(page, "agent", "Shall I record the export?");
        await press(reply.getByRole("button", { name: "Confirm and record" }));
        await expect(reply.getByRole("group", { name: "Your answer" })).toContainText(proposal.SAID.approve);
        await sound();
      });

      await test.step("answers another in For you", async () => {
        const proposal = aProposal();
        await proposal.inForYou(page, stream);
        await proposal.on(page, stream);
        stream.tell({ kind: "reply", seq: 91, id: "91.0", text: "And the totals too?", type: "answer", in_reply_to: "w2", options: { ...proposal.STAGED, typed: "" }, final: true });
        const listed = (await productView(page, "For you")).getByRole("listitem").filter({ hasText: proposal.TEXT });
        await press(listed.getByRole("button", { name: "Do not record" }));
        await expect(listed.getByRole("group", { name: "Your answer" })).toContainText(proposal.SAID.reject);
        await sound();
        await leave();
        await expect(bubbles(page, "agent", "And the totals too?").getByRole("group", { name: "Your answer" })).toContainText(proposal.SAID.reject);
      });

      await test.step("opens the panel and resizes it", async () => {
        const panel = await productView(page, "Requirements");
        const edge = panel.getByRole("separator", { name: "Resize the panel" });
        if (phone) {
          // A sheet the size of the screen: there is no edge to move.
          await expect(edge).toHaveCount(0);
          expect((await panel.boundingBox())!.width).toBe(width);
          return;
        }
        const was = (await panel.boundingBox())!;
        const at = (await edge.boundingBox())!;
        await page.mouse.move(at.x + at.width / 2, at.y + 200);
        await page.mouse.down();
        await page.mouse.move(at.x + at.width / 2 - 80, at.y + 200, { steps: 4 });
        await page.mouse.up();
        expect((await panel.boundingBox())!.width).toBeCloseTo(was.width + 80, 0);
        await edge.press("ArrowRight");
        expect((await panel.boundingBox())!.width).toBeCloseTo(was.width + 64, 0);
        await expect(box).toBeVisible();
        await sound();
      });

      await test.step("accepts a requirement and drops one, each on its own row", async () => {
        const row = page.getByRole("complementary", { name: "Requirements", exact: true }).getByRole("listitem").filter({ hasText: "read from the code" });
        await press(row.getByRole("button", { name: "Accept", exact: true }));
        const accept = row.getByRole("group", { name: /^Accept requirement \d+\?$/ });
        await expect(accept).toBeInViewport({ ratio: 1 });
        expect(settled, "it was accepted before the person said yes").toEqual([]);
        await press(accept.getByRole("button", { name: /^Accept requirement/ }));
        await expect(accept).toHaveCount(0);

        await press(row.getByRole("button", { name: "Drop", exact: true }));
        const drop = row.getByRole("group", { name: /^Drop requirement \d+\?$/ });
        await drop.getByLabel("Why is it dropped?").fill("nobody reads it");
        await expect(drop).toBeInViewport({ ratio: 1 });
        await press(drop.getByRole("button", { name: /^Drop requirement/ }));
        await expect(drop).toHaveCount(0);
        expect(settled).toMatchObject([
          { name: "product_accept", yes: true },
          { name: "product_drop", yes: true, reason: "nobody reads it" },
        ]);
        await sound();
        await leave();
        await expect(box).toBeVisible();
      });

      await test.step("opens a long answer", async () => {
        stream.tell({ kind: "reply", seq: 92, id: "92.0", text: `${words(110)}.\n\n${words(150)}.\n\n${words(150)} end.`, type: "answer", in_reply_to: "w3", options: null, final: true });
        await press(button("Read the rest of the answer"));
        await expect(button("Show less")).toBeVisible();
        await expect(page.getByRole("log").getByText(/once the report end\.$|end\.$/)).toBeVisible();
        await sound();
      });

      await test.step("sends a message while offline, which goes when the network is back", async () => {
        const text = "Written on the train.";
        stream.down = true;
        await context.setOffline(true);
        await stream.route!.close();
        await expect(page.getByRole("group", { name: "The connection" })).toBeVisible();
        await box.fill(text);
        await press(button("Send"));
        const mine = bubbles(page, "me", text);
        await expect(mine).toContainText("Waits to send");
        expect(stream.says().filter((f) => f.text === text)).toEqual([]);
        await sound();
        stream.down = false;
        await context.setOffline(false);
        await expect(mine).not.toContainText("Waits to send");
        await expect(mine).not.toContainText("sending");
        await expect(page.getByRole("group", { name: "The connection" })).toHaveCount(0);
        expect(stream.says().filter((f) => f.text === text), "it was sent once").toHaveLength(1);
      });

      await test.step("deletes the conversation, on its own row", async () => {
        if (!docked) await press(button("Show the conversations"));
        const rail = page.getByRole("complementary", { name: "Conversations" });
        const open = rail.getByRole("button", { name: new RegExp(`^How far is the export, ${run}`) });
        const row = open.locator("..");
        await open.hover();
        await press(row.getByRole("button", { name: "Delete", exact: true }));
        const question = row.getByRole("group", { name: /^Delete / });
        await expect(question).toBeInViewport({ ratio: 1 });
        await press(question.getByRole("button", { name: "Delete conversation" }));
        await expect(open).toHaveCount(0);
        await expect(rail.getByRole("button", { name: "New conversation", exact: true })).toBeFocused();
        await sound();
      });
    });
  });
}