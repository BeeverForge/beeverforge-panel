// Run the browser suite against the real core's API and the factory simulator. The rig
// installs the core at contract/core-ref. On Windows rig.mjs runs the core in WSL;
// Node, Vite and Chromium run natively on Windows.
//
// PANEL_IMAGE=<tag> serves the panel from that image instead of Vite's preview, with the simulator
// as its core, so the suite meets the panel as a deployment serves it.
import { spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const node = process.execPath;
const children = [];
const image = process.env.PANEL_IMAGE;
// On Linux the container shares the runner's network, so the image's own port is the one answering.
const shared = process.platform === "linux";
const imagePort = shared ? 8080 : Number(process.env.PANEL_IMAGE_PORT ?? 8080);
const container = `panel-e2e-${process.pid}`;
// Only the failing CI path needs the temporary request-boundary diagnostics (panel#344).
const trace = process.platform === "win32" && process.env.CI ? { PANEL_TRACE_WHOAMI: "1" } : {};
const env = { ...process.env, ...trace, PANEL_URL: `http://127.0.0.1:${image ? imagePort : 4173}` };
// The preview's own record of it comes from a configuration beside the panel's, not from the
// panel's, which the image builds (panel#344).
const traced = env.PANEL_TRACE_WHOAMI === "1" ? ["--config", "scripts/whoami-trace.vite.config.ts"] : [];
const rigUrl = env.PANEL_TARGET ?? "http://127.0.0.1:8788";
const simulatorUrl = env.SIM_URL ?? "http://127.0.0.1:8790";

function start(label, args, bin = node) {
  const child = spawn(bin, args, { env, stdio: "inherit" });
  child.on("error", (error) => console.error(`${label}: ${error.message}`));
  children.push(child);
  return child;
}

async function run(label, args) {
  const child = start(label, args);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (status) => resolve(status));
  });
  if (code !== 0) throw new Error(`${label} exited with ${code}`);
}

async function ready(label, url, child) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`${label} exited before it was ready`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
    } catch {
      // The process is still starting.
    }
    await delay(500);
  }
  throw new Error(`${label} did not answer at ${url} within 90 seconds`);
}

/** The panel's image in front of the simulator, as it stands in front of a core. */
function imageArgs() {
  const core = new URL(simulatorUrl);
  // The simulator listens on this machine's loopback: Linux shares it, Docker Desktop names it.
  const where = shared
    ? ["--network", "host", "-e", `BEEVERFORGE_CORE_URL=${core.origin}`]
    : ["-p", `127.0.0.1:${imagePort}:8080`, "-e", `BEEVERFORGE_CORE_URL=http://host.docker.internal:${core.port}`];
  return ["run", "--rm", "--name", container, ...where, image];
}

try {
  await run("install the rig", ["scripts/rig.mjs", "install"]);
  const rig = start("rig", ["scripts/rig.mjs", "serve"]);
  await ready("rig", `${rigUrl}/api/v1/projects`, rig);
  await run("seed the rig", ["node_modules/tsx/dist/cli.mjs", "scripts/seed.ts"]);
  const simulator = start("simulator", ["node_modules/tsx/dist/cli.mjs", "sim/server.ts"]);
  await ready("simulator", `${simulatorUrl}/__sim`, simulator);
  const panel = image
    ? start("panel image", imageArgs(), "docker")
    : start("production panel", ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--strictPort", ...traced]);
  // Through the panel to its core: the page alone would answer before the core could be reached.
  await ready(image ? "panel image" : "production panel", `${env.PANEL_URL}/api/v1/projects`, panel);
  // Any argument this script was given goes to `playwright test`: specs, a reporter, a filter.
  // Every spec has moved to e2e/stage/ (#22), and Playwright fails a suite with no test. An empty one
  // passes until the suite goes with the simulator (#21); with a spec in e2e/, a run that matches none fails.
  const empty = !readdirSync("e2e").some((file) => file.endsWith(".spec.ts"));
  if (empty) console.log("No spec is left on the simulator: this run starts everything and tests nothing.");
  await run("Playwright", ["node_modules/@playwright/test/cli.js", "test", ...(empty ? ["--pass-with-no-tests"] : []), ...process.argv.slice(2)]);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  // Stopping the `docker run` client does not stop its container everywhere.
  if (image) spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  for (const child of children.reverse()) {
    if (child.exitCode === null) child.kill();
  }
}
