import { type Page, type Route } from "@playwright/test";
import { expect } from "../test";
import { test, type StagedCard } from "./stage";

// BeeverForge/beeverforge-panel#14: the promises the core's guards held `panel.html` to about reads
// that fail, reads that are refused and values that are hostile, held here against the running
// panel. The unit tests hold each rule; these join the ends, as the core's guards did: what the
// server sends, fed to the page that draws it.

/** The sentence the core's engine read writes when the job list did not answer in time (`view._within`). */
const DEADLINE = "the engine did not answer the job list within 3s (BEEVERFORGE_ENGINE_DEADLINE)";
/** The frame the core sends for a job list it could not read: no list, not an empty one. */
const BLIP = { connected: false, jobs: null, error: DEADLINE };
const IDLE = { connected: true, jobs: [] };

type Frame = Record<string, unknown>;

/**
 * Answers the engine's read and its stream with frames a test chooses. The stream is an EventSource:
 * each answer's frames are taken in order, then it reconnects (`retry` keeps that quick) and is
 * answered with `again()`. The read is answered with `read()`, which may land before or after the
 * stream's frames, so a test makes it agree with where the stream ends.
 */
async function engine(page: Page, first: Frame[], again: () => Frame[], read: () => Frame) {
  let answered = 0;
  await page.route("**/api/temporal/stream*", (route: Route) => {
    const frames = answered++ === 0 ? first : again();
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
      body: `retry: 500\n\n${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("")}`,
    });
  });
  await page.route("**/api/v1/temporal/jobs", (route: Route) => route.fulfill({ json: read() }));
}

const scanButton = (page: Page) => page.getByRole("button", { name: "Pick up the next card now" });

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The engine's read as the core answers it with `card` at work on its line, once it has the title:
 *  the core knows a job by its number first. */
async function readWith(page: Page, card: StagedCard): Promise<{ frame: Frame; title: string }> {
  let frame: Frame = {};
  let title = "";
  await expect
    .poll(async () => {
      frame = (await (await page.request.get("/api/v1/temporal/jobs")).json()) as Frame;
      const jobs = frame.jobs as { project: string; issue: string; title?: string }[] | null;
      return (title = jobs?.find((j) => j.project === card.project && j.issue === card.issue)?.title ?? "");
    }, { timeout: 30_000, message: "the read holds the staged job, with its title" })
    .not.toBe("");
  return { frame, title };
}

// The core's tests/test_a_read_that_failed_is_not_an_empty_floor.py, its section 6: the route's own
// degraded body, after a read with a job on the line, neither clears the floor nor hides why.
test("a job list the engine could not read keeps the job on the floor and says why", async ({ page, stage }) => {
  const card = await stage({ project: "atlas-docs", title: `Kept on the floor ${Date.now()}`, outcome: "hangs" });
  const { frame: good, title } = await readWith(page, card);
  await engine(page, [good, BLIP], () => [BLIP], () => BLIP);
  await page.goto("/");
  const cabinet = page.getByRole("region", { name: "Production lines" });
  await expect(page.getByText(`(${DEADLINE})`)).toBeVisible();
  await expect(page.getByText(/^The job list could not be read just now — what is shown is what the engine said /)).toBeVisible();
  // The job the engine last gave is still on its line: a read that failed is not an empty floor.
  // Named by its number and title: other lines have a card of the same number.
  await expect(cabinet.getByRole("article", { name: new RegExp(`^#${card.issue} ${escaped(title)}, (held|at) `) })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The same file's scan rule: an idle line read, then a read that failed. The kept list has nothing
// running on it, so the only thing between the page and the button is that the list is not current.
test("a scan is not offered while the job list cannot be read, and is again once it is", async ({ page }) => {
  let current = false;
  await engine(page, [IDLE, BLIP], () => (current ? [IDLE] : [BLIP]), () => (current ? IDLE : BLIP));
  await page.goto("/p/harbour-ledger");
  await expect(page.getByRole("heading", { name: "harbour-ledger", level: 1 })).toBeVisible();
  await expect(page.getByText(`(${DEADLINE})`)).toBeVisible();
  await expect(scanButton(page)).toHaveCount(0);
  current = true;
  // The next connection reads the list: the mark goes, and an idle line is offered its scan.
  await expect(scanButton(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(`(${DEADLINE})`)).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_a_refusal_is_not_an_answer.py: a refusal is said in the server's words, never
// drawn as a verdict about the factory, and a session the server declined is offered no scan.
test("a floor the session may not read is said as refused, in the server's words, with no scan", async ({ page }) => {
  const detail = "this credential is scoped to product: it may not read the floor";
  // An idle job list the engine answered: on its own it offers the scan (the test above), so the
  // refusal is the only thing that can take it away here.
  await engine(page, [IDLE], () => [IDLE], () => IDLE);
  await page.route("**/api/v1/floor**", (route) => route.fulfill({ status: 403, json: { detail } }));
  await page.goto("/");
  const floor = page.getByRole("region", { name: "The floor" });
  await expect(floor.getByRole("heading", { level: 1 })).toHaveText(/^Refused — .* may not read the floor/);
  await expect(floor.getByText(detail)).toBeVisible();
  await page.goto("/p/harbour-ledger");
  await expect(page.locator("main header p").first()).toHaveText(/^Refused — .* may not read the floor/);
  await expect(scanButton(page)).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_a_hostile_value_stays_data.py: a value the server sends is drawn as the text
// it is, wherever the page puts it, and never becomes markup or code.
test("a hostile title is drawn as text, and nothing of it runs", async ({ page, stage }) => {
  const hostile = `"><img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>'); window.__pwned=3; //`;
  const project = "atlas-docs";
  const { frame } = await readWith(page, await stage({ project, title: `To be rewritten ${Date.now()}`, outcome: "hangs" }));
  const jobs = (frame.jobs as { project: string; title?: string }[]).map((j) => (j.project === project ? { ...j, title: hostile } : j));
  expect(jobs.some((j) => j.title === hostile), "a job of the staged line carries the hostile title").toBe(true);
  const poisoned = { ...frame, jobs };
  // Collected and said at the end: a throw inside the listener would not fail the test cleanly.
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await engine(page, [poisoned], () => [poisoned], () => poisoned);
  for (const path of ["/", `/p/${project}`]) {
    await page.goto(path);
    await expect(page.getByText(hostile, { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned), `${path}: the title ran`).toBeUndefined();
    await expect(page.locator('img[src="x"]'), `${path}: the title became an element`).toHaveCount(0);
  }
  expect(dialogs, "a value the server sent opened a dialog").toEqual([]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_a_disabled_project_does_not_look_armed.py: the pill is this page's stream,
// so it never says "polling", the word an operator uses for the factory reading its board.
test("a page whose stream dropped says so, in words that are not the factory's", async ({ page }) => {
  await page.route("**/api/temporal/stream*", (route) => route.abort());
  await page.goto("/");
  const state = page.getByRole("banner").getByRole("status");
  await expect(state).toHaveAttribute("data-tone", "alarm");
  await expect(state).toHaveText(/offline|reconnecting/);
  await expect(state).not.toHaveText(/poll/i);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

// The core's tests/test_a_disabled_project_does_not_look_armed.py: a line that will take no card
// does not say it will. The sentence is the server's, and it is drawn again when the answer changes.
test("a line whose pickup is switched off says what the server says of it, and stops promising", async ({ page }) => {
  // A line whose pickup the stage leaves on, and whose queue is empty: nothing is taken meanwhile.
  const project = "stage";
  const verdict = async () => (await (await page.request.get(`/api/v1/floor/${project}`)).json()) as { word: string; clause: string; cause?: string };
  const enable = () => page.request.post(`/api/projects/${project}/enabled`, { data: { enabled: true } });
  try {
    // Whatever another test left, the line starts switched on.
    await enable();
    await page.goto(`/p/${project}`);
    const sentence = page.locator("main header p").first();
    const pickup = page.getByRole("switch", { name: `Pickup for ${project}` });
    await expect(pickup).toBeChecked();
    // The sentence is read before the switch is pressed, as a person would: one pressed while that
    // first read is on its way is answered from before it (#519).
    await expect(sentence).toHaveText(/will be picked up/);
    await pickup.click();
    await expect(pickup).not.toBeChecked();
    await expect(page.getByText("Pickup off", { exact: true })).toBeVisible();
    await expect.poll(async () => (await verdict()).cause, { timeout: 30_000 }).toBe("pickup_off");
    const off = await verdict();
    await expect(sentence).toHaveText(`${off.word} — ${off.clause}`);
    await expect(sentence).not.toHaveText(/will be picked up/);
  } finally {
    await enable();
  }
  await expect.poll(async () => (await verdict()).cause, { timeout: 30_000 }).not.toBe("pickup_off");
});
