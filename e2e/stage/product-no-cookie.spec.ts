// A browser that keeps no cookies from the panel, before the real core: it cannot be told from any other,
// so the core opens the project's room where the page asks for the person's own conversation, and refuses
// one asked for by name (`api/product_chat.py`, `conversation_for`). The page says what the core said, and
// what a person writes there is theirs until they send it to the room. Every other promise of it is held
// by `src/features/product/WhoReads.test.tsx`, where the core is a stand-in; what only this can say is
// that the core answers so.
import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { bubbles, productStream } from "../conversation";
import { expect, test } from "../test";

const PRODUCT = "tidepool-mobile";
const PRIVATE = /private|only you/i;
const rail = (page: Page) => page.getByRole("complementary", { name: "Conversations" });
const why = (page: Page) => page.getByRole("group", { name: "Who reads this conversation" });

/** The page asks for a cookie and the browser drops it, as one told to block this site's cookies does. */
async function keepsNoCookie(page: Page, session = "") {
  await page.addInitScript(
    ({ key, session }) => {
      const kept = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
      Object.defineProperty(document, "cookie", {
        configurable: true,
        get: () => kept.get!.call(document) as string,
        set: (value: string) => {
          if (!value.startsWith("beeverforge_visitor=")) kept.set!.call(document, value);
        },
      });
      localStorage.setItem("bf.prod.room", "0");
      if (session) localStorage.setItem(key, session);
    },
    { key: `bf.prod.session.${PRODUCT}`, session },
  );
}

test("the core opens the room in place of one's own conversation: the page says the project reads it, and a message goes there only when the person sends it", async ({ page, context }) => {
  await keepsNoCookie(page);
  const stream = await productStream(page);
  // Nothing is let through, so the room the other tests read is left as it was.
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect.poll(() => stream.histories.length).toBeGreaterThan(0);
  expect((await context.cookies()).map((c) => c.name)).not.toContain("beeverforge_visitor");
  expect(stream.sent.find((f) => f.kind === "subscribe"), "the page did not ask for the person's own").toMatchObject({ room: false });
  expect(stream.received.find((f) => f.kind === "subscribed"), "the core opened something else than the room").toMatchObject({ private: false, room: true });

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Project room", level: 1 })).toBeVisible();
  await expect(why(page)).toContainText("The project reads what is written here");
  await expect(rail(page).getByRole("button", { name: "New conversation", exact: true })).toBeDisabled();
  await expect(rail(page)).not.toContainText(PRIVATE);
  await expect(main.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) })).not.toContainText(PRIVATE);

  const WORDS = "Which prices did we agree on?";
  const box = page.getByLabel(/^Message /);
  await box.fill(WORDS);
  await box.press("Enter");
  const mine = bubbles(page, "me", WORDS);
  await expect(mine).toContainText("Not sent: this browser can only write to the project room");
  expect(await seriousViolations(page)).toEqual([]);
  expect(stream.says(), "a message written for the person alone went to the room").toEqual([]);

  await mine.getByRole("button", { name: "Send it to the project room" }).click();
  await expect.poll(() => stream.says().length).toBe(1);
  expect(String(stream.says()[0]!.text)).toMatch(new RegExp(`^@\\S+ ${WORDS.replace("?", "\\?")}$`));
  expect(stream.sent.filter((f) => f.kind === "subscribe").at(-1)).toMatchObject({ room: true });
  await expect(rail(page).getByRole("button", { name: /^# Project room/ })).toHaveAttribute("aria-current", "true");
  await expect(why(page)).toHaveCount(0);
});

test("the core refuses one of the person's own by name: its sentence is shown, and no new conversation is offered", async ({ page }) => {
  await keepsNoCookie(page, "0123456789abcdef");
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect.poll(() => stream.received.filter((f) => f.kind === "refused").length).toBeGreaterThan(0);
  const said = String(stream.received.find((f) => f.kind === "refused")!.why);
  await expect(page.getByRole("log").getByText(said)).toBeVisible();
  await expect(why(page)).toContainText("This browser has no conversation of its own");
  await expect(rail(page).getByRole("button", { name: "New conversation", exact: true })).toBeDisabled();
  await expect(rail(page)).not.toContainText(PRIVATE);
});
