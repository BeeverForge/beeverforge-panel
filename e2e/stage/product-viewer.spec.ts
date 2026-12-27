// BeeverForge/beeverforge-panel#335. The product's room, for a person who may only read it. What they may do
// is the answer of the core that knows them (`e2e/viewer.ts`); its requirements, its cards and its documents are
// that core's too. The conversation is the test's: a socket cannot be passed on to another address, so what the
// room holds, a proposal that waits among it, is told here in the core's shapes (`api/product_chat.py`), and
// so is the agenda that lists it.
import { type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { type Frame, productView, viewButton } from "../conversation";
import { expect, test } from "../test";
import { asViewer } from "../viewer";

const PRODUCT = "harbour-ledger";
const LABELS = { approve: "Confirm and record", reject: "Do not record" };
const TITLE = "Export the reconciled lines";
const STAGED = { token: "e2e|viewer", ...LABELS, proposal: { title: TITLE } };
const TURNS = [
  { id: "v1", role: "person", actor: "Ana", text: "Finance needs the week as a file.", ts: "2026-12-04T10:00:00Z", mine: false },
  { id: "v2", role: "agent", actor: "", text: "Shall I write it down?", ts: "2026-12-04T10:00:05Z", mine: false, in_reply_to: "v1" },
];
const AGENDA = {
  about: "What waits between you and the product role, and since when.",
  empty: "Nothing waits on you or on the role.",
  items: [{ kind: "proposal", subject: STAGED.token, direction: "awaited", said: "an answer to a proposal", chip: "awaited", when: "since 2026-12-04", text: `Title: ${TITLE}`, opens: "conversation", at: "room", session: "", ...STAGED }],
};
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
  await page.route("**/api/act/product_agenda", (route) => route.fulfill({ json: { ok: true, message: "", data: AGENDA } }));
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) =>
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data)) as Frame;
      if (frame.kind !== "subscribe") return void said.push(frame);
      ws.send(JSON.stringify({ kind: "subscribed", private: false, room: true, session: "" }));
      ws.send(JSON.stringify({ kind: "history", turns: TURNS, staged: STAGED, earlier: "" }));
    }),
  );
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
    await expect(waiting).toContainText(TITLE);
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
    for (const name of Object.values(LABELS)) await expect(forYou.getByRole("button", { name })).toHaveCount(0);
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
