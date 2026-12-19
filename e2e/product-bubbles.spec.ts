// What a line of the product conversation says in its bubble. These carry the promises the core's
// guards hold `panel.html` to (#16, slice b); each test names the core's file it carries.
import { expect, test } from "@playwright/test";
import { bubbles, newConversation, productStream } from "./conversation";

const PRODUCT = "tidepool-mobile";
/** The role's name as the simulator's `product_sessions` gives it. */
const ROLE = "Nina";

// Core: tests/test_the_product_owner_s_page.py
test.describe("a bubble of the product conversation", () => {
  async function told(page: Parameters<typeof newConversation>[0], turns: Record<string, unknown>[]) {
    const stream = await productStream(page);
    await newConversation(page, PRODUCT);
    // The page is subscribed once the server's own history has come: a frame told before it would be replaced by it.
    await expect.poll(() => stream.histories.length).toBeGreaterThan(0);
    // The role's name is read with the conversations, and the box says it: a name in the thread would need a line said first.
    await expect(page.getByLabel(`Message ${ROLE}`)).toBeVisible();
    stream.tell({ kind: "history", turns, staged: null, earlier: "" });
    return stream;
  }

  test("the role's sign-off naming the role is not repeated under its name (test_the_role_s_sign_off_is_not_repeated_under_its_own_name)", async ({ page }) => {
    await told(page, [{ id: "r1", role: "agent", actor: ROLE, text: `Tudo certo.\n\n— ${ROLE}`, ts: new Date().toISOString(), mine: false }]);
    const reply = bubbles(page, "agent", "Tudo certo.");
    await expect(reply).toHaveCount(1);
    await expect(reply).toContainText(ROLE);
    await expect(reply, "the sign-off is drawn under the name that already says who wrote it").not.toContainText(`— ${ROLE}`);
  });

  test("a message of files alone shows the files, not their placeholder (test_a_message_of_files_alone_shows_the_files_not_their_placeholder)", async ({ page }) => {
    await told(page, [{ id: "p1", role: "person", actor: "you", text: "[tela.png]", ts: new Date().toISOString(), mine: true, attachments: [{ id: "f1", name: "tela.png", size: 10 }] }]);
    const mine = bubbles(page, "me", "tela.png");
    await expect(mine.getByRole("list", { name: "Files" })).toContainText("tela.png");
    await expect(mine, "the files' placeholder is drawn as words beside the files").not.toContainText("[tela.png]");
  });
});
