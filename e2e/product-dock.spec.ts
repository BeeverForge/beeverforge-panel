// BeeverForge/beeverforge-panel#96 (E87, E88; part of #16), carrying the core's
// tests/test_the_panel_is_a_chat.py "chat on every page": the product role can be reached from a
// project's other pages, in a drawer that holds the room's own conversation, and a message sent there
// carries the page it was written on. Not offered on the floor, in the product room's own pages, or
// for a project with no product role. Against the simulator, which plays the role.
import { expect, test, type Page } from "@playwright/test";
import { productStream } from "./conversation";

const PRODUCT = "harbour-ledger";
const NO_PRODUCT = "atlas-docs";

const dock = (page: Page) => page.getByRole("button", { name: /^Ask the product/ });
const drawer = (page: Page) => page.getByRole("dialog", { name: `${PRODUCT}'s product` });

test("a project's board offers the product, in a drawer, and a message from it names the board", async ({ page }) => {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/board`);
  await dock(page).click();
  await expect(drawer(page)).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("Which of these is blocked?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "board", project: PRODUCT });
});

test("the same conversation is there from the line's own page, and Escape closes it", async ({ page }) => {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}`);
  await dock(page).click();
  await expect(drawer(page)).toBeVisible();
  await expect(drawer(page).getByRole("group", { name: "Which conversation" })).toBeVisible();
  const box = drawer(page).getByLabel(/^Message /);
  await box.fill("What is the line doing?");
  await box.press("Enter");
  await expect.poll(() => stream.says().length).toBe(1);
  expect(stream.says()[0]!.context).toEqual({ page: "project", project: PRODUCT });
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  await expect(dock(page)).toBeFocused();
});

test("it is not offered on the floor, in the product room, or for a project with no product role", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /^Find/ })).toBeVisible();
  await expect(dock(page)).toHaveCount(0);

  await page.goto(`/p/${PRODUCT}/product`);
  await expect(page.getByRole("navigation", { name: "The product" })).toBeVisible();
  await expect(dock(page)).toHaveCount(0);

  await page.goto(`/p/${NO_PRODUCT}`);
  await expect(page.getByRole("navigation", { name: `Pages of ${NO_PRODUCT}` }).first()).toBeAttached();
  await expect(dock(page)).toHaveCount(0);
});
