// BeeverForge/beeverforge-panel#464. A floor with one card held at the merge gate and nothing running
// asks about two requests a minute. Only a real core shows it: every 10 s its engine stream sends a
// frame in which nothing but the poller's clocks moved, and the simulator's clocks never move at
// rest. Each such frame asked four reads again, 25 requests a minute, with every stream live.
import { expect } from "@playwright/test";
import { askOf, test } from "./stage";

const WATCHED_MS = 120_000;
/** What a frame that says something new asks: the floor's sentence, what needs you, the runs, the
 *  narration, and the budget when its minute has passed. */
const ASKED_BY_NEWS = 5;
interface Watched {
  engineFrames: number;
  firstTicks: number;
}

test("a floor at rest asks about two requests a minute, though the engine's frames keep coming", async ({ page, stage }) => {
  test.setTimeout(330_000);
  const card = await stage({ project: "stage", title: `At rest ${Date.now()}`, outcome: "delivers" });
  await expect.poll(async () => card.state(), { timeout: 90_000 }).toBe("awaiting_your_merge");

  // The frames are counted at the browser's own door: a stream that sent none would prove nothing.
  // A SCHEDULE'S FIRST TICK IS NEWS, once in its life: the poller goes from never fired to live, and
  // the page asks everything again. This stage is minutes old, its poller fires on the clock's every
  // third minute, and whether the first one falls inside the watch is chance, so it is counted.
  await page.addInitScript(() => {
    const seen = window as unknown as Watched;
    seen.engineFrames = 0;
    seen.firstTicks = 0;
    let known: number | undefined;
    const hear = (data: string) => {
      seen.engineFrames += 1;
      type Schedule = { fired_at?: string | null } | null | undefined;
      const { intake } = JSON.parse(data) as { intake?: Schedule & { watchers?: Record<string, Schedule> } };
      if (!intake) return;
      const fired = [intake, ...Object.values(intake.watchers ?? {})].filter((schedule) => schedule?.fired_at).length;
      if (known !== undefined && fired > known) seen.firstTicks += 1;
      known = fired;
    };
    window.EventSource = class extends EventSource {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        if (String(url).includes("/api/temporal/stream")) this.addEventListener("message", (event) => hear(String(event.data)));
      }
    };
  });
  const watched = () =>
    page.evaluate(() => {
      const { engineFrames, firstTicks } = window as unknown as Watched;
      return { engineFrames, firstTicks };
    });
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && request.resourceType() !== "eventsource") asked.push(pathname);
  });

  await page.goto("/");
  await expect(askOf(page, card)).toBeVisible();
  // The page's opening, and what the core still writes about a card that has just reached its gate.
  await page.waitForTimeout(20_000);
  const before = await watched();
  asked.length = 0;
  await page.waitForTimeout(WATCHED_MS);
  const [after, requests] = [await watched(), [...asked]];
  const heard = after.engineFrames - before.engineFrames;
  const firstTicks = after.firstTicks - before.firstTicks;

  expect(heard, "the engine's stream sent no frame, so this counted nothing").toBeGreaterThanOrEqual(6);
  console.log(`at rest for ${WATCHED_MS / 1000} s: ${heard} engine frames, ${firstTicks} with a schedule's first tick, ${requests.length} requests: ${requests.join(" ")}`);
  // Two a minute, and one more for a clock whose turn falls on both edges of the watch.
  expect(requests.length, requests.join("\n")).toBeLessThanOrEqual((WATCHED_MS / 60_000) * 2 + 1 + firstTicks * ASKED_BY_NEWS);
});
