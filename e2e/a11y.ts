import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

async function measure(page: Page, all = false) {
  const result = await new AxeBuilder({ page }).analyze();
  return result.violations
    .filter((v) => all || v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} (${(n.failureSummary ?? "").split("\n").slice(1, 2).join("").trim()})`).join(" | ")}`);
}

/** Serious and critical violations, each with the elements it found — so a failure names them.
 *  Measured on a settled page (`settle`, below). A card's text also fades in as the factory writes
 *  it, and a colour measured halfway through the fade is not the colour on screen a moment later:
 *  a finding is therefore measured again once the animation has settled, and only one that is
 *  still there counts. */
export const seriousViolations = (page: Page) => settled(page, false);

/** Every violation, whatever its weight, and axe's best practices with them: one `main`, no content outside
 *  a landmark, headings in order (#318). */
export const violations = (page: Page) => settled(page, true);

async function settled(page: Page, all: boolean) {
  await settle(page);
  const first = await measure(page, all);
  if (!first.length) return first;
  await page.waitForTimeout(900);
  return measure(page, all);
}

/** Waits until nothing on the page is moving: every animation and transition that ends has ended.
 *  A dialog's scrim and body fade in over 220ms (DESIGN.md), and axe composes a colour from what is
 *  painted at that instant: halfway through the fade the dialog's text, and the rows the scrim
 *  covers, read as low contrast (#453). An animation that never ends (the working pip's pulse) is
 *  left running; it moves no text. A page under load can start an animation late, so the wait looks
 *  again until a pass finds nothing running. */
async function settle(page: Page) {
  for (let pass = 0; pass < 5; pass++) {
    const waited = await page.evaluate(async () => {
      // Only those running or about to start: a paused animation's `finished` never resolves, so
      // waiting on it would hang until the test times out.
      const ends = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity && (a.playState === "running" || a.pending));
      await Promise.allSettled(ends.map((a) => a.finished));
      return ends.length;
    });
    if (!waited) return;
  }
}
