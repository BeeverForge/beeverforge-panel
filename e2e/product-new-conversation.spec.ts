// A conversation just started, before the first message is stored. These carry the promises the
// core's guards hold `panel.html` to (#16, slice b); each test names the core's file it carries.
import { expect, test } from "@playwright/test";
import { newConversation } from "./conversation";

const PRODUCT = "tidepool-mobile";

// Core: tests/test_the_product_owner_s_page.py
test.describe("a conversation just started", () => {
  test("is listed and marked as the one open before its first message, with nothing to rename or delete (test_a_new_conversation_is_listed_before_its_first_message, test_only_one_s_own_kept_conversations_carry_a_menu)", async ({ page }) => {
    await newConversation(page, PRODUCT);
    const rail = page.getByRole("complementary", { name: "Conversations" });
    const fresh = rail.getByRole("button", { name: /^New conversation\s*say something to start it/ });
    await expect(fresh).toHaveCount(1);
    await expect(fresh).toHaveAttribute("aria-current", "true");
    // The one open is the only one marked: not the room, not the person's first conversation.
    await expect(rail.locator("[aria-current]")).toHaveCount(1);
    // Nothing was said in it: no menu to rename or delete it, as the core's list has none for it.
    // A row's menu is drawn only while it is hovered or holds focus, so the row is hovered first: a menu
    // added to this entry would be there to count.
    const row = fresh.locator("xpath=..");
    await row.hover();
    await expect(row.getByRole("button", { name: "Rename" })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Delete" })).toHaveCount(0);
  });
});
