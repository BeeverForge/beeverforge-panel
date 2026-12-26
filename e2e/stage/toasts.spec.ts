// BeeverForge/beeverforge-panel#286. A toast stands clear of an open dialog or drawer: after a
// refusal, the control a person reaches for is the one pressed, with the refusal still on screen,
// and dismissing a toast leaves the dialog open with what was typed in it. Every write is answered
// here, so nothing on the stage's board changes.
import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "../test";

const toasts = (page: Page) => page.getByRole("region", { name: "Notifications" }).getByRole("listitem");
const refused = (message: string) => ({ json: { ok: false, message, code: "unavailable", data: {} } });

/** Each toast that lies over an open dialog or drawer, named by the toast's title and the
 *  dialog's. A dialog behind another is still open, and its controls are back as soon as the one
 *  in front closes. */
function overlaps(page: Page) {
  return page.evaluate(() => {
    const named = (el: Element) => document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent ?? el.getAttribute("aria-label") ?? "a dialog";
    const found: string[] = [];
    for (const toast of document.querySelectorAll('[aria-label="Notifications"] li')) {
      const t = toast.getBoundingClientRect();
      for (const dialog of document.querySelectorAll('[role="dialog"]')) {
        const d = dialog.getBoundingClientRect();
        if (t.left < d.right && t.right > d.left && t.top < d.bottom && t.bottom > d.top) found.push(`the toast "${toast.querySelector("strong")?.textContent}" lies over "${named(dialog)}"`);
      }
    }
    return found;
  });
}

/** What a press at the centre of a control reaches where it is now, neither scrolled to nor
 *  uncovered first: "" when it is the control, else the text of what lies over it. On a phone the
 *  form gives up its foot to the toast, and the button just pressed must still be there. */
function over(control: Locator) {
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (top && el.contains(top)) return "";
    return (top?.closest("li") ?? top)?.textContent?.trim() || "nothing at all";
  });
}

async function newCard(page: Page) {
  await page.goto("/p/atlas-docs/board?create=true");
  const form = page.getByRole("dialog", { name: "New card" });
  // THE FORM OPENS BEFORE THE BOARD IS READ and takes from that read what it names: the backlog's
  // column, which is the one a card is sent to, and the queue's row, which makes the form taller.
  // A press on Create before the read arrives sends the card with no column, so that the second
  // send, made once it has arrived, differs from the first; on a phone the form is then taller by
  // the queue's row and a press at the centre of the button just pressed reaches nothing at all
  // (#342). In the traces of two failed Windows runs the read took 438 and 436 ms, and the first
  // press came about 70 ms before it ended. So the form is used once it names where a card goes.
  await expect(form.getByRole("radio", { name: /Backlog/ })).toBeVisible();
  await form.getByLabel("Title").fill("Kept through a refusal");
  await form.getByLabel(/Objective/).fill("Readers print the setup guide for site visits.");
  await form.getByLabel("Criterion 1").fill("printing a guide page drops the navigation");
  return form;
}

/** A new card refused and sent again from the same button, the board read after `boardHeldMs` more
 *  than it takes. The form must have the board's columns before it is used (`newCard`), so a read
 *  held for a second and a half changes nothing for it: without that wait the first press goes out
 *  with no column and the second with the backlog's, whatever the runner's speed (#342). */
async function refusedNewCardIsSentAgain(page: Page, boardHeldMs: number) {
  const sent: unknown[] = [];
  if (boardHeldMs) {
    await page.route("**/api/v1/board/atlas-docs", async (route) => {
      await new Promise((done) => setTimeout(done, boardHeldMs));
      await route.continue();
    });
  }
  await page.route("**/api/act/card_create", async (route) => {
    sent.push((route.request().postDataJSON() as { params: unknown }).params);
    await route.fulfill(sent.length === 1 ? refused("the board is not available just now") : { json: { ok: true, message: "opened #9286", code: "", data: { issue: "9286" } } });
  });
  const form = await newCard(page);
  const create = form.getByRole("button", { name: "Create card" });
  await create.click();
  // Found by its role, so it is in the tree a screen reader reads while the form is open.
  const refusal = toasts(page).filter({ hasText: "Creating the card — not done" });
  await expect(refusal).toContainText("the board is not available just now");
  await expect(create).toBeEnabled();

  await expect.poll(() => overlaps(page), { message: "no toast lies over the form" }).toEqual([]);
  await expect.poll(() => over(create), { message: "what a press on Create card reaches, when it is not the button" }).toBe("");
  await create.click();
  await expect(page.getByRole("dialog", { name: /^#9286\b/ })).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  // The card goes to the column the board names, both times: the form was ready when it was used.
  expect(sent[0]).toMatchObject({ column: "Backlog" });
  // Nothing was dismissed to reach the button.
  await expect(refusal).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
}

// The issue was measured in a 1440 by 900 window, the suite's own. On a phone the drawer is the
// whole width, so there is no column beside it for a toast to stand in.
for (const [where, viewport] of [
  ["in a desktop window", { width: 1440, height: 900 }],
  ["on a phone", { width: 375, height: 800 }],
] as const) {
  test.describe(where, () => {
    test.use({ viewport });

    test("a refused new card is sent again from its own button, with the refusal still on screen", async ({ page }) => {
      await refusedNewCardIsSentAgain(page, 0);
    });

    test("a refused new card is sent again from its own button when the board is read late", async ({ page }) => {
      await refusedNewCardIsSentAgain(page, 1500);
    });

    test("a refused close keeps its dialog over the card's drawer, both clear of the toast", async ({ page }) => {
      let asked = 0;
      await page.route("**/api/act/card_close", async (route) => {
        asked++;
        await route.fulfill(refused("the tracker would not close it"));
      });
      await page.goto("/p/atlas-docs/board");
      await page.locator("[data-card]").first().click();
      await page.getByRole("dialog").getByRole("button", { name: /^Close card/ }).click();
      const ask = page.getByRole("dialog", { name: /^Close card/ });
      await ask.getByRole("textbox").fill("filed twice");
      const confirm = ask.locator('button[type="submit"]');
      await confirm.click();
      await expect(toasts(page).filter({ hasText: "Closing the card — not done" })).toContainText("the tracker would not close it");
      await expect(ask.getByRole("textbox")).toHaveValue("filed twice");

      await expect.poll(() => overlaps(page), { message: "no toast lies over the dialog or the drawer behind it" }).toEqual([]);
      await expect.poll(() => over(confirm), { message: "what a press on the dialog's confirm reaches, when it is not the button" }).toBe("");
      await confirm.click();
      await expect.poll(() => asked).toBe(2);
      await page.unrouteAll({ behavior: "wait" });
    });
  });
}

// On a phone the toast takes a strip at the foot of the form, and the form stays at its end so that
// the button just pressed is still in sight (toast.tsx). A person, or a click that retries, leaves the
// button in sight a few pixels short of that end: the padding after it. #342: the strip then took the
// button, which a failed run showed 20 px short of the end with the strip's 105 px taken.
test.describe("on a phone, the form stops short of its end", () => {
  test.use({ viewport: { width: 375, height: 800 } });
  for (const short of [3, 10, 20]) {
    test(`${short}px short of it, the refused button is still in sight to press again`, async ({ page }) => {
      await page.route("**/api/act/card_create", (route) => route.fulfill(refused("the board is not available just now")));
      const form = await newCard(page);
      // The verdict is the last thing that moves the form; the press is made once it has.
      await expect(form.getByRole("status")).toContainText("Pickup would take this card");
      await form.locator("[data-scrolls]").evaluate((body, left) => {
        body.scrollTop = body.scrollHeight - body.clientHeight - left;
      }, short);
      const create = form.getByRole("button", { name: "Create card" });
      await create.click();
      await expect(toasts(page).filter({ hasText: "Creating the card — not done" })).toBeVisible();
      await expect.poll(() => over(create), { message: `what a press on Create card reaches, ${short}px short of the form's end` }).toBe("");
      await page.unrouteAll({ behavior: "wait" });
    });
  }
});

test("dismissing a toast leaves the form open, with what was typed in it", async ({ page }) => {
  await page.route("**/api/act/card_create", (route) => route.fulfill(refused("the board is not available just now")));
  const form = await newCard(page);
  await form.getByRole("button", { name: "Create card" }).click();
  const refusal = toasts(page).filter({ hasText: "Creating the card — not done" });
  await refusal.getByRole("button", { name: "Dismiss" }).click();
  await expect(refusal).toHaveCount(0);
  // Radix took a press on a toast for a press outside the form, and closed it with the draft.
  await expect(form, "the form closed when its toast was dismissed").toBeVisible();
  await expect(page).toHaveURL(/[?&]create=true\b/);
  await expect(form.getByLabel("Title")).toHaveValue("Kept through a refusal");
  await expect(form.getByLabel("Criterion 1")).toHaveValue("printing a guide page drops the navigation");
  // Radix keeps focus in the form: on the box itself when the press took it, so Tab goes on there.
  await expect.poll(() => form.evaluate((box) => box.contains(document.activeElement)), { message: "focus left the form" }).toBe(true);
  await page.unrouteAll({ behavior: "wait" });
});
