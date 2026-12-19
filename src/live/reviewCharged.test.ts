// BeeverForge/beeverforge-panel#372, held for #15. The core's tests/test_the_review_is_charged_on_every_surface.py:
// the live cost is the sum of every event's `cost_usd`, whatever its kind: the review is often the
// dearer model, and a counter that only heard a `note` would say the ticket cost less than it did.
import { describe, expect, it } from "vitest";
import { positionFromLog, stationsFor } from "./pipeline";
import { WORDS } from "../testing/words";
import type { JournalEvent } from "../api/types";

const at = (kind: string, message: string, cost?: number): JournalEvent => ({ ts: "2026-12-03T09:00:00Z", kind, message, data: cost === undefined ? {} : { cost_usd: cost } }) as JournalEvent;

describe("the live cost of a run", () => {
  const stations = stationsFor(WORDS, true);

  it("counts a priced review event with the executor's note", () => {
    const log = [at("note", "executor finished", 0.01), at("review", "approved", 0.25)];
    expect(positionFromLog(WORDS, log, stations).cost).toBe(0.26);
  });

  it("counts the review whatever else the log holds, and a review with no price adds nothing", () => {
    const log = [at("state", "validating"), at("review", "rejected", 0.25), at("review", "approved", 0.25), at("review", "approved")];
    expect(positionFromLog(WORDS, log, stations).cost).toBe(0.5);
  });
});
