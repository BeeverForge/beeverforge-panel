import { defineConfig, devices } from "@playwright/test";

// The stage's browser suite (BeeverForge/beeverforge-panel#22): the panel in front of a real core, a
// real engine and a worker whose agent calls no model. Nothing here is simulated, so the specs of
// e2e/stage/ never run under the default configuration (it ignores them) and the simulator's specs
// never run here. `node scripts/ci-stage.mjs` starts the stage and the panel, then runs this.
export default defineConfig({
  testDir: "e2e/stage",
  // A job crosses seven stations and an engine's timers; a spec waits for them in its own polls.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  // One lane holds one card at the merge gate, so specs settle their card before the next starts.
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.PANEL_URL ?? "http://127.0.0.1:8080",
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: "stage", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
