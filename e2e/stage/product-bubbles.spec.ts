// What a line of the product conversation says in its bubble. These carry the promises the core's
// guards hold `panel.html` to (#16, slice b); each test names the core's file it carries.
import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../test";
import { bubbles, newConversation, productStream } from "../conversation";

const PRODUCT = "tidepool-mobile";
/** The role's name on this line, as the core's `product_sessions` gives it. */
const ROLE = "Nina";

// Core: tests/test_the_product_owner_s_page.py
test.describe("a bubble of the product conversation", () => {
  /** Tells the page `turns` as its conversation's history, until `drawn` shows them. A new
   *  conversation opens its own socket, so the server's history for it can come after one told
   *  too early and replace it (the image job's run met exactly that): the telling is repeated, and
   *  a history frame is a whole replacement, so repeating it adds nothing. */
  async function told(page: Page, turns: Record<string, unknown>[], drawn: (page: Page) => Locator) {
    const stream = await productStream(page);
    await newConversation(page, PRODUCT);
    // The role's name is read with the conversations, and the box says it: a name in the thread would
    // need a line said first.
    await expect(page.getByLabel(`Message ${ROLE}`)).toBeVisible();
    // And the last connection opened has been handed its history, which is the one that replaces.
    await expect.poll(() => stream.connections > 0 && stream.historyOn === stream.connections, { timeout: 20_000 }).toBe(true);
    await expect(async () => {
      stream.tell({ kind: "history", turns, staged: null, earlier: "" });
      await expect(drawn(page)).toHaveCount(1, { timeout: 1_500 });
    }).toPass({ timeout: 20_000 });
    return stream;
  }

  test("the role's sign-off naming the role is not repeated under its name (test_the_role_s_sign_off_is_not_repeated_under_its_own_name)", async ({ page }) => {
    const reply = (p: Page) => bubbles(p, "agent", "Tudo certo.");
    await told(page, [{ id: "r1", role: "agent", actor: ROLE, text: `Tudo certo.\n\n— ${ROLE}`, ts: new Date().toISOString(), mine: false }], reply);
    await expect(reply(page)).toContainText(ROLE);
    await expect(reply(page), "the sign-off is drawn under the name that already says who wrote it").not.toContainText(`— ${ROLE}`);
  });

  test("a message of files alone shows the files, not their placeholder (test_a_message_of_files_alone_shows_the_files_not_their_placeholder)", async ({ page }) => {
    const mine = (p: Page) => bubbles(p, "me", "tela.png");
    await told(page, [{ id: "p1", role: "person", actor: "you", text: "[tela.png]", ts: new Date().toISOString(), mine: true, attachments: [{ id: "f1", name: "tela.png", size: 10 }] }], mine);
    await expect(mine(page).getByRole("list", { name: "Files" })).toContainText("tela.png");
    await expect(mine(page), "the files' placeholder is drawn as words beside the files").not.toContainText("[tela.png]");
  });
});
