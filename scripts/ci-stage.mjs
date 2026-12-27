// Run the stage's browser suite (BeeverForge/beeverforge-panel#22): the panel in front of a real core,
// a real engine and a worker whose agent calls no model (scripts/stage.bash), with nothing
// simulated. Linux only: the stage is, as the image is.
//
// PANEL_IMAGE=<tag> serves the panel from that image, so the suite meets the panel as a deployment
// serves it; without it the production build is served by Vite's preview. The
// stage is started from an empty environment and stopped when this ends, whatever the verdict.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

if (process.platform !== "linux") {
  console.error("the stage runs on Linux (on Windows, inside WSL, where this is run too)");
  process.exit(2);
}

const node = process.execPath;
const image = process.env.PANEL_IMAGE;
const apiPort = process.env.STAGE_API_PORT ?? "18787";
const stageApi = `http://127.0.0.1:${apiPort}`;
// The image listens on 8080 of the host's network; Vite's preview is given a port of its own, none
// that the panel's other runs use.
const panelPort = image ? 8080 : Number(process.env.STAGE_PANEL_PORT ?? 14173);
const panelUrl = `http://127.0.0.1:${panelPort}`;
const container = `panel-stage-${process.pid}`;
const children = [];

/** The variables a command of the stage's is given: the stage refuses any other of the
 *  deployment's, the engine's, a forge's or a model provider's (scripts/stage.bash). */
const clean = { PATH: process.env.PATH, HOME: process.env.HOME };
for (const name of ["TMPDIR", "STAGE_DIR", "STAGE_API_PORT", "STAGE_VIEWER_PORT", "STAGE_ENGINE_PORT", "STAGE_UI_PORT", "STAGE_PYTHON", "STAGE_CORE_REF", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "SSL_CERT_FILE"]) {
  if (process.env[name]) clean[name] = process.env[name];
}

function stage(verb) {
  return spawnSync("env", ["-i", ...Object.entries(clean).map(([k, v]) => `${k}=${v}`), "bash", "scripts/stage.bash", verb], { stdio: "inherit" });
}

async function ready(label, url, child) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) throw new Error(`${label} exited before it was ready`);
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return;
    } catch {
      // Still starting.
    }
    await delay(500);
  }
  throw new Error(`${label} did not answer at ${url} within 90 seconds`);
}

function start(label, bin, args, env = process.env) {
  const child = spawn(bin, args, { env, stdio: "inherit" });
  child.on("error", (error) => console.error(`${label}: ${error.message}`));
  children.push(child);
  return child;
}

// `down` only for a stage this run brought up: one that was already running is somebody's, and
// `up` refuses it without touching it.
let brought = false;
try {
  const up = stage("up");
  if (up.status !== 0) throw new Error(`the stage did not come up (stage.bash exited with ${up.status})`);
  brought = true;
  // The harness's own unit tests, before anything depends on it.
  const unit = stage("unit");
  if (unit.status !== 0) throw new Error(`the scripted harness's unit tests failed (stage.bash exited with ${unit.status})`);
  const panel = image
    ? start("panel image", "docker", ["run", "--rm", "--name", container, "--network", "host", "-e", `BEEVERFORGE_CORE_URL=${stageApi}`, image])
    : start("production panel", node, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(panelPort), "--strictPort"], {
        ...process.env,
        PANEL_API: stageApi,
      });
  // Through the panel to the core: the page alone would answer before the core could be reached.
  await ready(image ? "panel image" : "production panel", `${panelUrl}/api/v1/projects`, panel);
  const test = start("Playwright", node, ["node_modules/@playwright/test/cli.js", "test", "--config", "playwright.stage.config.ts", ...process.argv.slice(2)], {
    ...process.env,
    PANEL_URL: panelUrl,
  });
  const code = await new Promise((resolve, reject) => {
    test.once("error", reject);
    test.once("exit", resolve);
  });
  if (code !== 0) throw new Error(`Playwright exited with ${code}`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  // The stage's own log goes where CI keeps a failed run's artifacts, before `down` deletes it.
  const log = join(clean.STAGE_DIR ?? join(clean.TMPDIR ?? "/tmp", "panel-stage"), "up.log");
  if (brought && existsSync(log)) {
    mkdirSync("test-results", { recursive: true });
    copyFileSync(log, "test-results/stage-up.log");
  }
  if (image) spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  for (const child of children.reverse()) {
    if (child.exitCode === null) child.kill();
  }
  if (brought) stage("down");
}
