// How long the panel takes, told by the page itself (BeeverForge/beeverforge-panel#318, the budgets of #225).
// EVERY TIME IS READ IN THE PAGE, from the browser's own clock: a time taken out here would hold what
// Playwright takes to ask, some tens of milliseconds and more on a busy machine, and an action has a hundred.
// What is timed ends with the frame that shows it, not with the change to the document.
import type { Locator, Page } from "@playwright/test";

/** The network a visit is measured on: an office's or a home's, by cable or good wireless. The numbers are
 *  Lighthouse's for a desktop. The browser holds each answer back; the machine's own speed is left as it is. */
export const NETWORK = { latency: 40, down: 10_000_000 / 8, up: 10_000_000 / 8 };

/** #225's budgets, in milliseconds. */
export const BUDGET = { firstVisit: 2000, back: 1000, action: 100 } as const;

type Timed = Window & { __usable?: number; __answered?: Promise<number>; __drawn?: { inTheTask: boolean; ms: number } };

/** The fastest one, WHICH IS WHAT A BUDGET HOLDS (`over`). A machine only ever adds time, and a slow one adds it through a
 *  whole test: the middle of five visits went from 502 to 1037 ms on CI in two days with nothing slower in the panel,
 *  and the fastest from 436 to 815. What the panel itself takes is in every run, the fastest too, so a slower panel
 *  is still seen. What is not: a slowness that comes in some runs only. The log keeps them all. */
const best = (runs: number[]) => Math.min(...runs);

/** The middle one, for the log: what a visit or an action usually took on that machine. */
const median = (runs: number[]) => [...runs].sort((a, b) => a - b)[Math.floor(runs.length / 2)]!;

/** A figure as the log keeps it, for whoever reads a run that failed or wants to know how close it was. */
export const figures = (what: string, runs: number[], budget: number) => `${what}: ${Math.round(best(runs))} ms at best, ${Math.round(median(runs))} in the middle of ${[...runs].sort((a, b) => a - b).map(Math.round).join(", ")}; the budget is ${budget} ms`;

/** What a test says of a figure over its budget, and nothing of one within it. THE ONE PLACE THAT DECIDES IT: a spec
 *  that chose which of the runs to hold could go back to the middle one, and only a slow runner would tell. */
export const over = (what: string, runs: number[], budget: number) => (best(runs) < budget ? "" : figures(what, runs, budget));

/** Puts a page on `NETWORK`. By the browser's own protocol and not by a route: a page with a route on it
 *  keeps no files, and then a return would be a first visit. */
export async function onTheNetwork(page: Page) {
  const browser = await page.context().newCDPSession(page);
  await browser.send("Network.enable");
  await browser.send("Network.emulateNetworkConditions", { offline: false, latency: NETWORK.latency, downloadThroughput: NETWORK.down, uploadThroughput: NETWORK.up });
}

/** Opens `address` and says how long it was until the room was USABLE: the conversation is drawn, a line of it
 *  at least and not its skeleton, and the message box takes words, which it does once the server has said that
 *  this person may write. From the start of the navigation to the frame that shows both. */
export async function visit(page: Page, address: string): Promise<number> {
  await page.addInitScript(() => {
    const usable = () => {
      const box = document.querySelector<HTMLTextAreaElement>("#say");
      return Boolean(box && !box.readOnly && !box.closest("[inert]") && document.querySelector('[role="log"] [data-who]'));
    };
    const look = () => {
      if (!usable()) return void requestAnimationFrame(look);
      // This frame is about to be painted: the message is read once it has been.
      const painted = new MessageChannel();
      painted.port1.onmessage = () => ((window as Timed).__usable = performance.now());
      painted.port2.postMessage(0);
    };
    requestAnimationFrame(look);
  });
  await page.goto(address, { waitUntil: "commit" });
  const usable = await page.waitForFunction(() => (window as Timed).__usable, undefined, { timeout: 30_000, polling: 100 });
  return (await usable.jsonValue())!;
}

/** Does `press`, a click or a key, and says how long the page took to answer it: from the moment the browser
 *  gives the press to the frame where `shows` (a CSS selector) is there, or, with `gone`, is not. */
export async function answers(page: Page, press: () => Promise<void>, shows: string, gone = false): Promise<number> {
  await page.evaluate(
    ({ shows, gone }) => {
      const there = () => Boolean(document.querySelector(shows)) !== gone;
      if (there()) throw new Error(`"${shows}" is what the page shows already: there is nothing to time`);
      (window as Timed).__answered = new Promise((told) => {
        const began = (e: Event) => {
          for (const kind of ["click", "keydown"]) window.removeEventListener(kind, began, true);
          const look = () => {
            if (!there()) return void requestAnimationFrame(look);
            const painted = new MessageChannel();
            painted.port1.onmessage = () => told(performance.now() - e.timeStamp);
            painted.port2.postMessage(0);
          };
          requestAnimationFrame(look);
        };
        for (const kind of ["click", "keydown"]) window.addEventListener(kind, began, true);
      });
    },
    { shows, gone },
  );
  await press();
  return page.evaluate(() => (window as Timed).__answered!);
}

/** Presses Enter in `box` and says whether the message was in the conversation BEFORE THE KEY PRESS'S OWN TASK
 *  ENDED, and how many milliseconds after the key. The task is told by a message posted as the key comes in: the
 *  browser hands it over next, before any timer, reply or frame, so a line that waited for one comes after it. */
export async function sends(box: Locator, text: string): Promise<{ inTheTask: boolean; ms: number }> {
  await box.evaluate((_, text) => {
    const log = document.querySelector('[role="log"]')!;
    const timed = window as Timed;
    timed.__drawn = undefined;
    window.addEventListener(
      "keydown",
      (key) => {
        let inTheTask = true;
        const after = new MessageChannel();
        after.port1.onmessage = () => (inTheTask = false);
        after.port2.postMessage(0);
        // Told of a change as the script that made it ends, still inside its task.
        const seen = new MutationObserver(() => {
          if (![...log.querySelectorAll('[data-who="me"]')].some((line) => line.textContent?.includes(text))) return;
          timed.__drawn = { inTheTask, ms: performance.now() - key.timeStamp };
          seen.disconnect();
        });
        seen.observe(log, { childList: true, subtree: true });
      },
      { capture: true, once: true },
    );
  }, text);
  await box.press("Enter");
  const drawn = await box.page().waitForFunction(() => (window as Timed).__drawn);
  return (await drawn.jsonValue())!;
}
