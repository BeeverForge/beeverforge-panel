// A proposal waiting for a person's yes, and the answer to it: in the product room and in a line's
// tech lead. These carry the promises the core's guards hold `panel.html` to (#16, slice a); each
// test names the core's file it carries. The tech lead's proposal and its question are the core's own,
// asked for in the words the scripted harness answers so (stage/README.md). THE PRODUCT ROOM'S PROPOSAL
// IS HELD BY THE TEST, and so are the yes and the no to it (`aProposal`): the core offers its buttons to
// a person it can name, and the stage's panel is open. What the click sends, and what the page does with
// the answer and with the history after it, is what these tests hold.
import { type APIRequestContext, type Page } from "@playwright/test";
import { expect } from "../test";
import { seriousViolations } from "../a11y";
import { aProposal, bubbles, type Frame, newConversation as opened, productStream, productView } from "../conversation";
import { act, outcomeLine, test } from "./stage";

const PRODUCT = "tidepool-mobile";
const newConversation = (page: Page) => opened(page, PRODUCT);

/** A proposal that waits in the conversation just opened, on the page as its two buttons. */
async function stageAProposal(page: Page, stream: Awaited<ReturnType<typeof productStream>>) {
  const proposal = aProposal();
  await proposal.on(page, stream);
  // The last connection opened has been handed its history: none is on its way to change what waits.
  await expect.poll(() => stream.connections > 0 && stream.historyOn === stream.connections).toBe(true);
  const waiting = page.getByRole("group", { name: "Waiting for your answer" });
  await expect(waiting).toBeVisible();
  return { waiting, proposal };
}

/** A line a person said, whoever the page says they are: the core hands the lines of somebody it cannot
 *  name back as nobody's, so on an open panel a visitor's own are drawn as another person's once the history is read. */
const personLine = (page: Page, text: string) => page.getByRole("main").locator('[data-who="me"], [data-who="person"]').filter({ hasText: text });

// Core: tests/test_a_clicked_yes_is_answered_once.py
test.describe("a clicked yes is answered once", () => {
  test("the answer to a click is drawn once, before and after the conversation catches up", async ({ page }) => {
    const stream = await productStream(page);
    await newConversation(page);
    const { waiting, proposal } = await stageAProposal(page, stream);
    const asked = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/act/product_answer");
    await waiting.getByRole("button", { name: "Confirm and record" }).click();
    const id = String(((await asked).postDataJSON() as { params: { message_id?: string } }).params.message_id ?? "");
    // The shape the core's row takes (`actions/catalog.py::_MESSAGE_ID`): one it refuses is every click refused.
    expect(id, "the click carries an id of its own that the core accepts").toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/);
    const answer = bubbles(page, "agent", proposal.SAID.approve);
    await expect(answer).toHaveCount(1);

    const history = await stream.drop();
    const turns = history.turns as Frame[];
    expect(turns.some((t) => t.id === id) && turns.some((t) => t.in_reply_to === id), "the catch-up holds the click and the answer to it").toBe(true);
    // The click's own line is drawn only from the history: once it is, the catch-up has been applied.
    await expect(page.getByRole("main").locator('[data-who="me"] p').filter({ hasText: /^sim$/ })).toHaveCount(1);
    await expect(answer, "the answer drawn at the click and the one the history holds are one answer").toHaveCount(1);
  });

  test("an answer nothing recorded stays through a catch-up, and answers that say the same words are each kept", async ({ page }) => {
    const stream = await productStream(page);
    await newConversation(page);
    const { waiting, proposal } = await stageAProposal(page, stream);
    await waiting.getByRole("button", { name: "Do not record" }).click();
    const SAID = proposal.SAID.reject;
    const answer = bubbles(page, "agent", SAID);
    await expect(answer).toHaveCount(1);

    // A no is recorded nowhere, so the history cannot hold it. The history this conversation is
    // handed holds two earlier answers to other clicks, in the same words: not by the words.
    const earlier = new Date(Date.now() - 60_000).toISOString();
    const sameWords = ["click-one-0000", "click-two-0000"].flatMap((click) => [
      { role: "person", actor: "you", text: "no thanks", ts: earlier, id: click, in_reply_to: "", mine: true },
      { role: "agent", actor: "Nina", text: SAID, ts: earlier, id: `r-${click}`, in_reply_to: click, mine: false },
    ]);
    stream.toPage = (f) => (f.kind === "history" ? { ...f, turns: [...sameWords, ...(f.turns as Frame[])] } : f);
    await stream.drop();
    await expect(page.getByRole("main").locator('[data-who="me"] p').filter({ hasText: /^no thanks$/ })).toHaveCount(2);
    await expect(answer, "two recorded answers and the one only this page holds").toHaveCount(3);
  });

  test("a line the server holds is drawn once after a catch-up, and one it never got is kept", async ({ page }) => {
    const stream = await productStream(page);
    const box = await newConversation(page);
    const STORED = "The first line, stored but not yet confirmed.";
    const LOST = "The second line, which never reached the server.";
    // The server takes the first and its confirmation is lost on the way back; the second is lost on the way up.
    stream.toPage = (f) => ((f.kind === "ack" || f.kind === "said") && f.id === stream.says().find((x) => x.text === STORED)?.id ? null : f);
    stream.toServer = (f) => (f.kind === "say" && f.text === LOST ? null : f);
    await box.fill(STORED);
    await box.press("Enter");
    await expect(bubbles(page, "me", STORED)).toContainText("sending…");
    await box.fill(LOST);
    await box.press("Enter");
    await expect(bubbles(page, "me", LOST)).toContainText("sending…");
    // The core writes a line down when its turn begins, some seconds after it was said: by the answer it has.
    const stored = () => stream.says().find((f) => f.text === STORED)?.id;
    await expect.poll(() => stream.received.some((f) => f.kind === "reply" && f.in_reply_to === stored()), { message: "the role never answered the first line" }).toBe(true);
    await expect(bubbles(page, "me", STORED)).toContainText("sending…");

    const turns = (await stream.drop()).turns as Frame[];
    expect(turns.map((t) => t.text)).toContain(STORED);
    expect(turns.map((t) => t.text)).not.toContain(LOST);
    // The history's row replaces the one drawn while it was on its way, which said "sending…".
    await expect(personLine(page, STORED)).not.toContainText("sending…");
    await expect(personLine(page, STORED), "the person's own words, twice").toHaveCount(1);
    await expect(bubbles(page, "me", LOST), "a line the server does not hold yet was dropped").toHaveCount(1);
  });
});

// Core: tests/test_the_page_shows_only_what_the_server_says_is_pending.py
test.describe("a proposal is offered only while the server says it waits", () => {
  test("its buttons follow the server: gone when it names nothing, back when it names it again, gone once it is answered", async ({ page, context }) => {
    const stream = await productStream(page);
    await newConversation(page);
    const { waiting, proposal } = await stageAProposal(page, stream);

    // What the core sends once a typed yes answered it elsewhere.
    stream.tell({ kind: "staged", staged: null });
    await expect(waiting, "a proposal the server says nothing about still offered its buttons").toHaveCount(0);

    // It waits all the same, and a catch-up says so.
    await stream.drop();
    await expect(waiting.getByRole("button", { name: "Confirm and record" })).toBeVisible();

    // Answered in another tab of the same browser, the same conversation: this one is told at its next catch-up.
    const other = await context.newPage();
    await proposal.on(other, await productStream(other));
    await other.goto(`/p/${PRODUCT}/product`);
    await other.getByRole("group", { name: "Waiting for your answer" }).getByRole("button", { name: "Do not record" }).click();
    await expect(bubbles(other, "agent", proposal.SAID.reject)).toHaveCount(1);
    const history = await stream.drop();
    expect(history.staged).toBeNull();
    await expect(waiting, "a proposal answered elsewhere kept its buttons through the catch-up").toHaveCount(0);
  });

  test("a reload offers the proposal still waiting, and it is answered from there", async ({ page }) => {
    const stream = await productStream(page);
    await newConversation(page);
    const { waiting, proposal } = await stageAProposal(page, stream);
    await page.reload();
    await waiting.getByRole("button", { name: "Confirm and record" }).click();
    await expect(bubbles(page, "agent", proposal.SAID.approve)).toHaveCount(1);
    await expect(waiting).toHaveCount(0);
  });

  test("a staged frame replaces the proposal whole, and a click answers the one it names", async ({ page }) => {
    const stream = await productStream(page);
    await newConversation(page);
    const { waiting } = await stageAProposal(page, stream);
    stream.tell({ kind: "staged", staged: { token: "tok-replaced", approve: "Yes, file it", reject: "Not now" } });
    await expect(waiting.getByRole("button")).toHaveText(["Yes, file it", "Not now"]);
    const asked = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/act/product_answer");
    await waiting.getByRole("button", { name: "Yes, file it" }).click();
    expect((await asked).postDataJSON()).toMatchObject({ params: { token: "tok-replaced", answer: "approve" } });
  });
});

// BeeverForge/beeverforge-panel#317. For you lists the proposals that wait, with the buttons of the reply
// that asked: an answer given in one of the two places is drawn in both.
test.describe("a proposal is in For you and on the reply that asked", () => {
  for (const place of ["For you", "the reply"] as const) {
    test(`answered in ${place}, it is answered in both`, async ({ page }) => {
      const stream = await productStream(page);
      const proposal = aProposal();
      await proposal.inForYou(page, stream);
      await newConversation(page);
      await proposal.on(page, stream);
      await expect.poll(() => stream.connections > 0 && stream.historyOn === stream.connections).toBe(true);
      stream.tell({ kind: "staged", staged: proposal.STAGED });
      stream.tell({ kind: "reply", seq: 1, id: "1.0", text: "Shall I record it?", type: "answer", in_reply_to: "p1", options: { ...proposal.STAGED, typed: "Or say yes, and I record it." }, final: true });
      const reply = bubbles(page, "agent", "Shall I record it?");
      const listed = (await productView(page, "For you")).getByRole("listitem").filter({ hasText: proposal.TEXT });
      for (const at of [listed, reply]) await expect(at.getByRole("group", { name: "Waiting for your answer" }).getByRole("button")).toHaveText(["Confirm and record", "Do not record"]);
      expect(await seriousViolations(page)).toEqual([]);

      await (place === "For you" ? listed : reply).getByRole("button", { name: "Confirm and record" }).click();
      for (const at of [listed, reply]) await expect(at.getByRole("group", { name: "Your answer" })).toContainText(proposal.SAID.approve);
      await expect(page.getByRole("button", { name: "Confirm and record" })).toHaveCount(0);
    });
  }
});

// ── the tech lead ───────────────────────────────────────────────────────────────────────────────

const LINE = "quarry-api";

/** Has the tech lead propose to resume `card`. The core stages what it proposes for whatever card it
 *  names, so a test that only reads the proposal names one of the seed's. */
const proposeToResume = (request: APIRequestContext, card: string) => act(request, "ask", { project: LINE, question: `What of #${card}?\n${outcomeLine("suggests")}` });

/** The tech lead's conversation as the page reads it, by HTTP and by the floor's socket, changed by `edit`. */
async function techLeadReads(page: Page, edit: (read: Frame) => Frame) {
  await page.route(new RegExp(`/api/v1/messages/${LINE}$`), async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: edit((await res.json()) as Frame) });
  });
  await page.routeWebSocket(/\/api\/stream/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((data) => {
      const f = JSON.parse(String(data)) as Frame;
      ws.send(JSON.stringify(f.kind === "update" && f.chat && f.project === LINE ? { ...f, chat: edit(f.chat as Frame) } : f));
    });
  });
}

const techLead = (page: Page) => page.getByRole("region", { name: "Tech lead" });

test.describe("the tech lead's proposal", () => {
  test.beforeAll(({ request }) => proposeToResume(request, "1"));

  // Core: tests/test_a_staged_decision_survives_a_refresh.py
  test("is read from the server, so a refresh keeps it", async ({ page }) => {
    await page.goto(`/p/${LINE}`);
    const proposal = techLead(page).getByText(/^It proposes: resume #\d+$/);
    await expect(proposal).toBeVisible();
    await expect(techLead(page).getByRole("button", { name: "Do it" })).toBeVisible();
    await page.reload();
    await expect(proposal, "a refresh lost the proposal: the page kept it in the tab").toBeVisible();
    await expect(techLead(page).getByRole("button", { name: "Do it" })).toBeVisible();
  });

  // Core: tests/test_a_staged_decision_survives_a_refresh.py
  for (const reason of ["expired", "answered", "superseded"]) {
    test(`retired as ${reason}, it stays in view and says why in a sentence, with nothing to press`, async ({ page }) => {
      await techLeadReads(page, (read) => ({ ...read, suggestion: read.suggestion && { ...(read.suggestion as Frame), live: false, reason } }));
      await page.goto(`/p/${LINE}`);
      const proposes = techLead(page).getByText(/^It proposes: resume #\d+$/);
      await expect(proposes, "a retired proposal was removed rather than explained").toBeVisible();
      await expect(techLead(page).getByRole("button", { name: "Do it" })).toHaveCount(0);
      // What is drawn under the proposal in place of its button.
      const sentence = proposes.locator("xpath=following-sibling::p");
      await expect(sentence, "nothing says why the proposal cannot be pressed").toHaveCount(1);
      const why = ((await sentence.textContent()) ?? "").trim();
      expect(why, "the reason is drawn as its machine word").not.toBe(reason);
      expect(why.split(/\s+/).length, `"${why}" is a label, not a sentence a person can act on`).toBeGreaterThanOrEqual(3);
    });
  }

  // Core: tests/test_a_staged_decision_survives_a_refresh.py. Whether it can still be pressed is the
  // server's to say: the page holds no clock of its own over a proposal.
  test("one the server says is live is offered however long ago it was proposed", async ({ page }) => {
    const LONG_AGO = "2026-01-02T03:04:05+00:00";
    await techLeadReads(page, (read) => ({ ...read, messages: (read.messages as Frame[]).map((m) => (m.token && m.token === (read.suggestion as Frame | null)?.token ? { ...m, ts: LONG_AGO } : m)) }));
    await page.goto(`/p/${LINE}`);
    await expect(techLead(page).getByRole("button", { name: "Do it" })).toBeVisible();
  });

  // Core: tests/test_a_proposal_can_carry_what_to_change.py
  test("that sends the work back shows the instruction it carries above the button, as the server wrote it", async ({ page }) => {
    const INSTRUCTION = "Tie the finish reason to the episode, not to the turn, and add the migration for the old rows.";
    await techLeadReads(page, (read) => ({ ...read, suggestion: read.suggestion && { ...(read.suggestion as Frame), action: "adjust", params: { instruction: INSTRUCTION } } }));
    await page.goto(`/p/${LINE}`);
    await expect(techLead(page).getByText(/^It proposes: adjust #\d+$/)).toBeVisible();
    const what = techLead(page).getByRole("definition").filter({ hasText: INSTRUCTION });
    await expect(what, "the instruction is not drawn whole").toBeVisible();
    const button = techLead(page).getByRole("button", { name: "Do it" });
    const [text, press] = [(await what.boundingBox())!, (await button.boundingBox())!];
    expect(text.y + text.height, "the instruction is not above the button that carries it out").toBeLessThanOrEqual(press.y);
    // The press names the proposal; what it does is the server's, so the page adds nothing of its own.
    const pressed = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === `/api/messages/${LINE}/suggestion`);
    await page.route(`**/api/messages/${LINE}/suggestion`, (route) => route.fulfill({ json: { ok: true, message: "sent back" } }));
    await button.click();
    expect(Object.keys((await pressed).postDataJSON() as Frame)).toEqual(["token"]);
  });

  // Core: tests/test_a_staged_decision_survives_a_refresh.py. On a card that is held, which it resumes.
  test("pressed, it does what it proposed and is offered no more", async ({ page, request, stage }) => {
    const card = await stage({ project: LINE, title: `Held for its proposal ${Date.now()}`, outcome: "holds" });
    await expect.poll(async () => card.state(), { timeout: 60_000 }).toBe("on_hold");
    await proposeToResume(request, card.issue);
    await page.goto(`/p/${LINE}`);
    const proposal = techLead(page).locator("div").filter({ has: page.getByText(`It proposes: resume #${card.issue}`, { exact: true }) }).last();
    const pressed = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/messages/${LINE}/suggestion`);
    await proposal.getByRole("button", { name: "Do it" }).click();
    const token = ((await pressed).request().postDataJSON() as { token?: string }).token;
    expect(token, "the press names the proposal it was shown").toBeTruthy();
    const { message } = (await (await pressed).json()) as { message: string };
    await expect(page.getByRole("region", { name: "Notifications" }).locator('[data-tone="ok"]').filter({ hasText: message })).toBeVisible();
    // The core keeps it, as one that was answered: it stays in view and says so.
    await expect(proposal.getByRole("button"), "a proposal carried out is still offered").toHaveCount(0);
    await expect(proposal).toContainText("Already carried out.");
    await expect.poll(async () => card.state(), { timeout: 60_000, message: "the card was not resumed" }).toBe("awaiting_your_merge");
  });
});

/** Has the tech lead tell the operators `text`, which the core asks them on the line as a question
 *  with two answers: the question, as the server lists it. */
async function askTheOperators(request: APIRequestContext, text: string) {
  await act(request, "ask", { project: LINE, question: `${text}\n${outcomeLine("notifies")}` });
  const { pending } = (await (await request.get(`/api/v1/messages/${LINE}`)).json()) as { pending: { token: string; text: string; options: { key: string; label: string }[] }[] };
  const asked = pending.find((q) => q.text.includes(text));
  expect(asked, "the core asked the operators nothing").toBeTruthy();
  return { ...asked!, buttons: asked!.options.map((o) => `${o.key} · ${o.label}`) };
}

test.describe("the tech lead's conversation", () => {
  // Core: tests/test_the_chat_thread_survives_a_refresh.py
  test("a person's question and the answer are one thread in time order, on their own sides, through a refresh", async ({ page }) => {
    await page.goto(`/p/${LINE}`);
    const thread = techLead(page).getByRole("list", { name: "The tech lead's conversation" });
    // What the scripted harness answers a question with; earlier runs' answers may be in the thread.
    const ANSWER = /^scripted answer for chat/;
    await expect(thread).toBeVisible();
    const before = await thread.locator('li[data-who="tl"]').filter({ hasText: ANSWER }).count();
    const QUESTION = `Where does the held card stand? (${Date.now()})`;
    await techLead(page).getByLabel("Ask the tech lead").fill(QUESTION);
    await techLead(page).getByRole("button", { name: "Ask", exact: true }).click();
    const answers = thread.locator('li[data-who="tl"]').filter({ hasText: ANSWER });
    await expect(answers).toHaveCount(before + 1, { timeout: 20_000 });
    const asked = thread.locator('li[data-who="you"]').filter({ hasText: QUESTION });
    for (const when of ["before", "after"]) {
      if (when === "after") await page.reload();
      await expect(asked, `${when} the refresh the person's question is not once on their own side`).toHaveCount(1);
      await expect(answers, `${when} the refresh the tech lead's answers are not each drawn once`).toHaveCount(before + 1);
      const rows = await thread.locator("li[data-who]").evaluateAll((li) => li.map((l) => l.textContent ?? ""));
      expect(rows.filter((r) => r.includes(QUESTION)), `${when} the refresh the question is drawn more than once`).toHaveLength(1);
      // The newest answer is the one to this question, and it comes after it.
      const answeredAt = rows.findLastIndex((r) => ANSWER.test(r));
      expect(rows.findIndex((r) => r.includes(QUESTION)), `${when} the refresh the answer is drawn above the question it answers`).toBeLessThan(answeredAt);
    }
  });

  // Core: tests/test_the_panel_is_a_channel.py
  test("a question the factory asks is answered with its own buttons, and closes", async ({ page, request }) => {
    const text = `Nobody can sign in to the registry (${Date.now()})`;
    const { buttons } = await askTheOperators(request, text);
    await page.goto(`/p/${LINE}`);
    // What the person told the tech lead is a turn of its own; the question quotes it.
    const question = techLead(page).locator("li").filter({ hasText: `What it saw: ${text}` });
    // The factory records the question as an `asked` row too; it is drawn once, where it is answered.
    await expect(question, "the question is drawn twice: as a turn and as the pending question").toHaveCount(1);
    await expect(question.getByRole("button")).toHaveText(buttons);
    const answered = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === `/api/messages/${LINE}/answer`);
    await question.getByRole("button", { name: buttons[0] }).click();
    expect((await answered).postDataJSON()).toMatchObject({ answer: "approve" });
    await expect(page.getByRole("region", { name: "Notifications" }).locator('[data-tone="ok"]').filter({ hasText: "Answered" })).toBeVisible();
    await expect(question.getByRole("button"), "an answered question still offers its buttons").toHaveCount(0);
  });

  // Core: tests/test_the_panel_is_a_channel.py. A question somebody else already answered is refused
  // with a 409; a green "Answered" over it would tell this reader they decided something they did not.
  test("an answer the server refuses is said as refused, in its words", async ({ page, request }) => {
    const text = `The registry refuses every sign-in (${Date.now()})`;
    const { token, buttons } = await askTheOperators(request, text);
    // The page reads the question once and is told nothing more, as a tab that has not caught up:
    // its socket hears nothing, and every later read of the conversation answers what the first one
    // did. The socket alone was not enough: the running line's engine frames make the page read the
    // conversation again (`live/engine.ts`), and a read after the answer below took the question,
    // and its button, away before the click (#304).
    await page.routeWebSocket(/\/api\/stream/, () => {});
    let firstRead: string | null = null;
    await page.route(new RegExp(`/api/v1/messages/${LINE}$`), async (route) => {
      firstRead ??= await (await route.fetch()).text();
      await route.fulfill({ body: firstRead, contentType: "application/json" });
    });
    await page.goto(`/p/${LINE}`);
    const question = techLead(page).locator("li").filter({ hasText: `What it saw: ${text}` });
    await expect(question.getByRole("button", { name: buttons[0] })).toBeVisible();
    // Answered on another screen meanwhile.
    const elsewhere = await request.post(`/api/messages/${LINE}/answer`, { data: { token, answer: "reject" } });
    expect(elsewhere.ok()).toBe(true);
    await question.getByRole("button", { name: buttons[0] }).click();
    const toasts = page.getByRole("region", { name: "Notifications" });
    // Another alarm may be up (since #279 a narration failure is one): the refusal is the one in the server's words.
    await expect(toasts.locator('[data-tone="alarm"]').filter({ hasText: "that question is not open" })).toBeVisible();
    await expect(toasts.locator('[data-tone="ok"]').filter({ hasText: "Answered" }), "a refusal was drawn as done").toHaveCount(0);
  });
});
