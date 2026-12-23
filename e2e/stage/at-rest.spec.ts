// BeeverForge/beeverforge-panel#464. A floor with one card held at the merge gate and nothing running
// asks about two requests a minute. Only a real core shows it: every 10 s its engine stream sends a
// frame in which nothing but the poller's clocks moved, and the simulator's clocks never move at
// rest. Each such frame asked four reads again, 25 requests a minute, with every stream live.
import { expect } from "@playwright/test";
import { askOf, test } from "./stage";

const WATCHED_MS = 120_000;

test("a floor at rest asks about two requests a minute, though the engine's frames keep coming", async ({ page, stage }) => {
  test.setTimeout(330_000);
  const card = await stage({ project: "stage", title: `At rest ${Date.now()}`, outcome: "delivers" });
  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");

  // The frames are counted at the browser's own door: a stream that sent none would prove nothing.
  await page.addInitScript(() => {
    const seen = window as unknown as { engineFrames: number };
    seen.engineFrames = 0;
    window.EventSource = class extends EventSource {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        if (String(url).includes("/api/temporal/stream")) this.addEventListener("message", () => void (seen.engineFrames += 1));
      }
    };
  });
  const frames = () => page.evaluate(() => (window as unknown as { engineFrames: number }).engineFrames);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && request.resourceType() !== "eventsource") asked.push(pathname);
  });

  await page.goto("/");
  await expect(askOf(page, card)).toBeVisible();
  // The page's opening, and what the core still writes about a card that has just reached its gate.
  await page.waitForTimeout(20_000);
  const before = await frames();
  asked.length = 0;
  await page.waitForTimeout(WATCHED_MS);
  const [heard, requests] = [(await frames()) - before, [...asked]];

  expect(heard, "the engine's stream sent no frame, so this counted nothing").toBeGreaterThanOrEqual(6);
  console.log(`at rest for ${WATCHED_MS / 1000} s: ${heard} engine frames, ${requests.length} requests: ${requests.join(" ")}`);
  // Two a minute, and one more for a clock whose turn falls on both edges of the watch.
  expect(requests.length, requests.join("\n")).toBeLessThanOrEqual((WATCHED_MS / 60_000) * 2 + 1);
});
