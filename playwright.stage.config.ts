import { defineConfig, devices } from "@playwright/test";

// The stage's browser suite (BeeverForge/beeverforge-panel#22): the panel in front of a real core, a
// real engine and a worker whose agent calls no model. Nothing here is simulated.
// `node scripts/ci-stage.mjs` starts the stage and the panel, then runs this.
//
// IN CHROMIUM, which is what CI installs. STAGE_BROWSER=firefox (or webkit) runs the specs it is given in
// that engine instead, where its build is installed (.github/workflows/by-hand.yml).
const DEVICES = { chromium: "Desktop Chrome", firefox: "Desktop Firefox", webkit: "Desktop Safari" } as const;
const device = devices[DEVICES[(process.env.STAGE_BROWSER ?? "chromium") as keyof typeof DEVICES]];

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
  projects: [{ name: "stage", use: { ...device, viewport: { width: 1440, height: 900 } } }],
});
