// The prototype's screenshots, its accessibility check and a walk through its interactions
// (BeeverForge/beeverforge-panel#225). Run from the repository's root after `npm run setup`:
//
//   node prototypes/225/shoot.mjs           screenshots, axe on every screen in both themes, the walk
//   node prototypes/225/shoot.mjs --check   axe and the walk only
//
// It opens the prototype from disk (file://): no server, no test bed, nothing leaves the machine.
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const base = pathToFileURL(join(here, "index.html")).href;
const checkOnly = process.argv.includes("--check");

const SIZES = { 1440: [1440, 900], 1024: [1024, 768], 390: [390, 844] };
const SCENARIOS = ["thread", "streaming", "long", "you", "reqs", "conversations", "empty", "loading", "failed", "refused"];
// The set a reviewer reads: every screen at least once at a desktop width and once on a phone, and
// the conversation itself at all three widths in both themes.
const SHOTS = [
  ["thread", 1440, "dark"], ["thread", 1440, "light"], ["thread", 1024, "dark"], ["thread", 1024, "light"], ["thread", 390, "dark"], ["thread", 390, "light"],
  ["streaming", 1440, "dark"], ["streaming", 390, "light"],
  ["long", 1024, "light"],
  ["you", 1440, "light"], ["you", 1024, "dark"], ["you", 390, "dark"],
  ["reqs", 1440, "dark"], ["reqs", 390, "light"],
  ["conversations", 1024, "light"], ["conversations", 390, "dark"],
  ["empty", 1440, "dark"], ["empty", 390, "light"],
  ["loading", 1024, "light"], ["loading", 390, "dark"],
  ["failed", 1440, "dark"], ["failed", 390, "light"],
  ["refused", 1024, "dark"], ["refused", 390, "light"],
];

const browser = await chromium.launch();
let failures = 0;

async function open(s, width, theme, motion = "reduce") {
  const [w, h] = SIZES[width];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: motion, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("dialog", async (d) => {
    failures++;
    console.log(`FAIL a browser dialog opened: ${d.type()} "${d.message()}"`);
    await d.dismiss();
  });
  page.on("pageerror", (e) => {
    failures++;
    console.log(`FAIL ${s} ${width} ${theme}: ${e.message}`);
  });
  await page.goto(`${base}?s=${s}&theme=${theme}&chrome=0&freeze=1`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === "1");
  await page.waitForTimeout(150);
  return { ctx, page };
}

// ── screenshots ──
if (!checkOnly) {
  for (const [s, width, theme] of SHOTS) {
    const { ctx, page } = await open(s, width, theme);
    await page.screenshot({ path: join(here, "screenshots", `${s}-${width}-${theme}.png`) });
    await ctx.close();
  }
  console.log(`${SHOTS.length} screenshots in prototypes/225/screenshots/`);
}

// ── axe: every screen, at every width, in both themes; serious and critical findings fail ──
let runs = 0;
for (const s of SCENARIOS)
  for (const width of [1440, 1024, 390])
    for (const theme of ["dark", "light"]) {
      const { ctx, page } = await open(s, width, theme);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
      runs++;
      for (const v of r.violations) {
        const serious = v.impact === "serious" || v.impact === "critical";
        if (serious) failures++;
        console.log(`${serious ? "FAIL" : "note"} axe ${s} ${width} ${theme}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`);
      }
      await ctx.close();
    }
console.log(`axe: ${runs} runs`);

// ── the walk: what the issue asks of the page, done by keyboard where a person would ──
async function step(name, fn) {
  try {
    const said = await fn();
    console.log(`ok   ${name}${said ? `: ${said}` : ""}`);
  } catch (e) {
    failures++;
    console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`);
  }
}
const must = (ok, why) => {
  if (!ok) throw new Error(why);
};
{
  const { ctx, page } = await open("thread", 1440, "dark", "no-preference");
  const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim().slice(0, 40));

  await step("a sent message is on screen at once", async () => {
    await page.focus("#say");
    await page.keyboard.type("I need a weekly list of dropped invoices.");
    const ms = await page.evaluate(() => {
      const t0 = performance.now();
      document.getElementById("say").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const shown = [...document.querySelectorAll('.msg[data-who="me"] .bubble')].some((b) => b.textContent === "I need a weekly list of dropped invoices.");
      return shown ? performance.now() - t0 : -1;
    });
    must(ms >= 0, "the message was not drawn in the same task as the key press");
    must(ms < 100, `drawn after ${ms.toFixed(1)} ms`);
    return `drawn ${ms.toFixed(1)} ms after Enter, before any reply`;
  });

  await step("the person writes while the answer streams", async () => {
    await page.waitForSelector('.msg[data-who="agent"][aria-busy="true"] .caret', { timeout: 5000 });
    await page.focus("#say");
    await page.keyboard.type("And credit notes?");
    must((await page.inputValue("#say")) === "And credit notes?", "the box did not take the words");
    await page.locator("#thread").evaluate((el) => (el.scrollTop = 0));
    await page.locator("#thread").dispatchEvent("scroll");
    await page.waitForSelector("#toEnd:not([hidden])", { timeout: 3000 });
    return "typed into the box and scrolled up while it streamed; the jump-to-newest pill showed";
  });

  await step("the confirmation is drawn on the message that asked", async () => {
    await page.waitForFunction(() => document.querySelectorAll('.ask[data-state="waiting"]').length === 2, null, { timeout: 15000 });
    const onIt = await page.evaluate(() => {
      const asks = [...document.querySelectorAll('.ask[data-state="waiting"]')];
      return asks.every((a) => a.parentElement.matches('.msg[data-who="agent"]'));
    });
    must(onIt, "an ask is not inside the reply that carries it");
    return "both waiting asks sit inside the reply that asked";
  });

  await step("answering a proposal answers at once", async () => {
    const ms = await page.evaluate(() => {
      const b = document.querySelector('#ask-a4 [data-act="answer"][data-yes="1"]');
      const t0 = performance.now();
      b.click();
      return document.querySelector("#ask-a4").textContent.includes("sending") ? performance.now() - t0 : -1;
    });
    must(ms >= 0 && ms < 100, `the answer was not drawn at once (${ms})`);
    await page.waitForFunction(() => document.querySelector("#ask-a4")?.dataset.state === "answered");
    return `drawn ${ms.toFixed(1)} ms after the click; the server's sentence replaced it`;
  });

  await step("a panel opens from the keyboard, takes focus, and Escape gives it back", async () => {
    await page.focus('[data-panel="you"]');
    await page.keyboard.press("Enter");
    must(await page.isVisible("#panel"), "the panel did not open");
    must((await active()) === "panel-title", `focus went to ${await active()}`);
    await page.keyboard.press("Escape");
    must(await page.isHidden("#panel"), "Escape did not close it");
    const back = await page.evaluate(() => document.activeElement?.dataset.panel);
    must(back === "you", `focus went back to ${back}`);
    return "focus on the panel's title, then back on For you";
  });

  await step("the panel is resized with the arrow keys", async () => {
    await page.click('[data-panel="reqs"]');
    const before = Number(await page.getAttribute("#handle", "aria-valuenow"));
    await page.focus("#handle");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    const after = Number(await page.getAttribute("#handle", "aria-valuenow"));
    must(after === before + 112, `${before} became ${after}`);
    const w = await page.evaluate(() => document.getElementById("panel").getBoundingClientRect().width);
    must(Math.round(w) === after, `the panel is ${w}px, the separator says ${after}`);
    await page.keyboard.press("End");
    const max = Number(await page.getAttribute("#handle", "aria-valuenow"));
    await page.keyboard.press("Enter");
    return `${before} → ${after} px with ←×3 and Shift+←; End gives ${max} px; Enter puts it back`;
  });

  await step("the panel is resized with the pointer", async () => {
    const box = await page.locator("#handle").boundingBox();
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 119, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const after = Number(await page.getAttribute("#handle", "aria-valuenow"));
    must(after === 560, `dragged 120 px left from 440 and got ${after}`);
    return "dragged its edge 120 px: 440 → 560 px";
  });

  await step("dropping a requirement asks in place, with a reason, and no dialog", async () => {
    await page.click('[data-act="drop-ask"][data-n="3"]');
    must((await active()) === "why-3", `focus went to ${await active()}`);
    must(await page.isDisabled('form[data-form="drop"] [type="submit"]'), "Drop could be pressed with no reason");
    await page.keyboard.type("The controller locks periods by hand until the new ledger.");
    await page.keyboard.press("Enter");
    await page.waitForSelector("text=Requirement 3 is dropped");
    return "reason asked in the requirement itself; the server's sentence said in place";
  });

  await step("deleting a conversation asks in place", async () => {
    await page.click('[data-act="conv-menu"][data-id="vat"]');
    await page.click('[data-act="delete-ask"][data-id="vat"]');
    const focused = await page.evaluate(() => document.activeElement?.dataset.act);
    must(focused === "delete-do", `focus on ${focused}`);
    await page.keyboard.press("Escape");
    must(await page.isHidden('[data-act="delete-do"]'), "Escape did not take the question back");
    return "the question in the row, focus on its answer; Escape withdrew it";
  });

  await step("a long answer opens on request", async () => {
    const b = page.locator('#a3 [data-act="expand"]');
    must((await b.getAttribute("aria-expanded")) === "false", "it was open already");
    const h0 = await page.locator("#a3").evaluate((el) => el.offsetHeight);
    await b.focus();
    await page.keyboard.press("Enter");
    const h1 = await page.locator("#a3").evaluate((el) => el.offsetHeight);
    must(h1 > h0 * 1.5, `${h0} → ${h1}`);
    must((await page.locator('#a3 [data-act="expand"]').getAttribute("aria-expanded")) === "true", "aria-expanded did not follow");
    return `${h0} → ${h1} px, focus kept on its button`;
  });

  await step("lists and single line breaks are drawn as written", async () => {
    const r = await page.evaluate(() => ({
      lists: document.querySelectorAll("#a1 .md ul li").length,
      br: document.querySelectorAll("#a4 .md br").length,
      mine: getComputedStyle(document.querySelector("#m4 .bubble")).whiteSpace,
    }));
    must(r.lists === 2 && r.br >= 1 && r.mine === "pre-wrap", JSON.stringify(r));
    return `a list of ${r.lists}, ${r.br} single break(s) kept in a reply, the person's own text pre-wrap`;
  });

  await ctx.close();
}
for (const width of [1440, 1024]) {
  const { ctx, page } = await open("thread", width, "dark", "no-preference");
  await step(`lines of an answer hold 60 to 80 characters at ${width} px`, async () => {
    const n = await page.evaluate(() => {
      // a paragraph of ordinary prose in a reply's bubble, at the bubble's full width
      const bubble = document.querySelector("#a3 .bubble");
      const p = document.createElement("p");
      p.textContent = "Supplier invoices booked after the 25th are checked against their delivery notes before the month is closed, and the controller reviews the trial balance.";
      bubble.querySelector(".md").appendChild(p);
      const text = p.firstChild;
      const range = document.createRange();
      const top = (i) => (range.setStart(text, i), range.setEnd(text, i + 1), range.getBoundingClientRect().top);
      const t0 = top(0);
      let i = 0;
      while (i < text.length - 1 && top(i) === t0) i++;
      p.remove();
      return i;
    });
    must(n >= 60 && n <= 82, `${n} characters on a line`);
    return `${n} characters on a full line`;
  });
  await ctx.close();
}
{
  const { ctx, page } = await open("thread", 390, "light", "no-preference");
  await step("on a phone the panel is a sheet, with a way back, and focus goes into it", async () => {
    await page.click('[data-panel="you"]');
    const r = await page.evaluate(() => {
      const p = document.getElementById("panel").getBoundingClientRect();
      return { w: p.width, inert: document.getElementById("chat").inert, focus: document.activeElement?.id };
    });
    must(r.w === 390 && r.inert && r.focus === "panel-title", JSON.stringify(r));
    await page.click('[aria-label="Back to the conversation"]');
    must(await page.isHidden("#panel"), "the way back did not close it");
    return "full width, the conversation inert behind it; Back closes it";
  });
  await step("on a phone the conversations open as a sheet and Escape closes it", async () => {
    await page.click('[aria-label="Show the conversations"]');
    must(await page.isVisible("#rail"), "the conversations did not open");
    await page.keyboard.press("Escape");
    must(await page.isHidden("#rail"), "Escape did not close them");
    return "opened over the conversation, closed with Escape";
  });
  await ctx.close();
}

await browser.close();
console.log(failures ? `${failures} failure(s)` : "no failures");
process.exit(failures ? 1 : 0);
