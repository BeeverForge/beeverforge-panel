// BeeverForge/beeverforge-panel#318: the speed budgets of #225, measured on the build in front of a real core.
// What is timed, from where to where, and on what network is e2e/stopwatch.ts. A budget holds THE BEST OF FIVE
// RUNS: the machine only ever adds time, and a slow runner adds it to most of them, while a slower panel is slower
// in all five. The budgets are the issue's own and are not stretched for CI, whose runner is slower than a person's
// machine. THE STOPWATCH IS SHOWN TO SEE A DELAY at the end: a check that would stay green with one proves nothing.
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "../test";
import { type Frame, newConversation, productStream, sayInRoom, viewButton } from "../conversation";
import { answers, best, BUDGET, figures, onTheNetwork, sends, visit } from "../stopwatch";

const PRODUCT = "harbour-ledger";
const ROOM = `/p/${PRODUCT}/product`;
const RUNS = 5;

// A trace takes a picture of every step, while the steps are timed.
test.use({ trace: "off" });

/** Keeps a figure in the run's log, green or red. */
const tell = (line: string) => {
  test.info().annotations.push({ type: "speed", description: line });
  console.log(`    ${line}`);
};

/** One browser that never saw the panel opens the room, and then opens it again. */
async function visits(browser: Browser, before: (page: Page) => Promise<void> = async () => {}) {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1440, height: 900 } });
  const open = async () => {
    const page = await context.newPage();
    await onTheNetwork(page);
    await before(page);
    const took = await visit(page, ROOM);
    // Usable is what it says it is: the box takes words.
    const box = page.getByLabel(/^Message /);
    await box.pressSequentially("ok");
    await expect(box).toHaveValue("ok");
    await page.close();
    return took;
  };
  try {
    return { first: await open(), back: await open() };
  } finally {
    await context.close();
  }
}

test.describe("a visit", () => {
  // Forty lines are the most a room hands over as it opens, whatever else was said in it before.
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage({ baseURL: test.info().project.use.baseURL });
    const at = Date.now();
    await sayInRoom(page, PRODUCT, Array.from({ length: 42 }, (_, i) => `A room with a history, ${at}, line ${i + 1}`));
    await page.close();
  });

  test("the first is usable in under 2 seconds, and a return in under 1", async ({ browser }) => {
    const first: number[] = [];
    const back: number[] = [];
    for (let run = 0; run < RUNS; run++) {
      const took = await visits(browser);
      first.push(took.first);
      back.push(took.back);
    }
    tell(figures("a first visit", first, BUDGET.firstVisit));
    tell(figures("a return", back, BUDGET.back));
    expect.soft(best(first), "a first visit is over its budget").toBeLessThan(BUDGET.firstVisit);
    expect.soft(best(back), "a return is over its budget").toBeLessThan(BUDGET.back);
  });
});

const words = (n: number) => Array.from({ length: n }, (_, i) => ["the", "report", "counts", "each", "open", "invoice", "once"][i % 7]).join(" ");
const STAGED = { token: "e2e|318", approve: "Confirm and record", reject: "Do not record", proposal: null };

/** A conversation of forty lines, with a long answer in it, whose last asks the person to confirm. The lines are the
 *  test's, in the core's shapes. AND A SERVER THAT NEVER ANSWERS what the person then does: an action is answered by
 *  the page, and one that waited for the reply would never be. */
async function atWork(page: Page) {
  const stream = await productStream(page);
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const line = (n: number, text: string): Frame => ({ id: `t${n}`, role: n % 2 ? "agent" : "person", actor: n % 2 ? "Nina" : "you", text, ts: at(60 - n), in_reply_to: n % 2 ? `t${n - 1}` : "", mine: n % 2 === 0 });
  const turns = Array.from({ length: 40 }, (_, n) => line(n, n === 39 ? `${words(110)}.\n\n${words(150)}.\n\n${words(150)}.` : `${words(40)}.`));
  stream.toPage = (f) => (f.kind === "history" ? { ...f, turns, staged: null, earlier: "" } : f);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.route("**/api/act/product_answer", () => {});
  await page.route(
    (url) => url.pathname === "/api/v1/may",
    async (route) => {
      const said = (await (await route.fetch()).json()) as { actions?: Frame };
      await route.fulfill({ json: { ...said, actions: { ...said.actions, product_accept: { allowed: true } } } });
    },
  );
  const box = await newConversation(page, PRODUCT);
  await expect(page.getByRole("button", { name: "Read the rest of the answer" })).toBeVisible();
  /** The role asks, on a reply of its own. */
  const ask = async (n: number) => {
    const staged = { ...STAGED, token: `${STAGED.token}|${n}` };
    stream.tell({ kind: "reply", seq: n, id: `${n}.0`, text: `Shall I record it? (${n})`, type: "answer", in_reply_to: `q${n}`, options: { ...staged, typed: "" }, final: true });
    stream.tell({ kind: "staged", staged });
    await expect(page.getByRole("group", { name: "Waiting for your answer" })).toBeVisible();
  };
  return { box, ask };
}

const PANEL = "#product-panel";
const QUESTION = `${PANEL} form[role="group"]`;

/** Every kind of action the room has, timed `RUNS` times each. */
async function actions(page: Page) {
  const { ask } = await atWork(page);
  const timed: Record<string, number[]> = {};
  const time = async (what: string, press: () => Promise<void>, shows: string, gone = false) => void (timed[what] ??= []).push(await answers(page, press, shows, gone));
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
  const accept = page.locator(PANEL).getByRole("button", { name: "Accept", exact: true }).first();
  for (let run = 0; run < RUNS; run++) {
    await time("a view opens", () => viewButton(page, "For you").click(), PANEL);
    await time("the view closes", () => button("Close the panel").click(), PANEL, true);
    await viewButton(page, "Requirements").click();
    await expect(accept).toBeVisible();
    await time("Accept asks in place", () => accept.click(), QUESTION);
    await time("the question is withdrawn", () => page.keyboard.press("Escape"), QUESTION, true);
    const edge = page.getByRole("separator", { name: "Resize the panel" });
    const width = Number(await edge.getAttribute("aria-valuenow"));
    await edge.focus();
    await time("the panel is widened", () => page.keyboard.press("ArrowLeft"), `[role="separator"][aria-valuenow="${width + 16}"]`);
    await button("Close the panel").click();
    await time("the conversations hide", () => button("Hide the conversations").click(), "#product-rail", true);
    await time("the conversations show", () => button("Show the conversations").click(), "#product-rail");
    await time("a long answer opens", () => button("Read the rest of the answer").click(), '[role="log"] button[aria-expanded="true"]');
    await button("Show less").click();
    await ask(run);
    await time("a proposal is answered", () => button("Confirm and record").click(), '[role="log"] [role="group"][aria-label="Your answer"]');
    // Another conversation, and back to the one with the lines: its answer still on its way is drawn there too.
    await time("another conversation opens", () => button(/# Project room/).click(), '[data-focus-key="conversation:room"][aria-current]');
    await page.reload();
    await expect(page.getByLabel(/^Message /)).toBeEditable();
    await page.getByRole("button", { name: "New conversation", exact: true }).click();
    await expect(button("Read the rest of the answer")).toBeVisible();
  }
  return timed;
}

test("every action is answered in under 100 ms, with a server that says nothing", async ({ page }) => {
  const timed = Object.entries(await actions(page));
  for (const [what, runs] of timed) tell(figures(what, runs, BUDGET.action));
  for (const [what, runs] of timed) expect.soft(best(runs), `${what}: over the budget`).toBeLessThan(BUDGET.action);
});

test("a sent message is on screen in the same task as the key press", async ({ page }) => {
  const { box } = await atWork(page);
  const took: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const text = `Message ${run}, sent now`;
    await box.fill(text);
    const drawn = await sends(box, text);
    expect(drawn.inTheTask, `the message was drawn ${Math.round(drawn.ms)} ms after the key press, in a later task`).toBe(true);
    took.push(drawn.ms);
  }
  tell(figures("a sent message", took, BUDGET.action));
});

test.describe("the stopwatch sees a delay", () => {
  test("a server slow to say who this is puts both visits over their budgets", async ({ browser }) => {
    // Held in the page: a route would keep the browser from using the files it has, which is what a return is.
    const slow = async (page: Page) =>
      void (await page.addInitScript((held) => {
        const real = window.fetch;
        window.fetch = async (...asked) => {
          if (String(asked[0] instanceof Request ? asked[0].url : asked[0]).includes("/api/v1/whoami")) await new Promise((go) => setTimeout(go, held));
          return real(...asked);
        };
      }, BUDGET.firstVisit));
    // One of each is enough: the delay is in every visit, so the best of any number has it.
    const { first, back } = await visits(browser, slow);
    expect(first).toBeGreaterThan(BUDGET.firstVisit);
    expect(back).toBeGreaterThan(BUDGET.back);
  });

  test("a page busy for 150 ms when it is pressed is over an action's budget", async ({ page }) => {
    await atWork(page);
    await page.evaluate(() =>
      window.addEventListener(
        "click",
        () => {
          const until = performance.now() + 150;
          while (performance.now() < until);
        },
        true,
      ),
    );
    expect(await answers(page, () => viewButton(page, "For you").click(), PANEL)).toBeGreaterThan(BUDGET.action);
  });

  test("a message drawn one task later is not drawn in the key press's own", async ({ page }) => {
    const { box } = await atWork(page);
    await page.evaluate(() =>
      document.addEventListener(
        "keydown",
        (key) => {
          if (!key.isTrusted || key.key !== "Enter") return;
          key.preventDefault();
          key.stopImmediatePropagation();
          setTimeout(() => key.target!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
        },
        true,
      ),
    );
    await box.fill("One task late");
    expect((await sends(box, "One task late")).inTheTask).toBe(false);
  });
});