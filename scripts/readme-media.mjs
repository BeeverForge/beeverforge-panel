// Draws the README's pictures from the running panel, in both themes: the stills, and the short tour
// at the top of the page. Everything in them is the test bed's: synthetic projects, no real code.
//
//   node scripts/readme-media.mjs tour dark|light    # docs/screens/floor-<theme>.gif
//   node scripts/readme-media.mjs stills [name]      # the others, or those whose name holds <name>
//
// Each needs the simulator just started, on a rig just seeded, with the outcomes it shows:
// docs/DEVELOPMENT.md, "The README's pictures", has the commands. FFMPEG names an ffmpeg with the
// libwebp encoder, when the one on the PATH has none.
// The cursor and the captions are drawn into the recorded page only; the app is not changed.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.PANEL_URL ?? "http://127.0.0.1:5173";
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const OUT = "docs/screens";
const [what = "stills", only = ""] = process.argv.slice(2);
const THEMES = ["dark", "light"];
const DESK = { width: 1440, height: 900, scale: 4 / 3 };
/** Shown at half the page's width, so drawn on a smaller window for its text to be read. */
const HALF = { width: 960, height: 640 };

mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "readme-media-"));
const browser = await chromium.launch({ args: ["--hide-scrollbars"] });

function ffmpeg(args) {
  const run = spawnSync(FFMPEG, ["-y", "-loglevel", "error", ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`${FFMPEG} failed: ${run.stderr || run.error}. Set FFMPEG to one with libwebp.`);
}

async function open(theme, { width, height, scale = 2, mobile = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale: "en-US",
  });
  await context.addInitScript((t) => localStorage.setItem("bf_theme", t), theme);
  return { context, page: await context.newPage() };
}

// ── the stills ─────────────────────────────────────────────────────────────────────────────────

async function save(target, name, theme, options = {}) {
  const png = join(tmp, `${name}-${theme}.png`);
  await target.screenshot({ path: png, animations: "disabled", ...options });
  ffmpeg(["-i", png, "-c:v", "libwebp", "-quality", "88", "-compression_level", "6", join(OUT, `${name}-${theme}.webp`)]);
  console.log(`${name}-${theme}.webp`);
}

const settled = async (page) => {
  await page.getByText("live", { exact: true }).first().waitFor();
  await page.waitForTimeout(2500);
  // A notification that arrived meanwhile would cover the picture's corner; it leaves by itself.
  await page.getByRole("button", { name: "Dismiss" }).first().waitFor({ state: "hidden", timeout: 30_000 });
};

const STILLS = {
  /** The two asks a person meets most, as Needs you draws them. */
  async asks(theme) {
    const { context, page } = await open(theme, { width: 1440, height: 1200 });
    await page.goto(`${BASE}/`);
    await settled(page);
    const needs = page.getByRole("complementary", { name: /^Needs you/ });
    for (const [name, kind] of [["ask-decision", "Decision"], ["ask-merge", "Pull request"]]) {
      await save(needs.getByRole("listitem").filter({ hasText: kind }).first(), name, theme);
    }
    await context.close();
  },
  async line(theme) {
    const { context, page } = await open(theme, DESK);
    await page.goto(`${BASE}/p/harbour-ledger`);
    await settled(page);
    await save(page, "line", theme);
    await context.close();
  },
  async card(theme) {
    const { context, page } = await open(theme, DESK);
    await page.goto(`${BASE}/p/harbour-ledger/board`);
    await settled(page);
    await page.getByRole("button", { name: "New card" }).click();
    const form = page.getByRole("dialog", { name: "New card" });
    await form.getByLabel("Title").fill("Show the VAT number on the export");
    await form.getByLabel(/Objective/).fill("Finance needs the counterparty's VAT number on every exported line.");
    await form.getByLabel("Criterion 1").fill("each CSV row carries the counterparty's VAT number");
    await page.waitForTimeout(2500);
    await save(page, "card", theme);
    await context.close();
  },
  async product(theme) {
    const { context, page } = await open(theme, { ...HALF, width: 1440 });
    await page.goto(`${BASE}/p/harbour-ledger/product`);
    await settled(page);
    await page.getByRole("button", { name: "New conversation" }).click();
    const box = page.getByLabel(/^Message /);
    await box.fill("I need the weekly export to include the counterparty's VAT number.");
    await box.press("Enter");
    await page.getByRole("group", { name: "Waiting for your answer" }).waitFor({ timeout: 30_000 });
    // The list of conversations, which holds "New conversation", folds away on the smaller window.
    await page.setViewportSize(HALF);
    await page.waitForTimeout(1200);
    await save(page, "product", theme);
    await context.close();
  },
  async costs(theme) {
    const { context, page } = await open(theme, HALF);
    await page.goto(`${BASE}/p/quarry-api/costs`);
    await settled(page);
    await save(page, "costs", theme);
    await context.close();
  },
  async phone(theme) {
    const { context, page } = await open(theme, { width: 390, height: 640, mobile: true });
    await page.goto(`${BASE}/`);
    await settled(page);
    await save(page, "phone", theme);
    await context.close();
  },
};

// ── the tour ───────────────────────────────────────────────────────────────────────────────────

const drawn = () => {
  const draw = () => {
    if (document.getElementById("__tour")) return;
    const style = document.createElement("style");
    style.textContent = `
      #__cur{position:fixed;z-index:2147483647;left:0;top:0;width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;display:none;
        background:rgba(250,249,246,.95);border:2.5px solid #1f1f24;pointer-events:none}
      #__cur[data-down]{background:#d4a24c}
      #__cap{position:fixed;z-index:2147483646;left:41%;bottom:26px;transform:translateX(-50%);white-space:nowrap;
        padding:13px 24px;border-radius:10px;background:#d4a24c;color:#1f1f24;font:650 21px/1.3 "Archivo Variable",system-ui,sans-serif;
        opacity:0;pointer-events:none;border:3px solid #1f1f24}
      #__cap[data-on]{opacity:1}`;
    const root = document.createElement("div");
    root.id = "__tour";
    root.innerHTML = '<div id="__cur"></div><div id="__cap"></div>';
    document.head.append(style);
    document.body.append(root);
    const cur = root.querySelector("#__cur");
    addEventListener("mousemove", (e) => {
      cur.style.display = "block";
      cur.style.left = `${e.clientX}px`;
      cur.style.top = `${e.clientY}px`;
    }, true);
    addEventListener("mousedown", () => cur.setAttribute("data-down", ""), true);
    addEventListener("mouseup", () => setTimeout(() => cur.removeAttribute("data-down"), 180), true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", draw);
  else draw();
};

async function tour(theme) {
  const SIZE = { width: 1280, height: 840 };
  const { context, page } = await open(theme, { ...SIZE, scale: 1 });
  await context.addInitScript(drawn);
  const frames = [];
  let filming = false;
  const cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    if (filming) {
      const file = join(tmp, `f${String(frames.length).padStart(5, "0")}.png`);
      writeFileSync(file, Buffer.from(data, "base64"));
      frames.push({ file, at: metadata.timestamp });
    }
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  /** Films `scene` alone: what happens between two scenes is waiting, and is left out. */
  const scenes = [];
  const film = async (scene) => {
    const from = frames.length;
    filming = true;
    await cdp.send("Page.startScreencast", { format: "png", maxWidth: SIZE.width, maxHeight: SIZE.height });
    await scene();
    await cdp.send("Page.stopScreencast");
    filming = false;
    scenes.push({ from, to: frames.length, end: Date.now() / 1000 });
  };
  const caption = (text) => page.evaluate((t) => {
    const cap = document.getElementById("__cap");
    cap.textContent = t ?? "";
    cap.toggleAttribute("data-on", Boolean(t));
  }, text);
  const hold = (ms) => page.waitForTimeout(ms);
  const glide = async (locator) => {
    const box = await locator.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
  };
  /** Clicks where the button is now, and fails if it is still offered: a tour whose click missed
   *  would show a panel that does not answer. */
  const press = async (locator) => {
    await glide(locator);
    await page.mouse.down();
    await page.mouse.up();
    await locator.waitFor({ state: "hidden", timeout: 8000 });
  };

  const cabinet = page.getByRole("region", { name: "Production lines" });
  await page.goto(`${BASE}/`);
  await cabinet.waitFor();
  await settled(page);
  await page.mouse.move(1010, 700);

  const plate = cabinet.getByRole("article", { name: /needs you first: Decision/ });
  const answer = plate.getByRole("button", { name: /^A · / });
  const merge = cabinet.getByRole("button", { name: "Merge", exact: true });
  await film(async () => {
    await caption("Every production line, live on one screen");
    await answer.waitFor({ timeout: 60_000 });
    await hold(900);
    await caption("One needs a decision, and brings the options");
    await plate.getByText(/Recommends/).waitFor({ timeout: 20_000 });
    await hold(1200);
    await glide(answer);
    await hold(1300);
    await press(answer);
    await caption("One click, and the line carries on");
    await hold(2800);
  });
  await caption(null);
  await page.mouse.move(1010, 700);
  await merge.waitFor({ timeout: 120_000 });
  await hold(900);
  await film(async () => {
    await caption("This one is done: the review sits beside Merge");
    await hold(1800);
    await glide(merge);
    await hold(1300);
    await press(merge);
    await caption("It lands as soon as CI is green");
    await hold(3200);
  });
  await context.close();

  // A frame lasts until the next one of its scene; a scene's last frame, until the scene ended.
  const list = [];
  for (const { from, to, end } of scenes) {
    for (let i = from; i < to; i++) {
      const until = i + 1 < to ? frames[i + 1].at : Math.max(end, frames[i].at + 0.5);
      list.push(`file '${frames[i].file.replaceAll("\\", "/")}'`, `duration ${Math.max(0.01, until - frames[i].at).toFixed(3)}`);
    }
  }
  list.push(`file '${frames.at(-1).file.replaceAll("\\", "/")}'`);
  const script = join(tmp, "frames.txt");
  writeFileSync(script, list.join("\n"));
  const graph = "fps=12,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle";
  ffmpeg(["-f", "concat", "-safe", "0", "-i", script, "-filter_complex", graph, "-loop", "0", join(OUT, `floor-${theme}.gif`)]);
  console.log(`floor-${theme}.gif: ${frames.length} frames`);
}

try {
  if (what === "tour") {
    await tour(only || "dark");
  } else {
    for (const theme of THEMES) {
      for (const [name, take] of Object.entries(STILLS)) if (name.includes(only)) await take(theme);
    }
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
