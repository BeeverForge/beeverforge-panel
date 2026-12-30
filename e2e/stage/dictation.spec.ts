// BeeverForge/beeverforge-panel#226. A message can be dictated, in a browser: the words are written in the box, the
// person corrects them, and they go when the person sends them.
//
// WHAT IS A STAND-IN. The recogniser (`src/testing/speech.ts`): the Chromium these run in has the names of one and
// nothing behind them, and loses the page when it is asked for a language. Its microphone is a device made up by
// the browser, and whether the page may use it is the browser's own answer (`allow`, `block`). Real speech, and a
// real download of a language, are for a person with Chrome or Firefox to try.
import { type Page } from "@playwright/test";
import { fakeSpeech, type Speech } from "../../src/testing/speech";
import { seriousViolations } from "../a11y";
import { productStream } from "../conversation";
import { expect } from "../test";
import { test } from "./stage";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const PRODUCT = "harbour-ledger";
const BLOCKED = "The microphone is blocked for this page. Allow it in the browser's site settings, or ask who manages this browser, then press Dictate again. You can still type.";

const allow = (page: Page) => page.context().grantPermissions(["microphone"]);
const block = (page: Page) => page.context().grantPermissions([]);
const mic = (page: Page) => page.getByRole("button", { name: "Dictate", exact: true });
const box = (page: Page) => page.getByRole("textbox", { name: /^Message / });
const hears = (page: Page, words: string, final = false) => page.evaluate(([words, final]) => window.speech.hears(words, final), [words, final] as const);
const started = (page: Page) => page.evaluate(() => window.speech.started.map(({ processLocally, state }) => ({ processLocally, state })));

const withSpeech = (page: Page, given: Partial<Speech> = {}) => page.addInitScript(fakeSpeech, { mic: "real" as const, ...given });
/** The product's room, where what is sent is seen and never reaches the role. */
async function room(page: Page) {
  const stream = await productStream(page);
  stream.toServer = (f) => (f.kind === "say" ? null : f);
  await page.goto(`/p/${PRODUCT}/product`);
  await expect(box(page)).toBeEditable();
  return stream;
}
const says = (page: Page, words: string | RegExp) => page.getByRole("status").filter({ hasText: words });
/** On, and hearing: the control is pressed from the moment the browser is asked for the microphone. */
const listens = (page: Page) => expect(says(page, "Listening in American English. Press Dictate again to stop.")).toHaveCount(1);
/** What was sent. It is the project's room, where the page writes the role's name before what does not have it. */
const sent = (stream: Awaited<ReturnType<typeof room>>) => stream.says().map((f) => String(f.text).replace(/^@po /, ""));

test("a message is dictated with the keyboard, corrected and sent", async ({ page }) => {
  await allow(page);
  await withSpeech(page);
  const stream = await room(page);
  expect(await page.evaluate(() => window.speech.looked), "the browser is asked nothing because a page was opened").toEqual([]);

  // It comes after the clip, and keeps the focus.
  await page.getByRole("button", { name: "Attach files" }).focus();
  await page.keyboard.press("Tab");
  await expect(mic(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(mic(page)).toHaveAttribute("aria-pressed", "true");
  await expect(mic(page)).toBeFocused();
  await listens(page);

  await hears(page, "close the box");
  await expect(page.getByText("close the box", { exact: true })).toBeVisible();
  await expect(box(page)).toHaveValue("");
  await hears(page, "Close the box on Friday.", true);
  await expect(box(page)).toHaveValue("Close the box on Friday.");

  await page.keyboard.press("Space");
  await expect(mic(page)).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => window.speech.ends());
  await expect(page.getByText("The microphone is off. Check what was written before you send it.")).toBeVisible();
  expect(await started(page)).toEqual([{ processLocally: true, state: "over" }]);
  expect(stream.says(), "nothing is sent for the person").toEqual([]);

  await box(page).fill("Close the books on Friday.");
  await box(page).press("Enter");
  await expect.poll(() => sent(stream)).toEqual(["Close the books on Friday."]);
  await expect(box(page)).toHaveValue("");
});

test("with the microphone blocked it says so, and a message is typed and sent as before", async ({ page }) => {
  await block(page);
  await withSpeech(page);
  const stream = await room(page);
  await mic(page).click();
  await expect(page.getByText(BLOCKED)).toBeVisible();
  await expect(mic(page)).toHaveAttribute("aria-pressed", "false");
  await box(page).fill("Is it built?");
  await box(page).press("Enter");
  await expect.poll(() => sent(stream)).toEqual(["Is it built?"]);

  // Allowed since, in the browser's settings.
  await allow(page);
  await mic(page).click();
  await listens(page);
});

test("a browser that cannot do it on the device starts nothing, and says why", async ({ page }) => {
  await allow(page);
  await withSpeech(page, { langs: {} });
  await room(page);
  await mic(page).click();
  await expect(says(page, /^This browser cannot turn American English into text on this device\. The panel never sends your voice/)).toBeVisible();
  await expect(mic(page)).toHaveAttribute("aria-disabled", "true");
  await expect(mic(page)).toHaveAccessibleDescription(/^This browser cannot turn American English into text/);
  expect(await started(page)).toEqual([]);
});

test("the microphone is off once the conversation is covered, and once it is left", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await allow(page);
  await withSpeech(page);
  await room(page);
  await mic(page).click();
  await listens(page);
  await page.getByRole("button", { name: "Show the conversations" }).click();
  await expect.poll(() => started(page)).toEqual([{ processLocally: true, state: "stopping" }]);
  await page.getByRole("button", { name: "Close the conversations" }).click();
  await expect(page.getByText(/^The microphone was turned off, because this was out of sight\./)).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await mic(page).click();
  await listens(page);
  await page.getByRole("link", { name: "Board", exact: true }).click();
  await expect(page.getByRole("region", { name: /^Backlog/ })).toBeVisible();
  expect((await started(page)).map(({ state }) => state)).toEqual(["over", "over"]);
});

/** With the microphone on, `open` puts something over the box, which turns it off; Escape takes that away again. */
async function offUnder(page: Page, what: string, open: () => Promise<unknown>) {
  await test.step(what, async () => {
    const n = (await started(page)).length;
    await mic(page).click();
    await listens(page);
    await open();
    await expect.poll(async () => (await started(page))[n]!.state, { message: `it goes on listening under ${what}`, timeout: 5_000 }).toBe("stopping");
    await hears(page, "The last words.", true);
    await page.evaluate(() => window.speech.ends());
    await page.keyboard.press("Escape");
    await expect(says(page, "The microphone was turned off, because this was out of sight. Check what was written before you send it.")).toHaveCount(1);
    await expect(mic(page)).toHaveAttribute("aria-pressed", "false");
  });
}
const press = (page: Page, name: string | RegExp) => () => page.getByRole("button", { name }).click();
const find = (page: Page) => () => page.keyboard.press("Control+k");

test("the tech lead's microphone is off once a run's details cover its box, or anything else does", async ({ page, stage }) => {
  const LINE = "tidepool-mobile";
  await stage({ project: LINE, title: `Under its details ${Date.now()}`, outcome: "delivers" });
  await allow(page);
  await withSpeech(page);
  await page.goto(`/p/${LINE}`);
  await offUnder(page, "a run's details", press(page, "Run details"));
  await offUnder(page, "Find", find(page));
  await offUnder(page, "the lines", press(page, / — choose another line$/));
  await offUnder(page, "the product's dock", press(page, "Ask the product"));
  await page.setViewportSize({ width: 375, height: 800 });
  await offUnder(page, "the pages of a narrow bar", press(page, / — choose another page$/));
  await offUnder(page, "More", press(page, "More"));

  // In its own drawer, on the line's other pages.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/p/${LINE}/board`);
  await page.getByRole("button", { name: /^Tech lead/ }).click();
  await offUnder(page, "Find, over the drawer", find(page));
});

test("the product's microphone is off under whatever covers its box, in the room and in the dock", async ({ page }) => {
  await allow(page);
  await withSpeech(page);
  await room(page);
  await offUnder(page, "Find", find(page));
  await offUnder(page, "the lines", press(page, / — choose another line$/));
  await page.setViewportSize({ width: 360, height: 800 });
  await offUnder(page, "a view of the product's on a phone", press(page, "Requirements"));
  await offUnder(page, "More", press(page, "More"));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/p/${PRODUCT}/board`);
  await page.getByRole("button", { name: "Ask the product", exact: true }).click();
  await expect(box(page)).toBeEditable();
  await offUnder(page, "Find, over the dock", find(page));
});

test("a question to the tech lead is dictated too, and asked when the person asks it", async ({ page }) => {
  await allow(page);
  await withSpeech(page);
  const asked: unknown[] = [];
  await page.route("**/api/act/ask", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, message: "Nothing runs.", code: "", data: {} } });
  });
  await page.goto("/p/atlas-docs");
  const question = page.getByRole("textbox", { name: "Ask the tech lead", exact: true });
  await expect(question).toBeEditable();
  await mic(page).click();
  await listens(page);
  await hears(page, "What is running?", true);
  await expect(question).toHaveValue("What is running?");
  expect(asked).toEqual([]);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect.poll(() => asked).toEqual([{ params: { project: "atlas-docs", question: "What is running?" } }]);
  expect((await started(page)).map(({ state }) => state)).toEqual(["over"]);
});

// Forced colours take away the background, which is all that shows that it is on.
test("with forced colours, the control that is on has an edge", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await allow(page);
  await withSpeech(page);
  await room(page);
  const edge = () => mic(page).evaluate((el) => parseFloat(getComputedStyle(el).borderBottomWidth));
  const off = await edge();
  await mic(page).click();
  await listens(page);
  expect((await edge()) - off, "it looks as it does when it is off").toBeGreaterThanOrEqual(3);
});

// What it says is longer than what the composer says of itself, and stands in the same place.
const LONG = "and then tell Finance that the week's reconciled lines can be downloaded as a file from the page of the ledger";
for (const theme of ["dark", "light"] as const) {
  for (const width of [360, 768, 1440]) {
    test(`the control and what it says fit and can be read, in ${theme} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      if (theme === "light") await page.addInitScript(() => localStorage.setItem("bf_theme", "light"));
      await allow(page);
      await withSpeech(page, { langs: { "en-US": "downloadable" }, download: null });
      const fits = async (what: string) => {
        expect(await seriousViolations(page), what).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what}: the page scrolls sideways`).toBeLessThanOrEqual(0);
        const [clip, here, send] = await Promise.all([page.getByRole("button", { name: "Attach files" }), mic(page), page.getByRole("button", { name: "Send", exact: true })].map(async (one) => (await one.boundingBox())!));
        expect(Math.abs(clip!.y - here!.y), `${what}: beside the clip`).toBeLessThan(1);
        expect(here!.x, `${what}: over the clip`).toBeGreaterThanOrEqual(clip!.x + clip!.width);
        expect(send!.x, `${what}: over Send`).toBeGreaterThanOrEqual(here!.x + here!.width);
        expect(send!.x + send!.width, `${what}: Send is off the page`).toBeLessThanOrEqual(width);
      };
      await room(page);
      await fits("at rest");

      await mic(page).click();
      await expect(page.getByText(/^The browser is getting American English ready/)).toBeVisible();
      await expect.poll(() => mic(page).evaluate((el) => el.getAnimations({ subtree: true }).length), { message: "it still turns" }).toBe(0);
      await fits("getting a language ready");
      await page.evaluate(() => window.speech.arrives(true));
      await expect(page.getByText("American English is ready. Press Dictate to start.")).toBeVisible();

      await mic(page).click();
      await listens(page);
      await hears(page, LONG);
      await expect(page.getByText(/^…/)).toBeVisible();
      await fits("listening");

      await page.evaluate(() => window.speech.ends("not-allowed"));
      await expect(page.getByText(BLOCKED)).toBeVisible();
      await fits("blocked");
    });
  }
}
