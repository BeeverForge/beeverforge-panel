// The product room as NVDA says it (BeeverForge/beeverforge-panel#318). axe reads the page's names and roles;
// only a screen reader shows what a person HEARS, and when: that an answer is said when it lands, that the words
// it is made of are not said one by one before that, and that a question opened in place is said as it opens.
//
//   node nvda/product-room.mjs              Windows, with guidepup's NVDA (.github/workflows/by-hand.yml)
//   node nvda/product-room.mjs --rehearse   anywhere, with no screen reader: the same steps, each looked for on
//                                           the page. It proves the script and says nothing of what is heard.
//
// WHAT IS HEARD IS READ FROM NVDA'S OWN LOG, at its input/output level. Guidepup hands over what is said after a
// command it sent, and a line that lands by itself follows no command.
//
// THE CORE'S PLACE IS TAKEN HERE, in the shapes `e2e/conversation.ts` holds: the stage runs on Linux only, and
// NVDA on Windows only. Nothing here says that the core answers so; the stage's specs do.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { ready } from "../scripts/ready.ts";

const rehearse = process.argv.includes("--rehearse");
const PORT = 14319;
const URL_ = `http://127.0.0.1:${PORT}`;
const LOG = join(tmpdir(), "nvda.log");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// ── the world ───────────────────────────────────────────────────────────────────────────────────
const vocabulary = { ...JSON.parse(readFileSync(new URL("../contract/vocabulary.json", import.meta.url), "utf8")), brand: "BeeverForge" };
const STAGED = { token: "nvda|1", approve: "Confirm and record", reject: "Do not record", proposal: { title: "Export the week" } };
const said = (data, message = "") => ({ ok: true, message, code: "", data });
const requirement = {
  number: 4, title: "The aged-debt report has four age buckets", status: "observed", slug: "aged-debt", asked_by: "unrecorded", date: "2026-10-20",
  path: "0004-aged-debt.md", has_decisions: false, affects: [], why: "It was read from the code.", came_from_the_code: true, evidence: "code", observed_at: "",
  live: true, superseded_by: null, replaced_numbers: [], dropped_reason: "", filed: { cards: [], not_filed: 0, left_out: [] },
};
const waiting = {
  kind: "proposal", subject: STAGED.token, direction: "awaited", said: "your answer to a proposal", what: "Export the week", text: "Export the week",
  since: "2026-12-29T10:00:00Z", when: "since today", yours: true, to: "you", chip: "awaited from you", card: "", opens: "conversation", at: "own", session: "", ...STAGED,
};
const ANSWERS = {
  "/api/v1/vocabulary": vocabulary,
  "/api/v1/whoami": { id: "ana", display: "Ana", known: true, scopes: null, roles: ["admin"], projects: null, logout: null },
  "/api/v1/version": { version: "0", reads: [] },
  "/api/v1/product/projects": [{ name: "harbour-ledger" }],
  "/api/v1/temporal/jobs": { connected: true, build: null, jobs: [] },
  "/api/v1/coordinator/messages": [],
  "/api/act/product_sessions": said({ room: null, sessions: [], shared: [], shared_readable: true, keyed: true, agent: "Nina", needs_action: [], needs_action_count: 0 }),
  "/api/act/product_agenda": said({ project: "harbour-ledger", measured_on: "panel", items: [waiting], about: "What waits on you.", empty: "Nothing waits on you.", unread: "" }),
  "/api/act/product_requirements": said({ project: "harbour-ledger", requirements: [requirement], accepted: 0, observed: 1, findings: [], measured_on: "panel" }),
};

/** Answers the page as the core would. Returns the conversation's socket, to speak on and to drop. */
async function world(page) {
  const chat = { socket: null, down: false, tell: (frame) => chat.socket.send(JSON.stringify(frame)) };
  await page.route(/\/(api|auth)\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const json = ANSWERS[pathname];
    return json === undefined ? route.fulfill({ status: 404, json: { detail: "not in this world" } }) : route.fulfill({ json });
  });
  await page.routeWebSocket(/\/api\/stream/, (ws) => ws.send(JSON.stringify({ kind: "hello", tick: 2 })));
  await page.routeWebSocket(/\/api\/product\/stream/, (ws) => {
    if (chat.down) return void ws.close();
    chat.socket = ws;
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data));
      if (frame.kind === "say") return chat.tell({ kind: "ack", id: frame.id, ok: true, text: "", state: "queued", ahead: 0, product: "harbour-ledger" });
      if (frame.kind !== "subscribe") return;
      chat.tell({ kind: "subscribed", private: true, room: false, session: "" });
      chat.tell({ kind: "history", turns: [], staged: null, earlier: "" });
    });
  });
  return chat;
}

// ── what is heard ───────────────────────────────────────────────────────────────────────────────
/** The phrases in a stretch of NVDA's log. An entry is a heading line and its message:
 *    IO - speech.speech.speak (09:17:40.724) - MainThread (4212):
 *    Speaking [LangChangeCommand ('en_GB'), 'Send', 'button', CancellableSpeech (still valid)] */
const phrases = (log) =>
  [...log.matchAll(/^Speaking \[(.*)\]\s*$/gm)].map(([, sequence]) =>
    [...sequence.replace(/\w+Command ?\([^)]*\)/g, "").matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map(([, single, double]) => single ?? double).join(" "),
  );
const heardSoFar = () => (existsSync(LOG) ? readFileSync(LOG, "utf8") : "");

/** Starts NVDA with its log open, and puts the browser's window in front of whatever the runner had there. */
async function listen(page) {
  // Installed for this run only (by-hand.yml): the panel depends on no screen reader.
  const { nvda, NVDAKeyCodeCommands, WindowsKeyCodes, WindowsModifiers } = (await import("@guidepup/guidepup")).default;
  await nvda.start({ capture: false, settings: { general: { loggingLevel: "IO" } } });
  const title = await page.title();
  for (let i = 0; i < 10; i++) {
    const from = heardSoFar().length;
    await nvda.perform(NVDAKeyCodeCommands.reportTitle, { capture: false });
    await pause(1500);
    if (phrases(heardSoFar().slice(from)).join(" ").includes(title)) return nvda;
    await nvda.perform({ keyCode: [WindowsKeyCodes.Escape], modifiers: [WindowsModifiers.Alt] }, { capture: false });
    await pause(500);
  }
  await nvda.stop();
  throw new Error(`NVDA never said the browser's window ("${title}"): nothing it said would be the page's.\n${phrases(heardSoFar()).join("\n")}`);
}

// ── the steps ───────────────────────────────────────────────────────────────────────────────────
const QUESTION = "How far is the export?";
const ANSWER = "The export is ready to be recorded.";
/** Each: what the person does, or what happens to them, and what NVDA has to say of it. */
const steps = (page, chat) => {
  const box = page.getByLabel(/^Message /);
  const view = (name) => page.getByRole("navigation", { name: "The product" }).getByRole("button", { name });
  const row = page.getByRole("listitem").filter({ hasText: requirement.title });
  return [
    { what: "the message box says who reads it", does: () => box.focus(), hears: [/Message .*Nina/i] },
    {
      what: "a sent message is said once it is in the conversation",
      does: async () => {
        await page.keyboard.type(QUESTION);
        await page.keyboard.press("Enter");
      },
      hears: [new RegExp(QUESTION.replace("?", "\\?"))],
    },
    { what: "that the role is at work is said", does: () => chat.tell({ kind: "presence", state: "thinking", stage: "reading the board", ahead: 0 }), hears: [/Nina is reading the board/] },
    {
      what: "an answer being written is not said word by word",
      does: async () => {
        chat.tell({ kind: "presence", state: "answering", ahead: 0 });
        for (const text of ["The", "The export", "The export is nearly"]) {
          chat.tell({ kind: "reply_partial", conversation: "", turn: "t1", text, n: text.length });
          await pause(700);
        }
      },
      hears: [/Nina is answering/],
      silent: [/nearly/],
    },
    {
      what: "an answer is said when it lands, with no key pressed",
      does: () => {
        chat.tell({ kind: "staged", staged: STAGED });
        chat.tell({ kind: "reply", id: "r1", seq: 1, text: ANSWER, type: "answer", in_reply_to: "t1", options: { ...STAGED, typed: "" }, final: true });
        chat.tell({ kind: "presence", state: "idle", ahead: 0 });
      },
      hears: [/The export is ready to be recorded/],
    },
    { what: "the proposal's button says what it does", does: () => page.getByRole("log").getByRole("button", { name: STAGED.approve }).focus(), hears: [/Confirm and record/, /button/] },
    { what: "For you says how many wait", does: () => view(/^For you/).focus(), hears: [/For you/, /1 waiting/] },
    {
      what: "a question opened in place is said as it opens",
      does: async () => {
        await view(/^Requirements/).focus();
        await page.keyboard.press("Enter");
        await row.getByRole("button", { name: "Drop", exact: true }).focus();
        await page.keyboard.press("Enter");
        await page.getByRole("group", { name: /^Drop requirement/ }).waitFor();
      },
      hears: [/Drop requirement 4/, /Why is it dropped/],
    },
    {
      what: "a connection that drops is said",
      does: async () => {
        chat.down = true;
        await chat.socket.close();
      },
      hears: [/connecting/i],
    },
  ];
};

// ── the run ─────────────────────────────────────────────────────────────────────────────────────
const out = [];
const say = (line) => (out.push(line), console.log(line));
const panel = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "inherit" });
let browser;
let nvda;
let failed = 0;
try {
  await ready("the panel's build", URL_, panel);
  browser = await chromium.launch({ headless: rehearse });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const chat = await world(page);
  await page.goto(`${URL_}/p/harbour-ledger/product`);
  await page.getByLabel(/^Message /).waitFor();
  await page.bringToFront();
  if (!rehearse) nvda = await listen(page);
  for (const { what, does, hears, silent = [] } of steps(page, chat)) {
    const from = heardSoFar().length;
    await does();
    // Rehearsed, the words are looked for on the page; what must not be said has nothing to be looked for in.
    const heard = async () => (rehearse ? page.locator("body").ariaSnapshot() : phrases(heardSoFar().slice(from)).join("\n"));
    let words = "";
    for (let i = 0; i < 20; i++) {
      words = await heard();
      if (hears.every((h) => h.test(words))) break;
      await pause(500);
    }
    // Time for what should not be said to be said.
    if (silent.length && !rehearse) {
      await pause(1500);
      words = await heard();
    }
    const missing = hears.filter((h) => !h.test(words));
    const extra = rehearse ? [] : silent.filter((h) => h.test(words));
    if (missing.length || extra.length) failed++;
    say(`${missing.length || extra.length ? "NOT AS IT SHOULD BE" : rehearse ? "on the page" : "heard"}: ${what}`);
    for (const h of missing) say(`    never ${rehearse ? "there" : "said"}: ${h}`);
    for (const h of extra) say(`    said, and should not be: ${h}`);
    if (!rehearse || missing.length) say(words.replace(/^/gm, "    | "));
  }
} catch (error) {
  failed++;
  say(String(error instanceof Error ? error.stack : error));
} finally {
  if (nvda) await nvda.stop().catch((error) => say(`NVDA did not stop: ${error}`));
  await browser?.close();
  panel.kill();
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/nvda-said.txt", out.join("\n"));
  if (!rehearse && existsSync(LOG)) writeFileSync("test-results/nvda.log", readFileSync(LOG));
}
say(failed ? `${failed} not as it should be` : rehearse ? "rehearsed: every step ran, and nothing was listened to" : "all heard");
process.exitCode = failed ? 1 : 0;
