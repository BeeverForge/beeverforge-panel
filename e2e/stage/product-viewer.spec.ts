// BeeverForge/beeverforge-panel#335. The product's room, for a person who may only read it. What they may do
// is the answer of the core that knows them (`e2e/viewer.ts`); its requirements, its cards and its documents are
// that core's too. The conversation, a proposal that waits among it, and the agenda that lists it are the
// test's (`aRoomToRead`).
import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { aRoomToRead, type Frame, productView, viewButton, WAITS } from "../conversation";
import { expect, test } from "../test";
import { asRequester, asViewer } from "../viewer";

const PRODUCT = "harbour-ledger";
/** What the room reads as it opens and as its views do: asked for as acts are, and none changes anything. */
const READS = ["product_sessions", "product_agenda", "product_requirements", "product_board", "product_status"].map((name) => `/api/act/${name}`);
/** What the room writes. The core refuses each of them to a viewer. */
const WRITES = ["product_say", "product_answer", "product_session_rename", "product_session_delete", "product_break_down", "product_accept", "product_drop", "product_file_attachment", "product_discard_attachment"];

const box = (page: Page) => page.getByRole("textbox", { name: /^Message / });

/** The room as the viewer's: what the page wrote to the server, and what it said on the socket. */
async function asReader(page: Page) {
  const written: string[] = [];
  const said: Frame[] = [];
  page.on("request", (r) => void (r.method() !== "GET" && r.url().includes("/api/") && written.push(new URL(r.url()).pathname)));
  await asViewer(page);
  await aRoomToRead(page, (frame) => void said.push(frame));
  return { writes: () => written.filter((path) => !READS.includes(path)), said };
}

/** The core's own answer to the page, read as the page reads it. */
async function open(page: Page, path: string) {
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may");
  await page.goto(path);
  const { roles, actions } = (await (await answer).json()) as { roles: string[]; actions: Record<string, { allowed: boolean; why?: string }> };
  expect(roles).toEqual(["viewer"]);
  expect(WRITES.filter((name) => actions[name]?.allowed !== false), "the core refuses each of them to a viewer").toEqual([]);
  expect(actions.product_say!.why, "the core says why").toBeTruthy();
  return actions.product_say!.why!;
}

async function takesNothing(page: Page, why: string) {
  await expect(box(page)).toHaveAttribute("aria-disabled", "true");
  await expect(box(page)).toHaveAccessibleDescription(why);
  await expect(page.getByText(why, { exact: true })).toBeVisible();
  await box(page).focus();
  await expect(box(page)).toBeFocused();
  await page.keyboard.type("Is it built?");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Attach files" })).toHaveCount(0);
}

async function fits(page: Page) {
  expect(await seriousViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
}

for (const width of [360, 768, 1440]) {
  test(`a person who may only read reads the whole room and is offered nothing that writes, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const room = await asReader(page);
    const why = await open(page, `/p/${PRODUCT}/product`);

    // The thread is read, with the proposal that waits in it, and nobody's yes is asked for.
    await expect(page.getByRole("log").getByText("Shall I write it down?")).toBeVisible();
    const waiting = page.getByRole("group", { name: "Waiting for an answer" });
    await expect(waiting).toContainText(WAITS.title);
    await expect(waiting.getByRole("button")).toHaveCount(0);
    await takesNothing(page, why);

    // A file dropped on it is refused where it was dropped.
    const file = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(["x"], "notes.txt", { type: "text/plain" }));
      return data;
    });
    await page.getByRole("region", { name: "Conversation" }).dispatchEvent("drop", { dataTransfer: file });
    await expect(page.getByRole("list", { name: "Files for this message" }).getByRole("listitem")).toContainText(`not sent: ${why}`);
    await fits(page);

    // The conversations, docked where there is room and a drawer where there is none.
    const rail = page.getByRole("complementary", { name: "Conversations" });
    const docked = width >= 1280;
    if (!docked) await page.getByRole("button", { name: "Show the conversations" }).click();
    await expect(rail.getByRole("button", { name: /# Project room/ })).toBeVisible();
    for (const name of ["New conversation", "Rename", "Delete"]) await expect(rail.getByRole("button", { name, exact: true })).toHaveCount(0);
    await fits(page);
    if (!docked) await rail.getByRole("button", { name: "Close the conversations" }).click();

    await expect(viewButton(page, "For you"), "what they cannot answer does not wait for them").toHaveAccessibleName("For you 0 waiting");
    const back = async () => {
      if (width < 760) await page.getByRole("button", { name: "Back to the conversation" }).click();
    };
    const forYou = await productView(page, "For you");
    await expect(forYou.getByRole("group", { name: "Waiting for an answer" })).toBeVisible();
    for (const name of [WAITS.approve, WAITS.reject]) await expect(forYou.getByRole("button", { name })).toHaveCount(0);
    await back();

    const requirements = await productView(page, "Requirements");
    const rows = requirements.locator("li[data-status]");
    await expect(rows.first()).toBeVisible();
    await expect(rows.getByRole("button")).toHaveCount(0);
    await fits(page);
    await back();

    // What only reads is theirs to ask for: the core lets a viewer.
    const cards = await productView(page, "Cards");
    for (const name of ["Triage the board", "What is waiting on me"]) await expect(cards.getByRole("button", { name })).toBeEnabled();
    await cards.getByRole("button", { name: /Flag duplicate supplier invoices/ }).click();
    const card = page.getByRole("article");
    await expect(card.getByText("Warn the clerk when an incoming invoice matches one already booked for the same supplier.")).toBeVisible();
    // Its controls are its own view's, worked out by the core for this person, and closing and removing it are
    // for who may (`product_withdraw_card`).
    await expect(card.getByRole("button").filter({ hasNotText: "All cards" })).toHaveCount(0);
    await expect(card.getByRole("textbox")).toHaveCount(0);
    await fits(page);
    await back();

    const documents = await productView(page, "Documents");
    await expect(documents.getByRole("button", { name: /^(Ask|File into the product|Discard)$/ })).toHaveCount(0);

    expect(room.writes(), "the page wrote something").toEqual([]);
    expect(room.said, "the page said something").toEqual([]);
  });
}

// A CREDENTIAL FOR THE PRODUCT AREA ALONE (`rita`, a requester), whose room this is. The core tells it what it
// serves, so it is asked what this person may do as it is of anybody.
const roomOf = async (page: Page) => {
  const asked: string[] = [];
  page.on("request", (r) => void asked.push(new URL(r.url()).pathname));
  await asRequester(page);
  await aRoomToRead(page, () => {});
  return asked;
};
/** What a requirement's row and the conversation offer, by the row of the catalogue each runs. */
async function offers(page: Page, expected: (action: string) => boolean) {
  await expect(box(page)).toBeVisible();
  await expect(box(page)).toBeEditable({ editable: expected("product_say") });
  await expect(page.getByRole("button", { name: "Attach files" })).toHaveCount(expected("product_say") ? 1 : 0);
  // Its name says whose answer it waits for: this person's, or somebody's.
  await expect(page.getByRole("group", { name: expected("product_answer") ? "Waiting for your answer" : "Waiting for an answer" }).getByRole("button", { name: WAITS.approve })).toHaveCount(expected("product_answer") ? 1 : 0);
  const rows = (await productView(page, "Requirements")).locator("li[data-status]");
  await expect(rows.first()).toBeVisible();
  for (const [name, action] of [["Accept", "product_accept"], ["Drop", "product_drop"], [/^Break down/, "product_break_down"]] as const) {
    const there = await rows.getByRole("button", { name, exact: true }).count();
    expect(there > 0, `${String(name)} is offered`).toBe(expected(action));
  }
}

for (const width of [360, 1440]) {
  test(`a person for the product area alone is offered in the room what the core says they may do, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await roomOf(page);
    const version = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/version");
    const answer = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/may");
    await page.goto(`/p/${PRODUCT}/product`);
    expect(Object.keys((await (await version).json()) as object).sort(), "nothing of what is installed is told to it").toEqual(["reads", "version"]);
    const { roles, actions } = (await (await answer).json()) as { roles: string[]; actions: Record<string, { allowed: boolean }> };
    expect([roles, actions.product_say?.allowed, actions.product_drop?.allowed]).toEqual([["requester"], true, false]);
    await offers(page, (action) => actions[action]!.allowed);
    await expect(page.getByText(/^What you may do could not be read/)).toHaveCount(0);
    await fits(page);
  });
}

// The core before that kept the version read for the floor. The room is offered whole there, as it was before the
// panel could ask, and nothing is said to have failed.
test("a person for the product area alone keeps the whole room on a core that keeps the version read from them", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const asked = await roomOf(page);
  await page.route("**/api/v1/version", (route) => route.fulfill({ status: 403, json: { detail: "this credential is scoped to product and that is part of the floor." } }));
  await page.goto(`/p/${PRODUCT}/product`);
  await offers(page, () => true);
  await expect(page.getByText(/^What you may do could not be read/)).toHaveCount(0);
  // The board stays theirs to read, and no more.
  await page.goto(`/p/${PRODUCT}/board`);
  await expect(page.getByRole("button", { name: /Flag duplicate supplier invoices/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "New card" })).toHaveCount(0);
  await expect(page.getByText(/^What you may do could not be read/)).toHaveCount(0);
  expect(asked).toContain("/api/v1/version");
  expect(asked).not.toContain("/api/v1/may");
});

test("the dock's drawer takes nothing from a person who may only read either, and says why", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const room = await asReader(page);
  const why = await open(page, `/p/${PRODUCT}/board`);
  await page.getByRole("button", { name: "Ask the product", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: `${PRODUCT}'s product` });
  await expect(drawer.getByText("Shall I write it down?")).toBeVisible();
  await expect(drawer.getByRole("group", { name: "Waiting for an answer" }).getByRole("button")).toHaveCount(0);
  await takesNothing(page, why);
  await fits(page);
  expect(room.writes()).toEqual([]);
  expect(room.said).toEqual([]);
});
