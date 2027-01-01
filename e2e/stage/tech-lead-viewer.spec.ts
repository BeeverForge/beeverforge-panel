// BeeverForge/beeverforge-panel#334. The tech lead, for a person who may only read. The core lets them ask
// it (`ask` is a row of the least role there is), and so answer a question that says its answer runs `ask`; it
// lets them answer no notice to the operators (`notice_answer`) and no question that stages a proposal, and
// approve nothing the tech lead proposes. Nobody on the stage is refused `ask`, so that one answer is the
// test's, over what the core said of everything else: the thread is still read, and the box says why it takes
// nothing.
//
// THE CONVERSATION IS THE FIRST CORE'S. The one that knows this person keeps its records in a file of its
// own (`start_the_viewers_core` in scripts/stage.bash), so the thread it would answer is empty. The notice is
// one the core raised. The question `ask` answers and those that stage a proposal are the test's, in the
// core's shape: what this person may do with them is that core's word.
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { seriousViolations } from "../a11y";
import { asViewer } from "../viewer";
import { act, outcomeLine, test } from "./stage";

const LINE = "quarry-api";
const ASKS = "**/api/v1/may?*";
const WHY = "vera does not hold the role that ask requires";
const TOLD = `The registry signs nobody in, seen by a reader (${Date.now()})`;

type Rows = Record<string, { allowed: boolean; why?: string }>;
interface Question {
  token: string;
  text: string;
  action: string;
  issue: string;
  options: { key: string; label: string }[];
}
const YES_NO = [{ key: "approve", label: "Record it" }, { key: "reject", label: "Leave it" }];
const ASKED: Question = { token: "panel:ana-e2e0", text: "Which of the two registries is meant?", action: "ask", issue: "", options: YES_NO };
const STAGED: Question[] = [
  { token: "panel:ana|e2e1", text: "Record a requirement for the scales?", action: "product_propose", issue: "", options: YES_NO },
  { token: "panel:ana|e2e2", text: "Accept what changed on #1?", action: "product_accept_change", issue: "1", options: YES_NO },
];
const waiting = async (request: APIRequestContext) => ((await (await request.get(`/api/v1/messages/${LINE}`)).json()) as { pending: Question[] }).pending;
let asked: Question;

// A question of the factory's and a proposal to resume a card, in the words the scripted harness answers so.
test.beforeAll(async ({ request }) => {
  await act(request, "ask", { project: LINE, question: `${TOLD}\n${outcomeLine("notifies")}` });
  await act(request, "ask", { project: LINE, question: `What of #1?\n${outcomeLine("suggests")}` });
  asked = (await waiting(request)).find((q) => q.text.includes(TOLD))!;
  expect(asked, "the core asked the operators nothing").toBeTruthy();
  expect([asked.action, asked.issue], "the question does not say what its answer runs").toEqual(["notice_answer", ""]);
});
test.afterAll(async ({ request }) => {
  await request.post(`/api/messages/${LINE}/answer`, { data: { token: asked.token, answer: "reject" } });
});

const box = (page: Page) => page.getByRole("textbox", { name: "Ask the tech lead", exact: true });
const item = (page: Page, text: string) => page.getByRole("list", { name: "The tech lead's conversation" }).getByRole("listitem").filter({ hasText: text });
const notice = (page: Page) => item(page, `What it saw: ${TOLD}`);
const question = (page: Page) => item(page, ASKED.text);
const proposal = (page: Page) => page.getByText("It proposes: resume #1", { exact: true });
const doIt = (page: Page) => page.getByRole("button", { name: "Do it" });

async function readable(page: Page) {
  expect(await seriousViolations(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "the page scrolls sideways").toBeLessThanOrEqual(0);
}

for (const width of [360, 768, 1440]) {
  test(`a person who may only read asks and approves nothing, and one who may not ask reads on, at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    await asViewer(page);
    // By a request of its own, which carries nobody's session: the first core knows nobody.
    await page.route(`**/api/v1/messages/${LINE}`, async (route) => {
      const response = await request.get(`/api/v1/messages/${LINE}`);
      const read = (await response.json()) as { pending: Question[] };
      await route.fulfill({ response, json: { ...read, pending: [...read.pending, ASKED, ...STAGED] } });
    });
    const sent: string[] = [];
    page.on("request", (r) => void (r.method() === "POST" && sent.push(new URL(r.url()).pathname)));

    const answer = page.waitForResponse(ASKS);
    await page.goto(`/p/${LINE}`);
    const said = (await (await answer).json()) as { roles: string[]; actions: Rows };
    expect([said.roles, said.actions.ask?.allowed, said.actions.resume?.allowed]).toEqual([["viewer"], true, false]);
    await expect(box(page)).toBeEditable();
    await expect(question(page).getByRole("button")).toHaveText(ASKED.options.map((o) => `${o.key} · ${o.label}`));
    expect(said.actions.notice_answer?.allowed, "notice_answer").toBe(false);
    await expect(notice(page)).toBeVisible();
    await expect(notice(page).getByRole("button")).toHaveCount(0);
    await expect(proposal(page)).toBeVisible();
    await expect(doIt(page)).toHaveCount(0);
    for (const { text, action } of STAGED) {
      expect(said.actions[action]?.allowed, action).toBe(false);
      const staged = item(page, text);
      await expect(staged).toBeVisible();
      await expect(staged.getByRole("button")).toHaveCount(0);
    }
    await readable(page);

    // Their number is on the door of the line's other pages: of those that wait, the ones `ask` answers.
    const n = [...(await waiting(request)), ASKED].filter((q) => q.action === "ask").length;
    await page.goto(`/p/${LINE}/board`);
    await expect(page.getByRole("main").getByRole("button", { name: `Tech lead ${n === 1 ? "1 question waits" : `${n} questions wait`} on you`, exact: true })).toBeVisible();

    await page.route(ASKS, (route) => route.fulfill({ json: { ...said, actions: { ...said.actions, ask: { allowed: false, reason: "not_role", why: WHY } } } }));
    const takesNothing = async () => {
      await expect(box(page)).toHaveAttribute("aria-disabled", "true");
      await expect(box(page)).toHaveAccessibleDescription(WHY);
      await expect(page.getByText(WHY)).toBeVisible();
      await box(page).focus();
      await expect(box(page)).toBeFocused();
      await page.keyboard.type("How is #1 doing?");
      await page.keyboard.press("Enter");
      await expect(box(page)).toHaveValue("");
      await expect(page.getByRole("button", { name: "Ask", exact: true })).toBeDisabled();
      await expect(question(page)).toBeVisible();
      await expect(question(page).getByRole("button")).toHaveCount(0);
      await expect(notice(page).getByRole("button")).toHaveCount(0);
      await expect(proposal(page)).toBeVisible();
      await expect(doIt(page)).toHaveCount(0);
      await readable(page);
    };
    await page.goto(`/p/${LINE}`);
    await takesNothing();

    await page.goto(`/p/${LINE}/board`);
    const door = page.getByRole("main").getByRole("button", { name: "Tech lead", exact: true });
    await door.click();
    await expect(page.getByRole("dialog", { name: `Tech lead · ${LINE}`, exact: true })).toBeVisible();
    await takesNothing();
    expect(sent.filter((path) => /^\/api\/(act\/ask|messages\/)/.test(path))).toEqual([]);
  });
}
