import { describe, expect, it } from "vitest";
import { changedJobs, mergeEngineFrame } from "./engine";
import { nowOf, positionFromLog, positionOf, stationsFor, toneOf } from "./pipeline";
import { WORDS } from "../testing/words";
import type { EngineJob, EngineRead, JournalEvent } from "../api/types";

const job = (over: Partial<EngineJob> = {}): EngineJob => ({
  workflow_id: "beeverforge-p-1",
  run_id: "r1",
  project: "p",
  issue: "1",
  status: "running",
  state: "implementing",
  action: null,
  ...over,
});

describe("an engine frame", () => {
  it("keeps what it omits", () => {
    const prev: EngineRead = { connected: true, intake: { schedule: "on" }, build: { agree: true }, jobs: [job()] };
    const merged = mergeEngineFrame(prev, { connected: true, jobs: [job({ state: "validating" })] });
    expect(merged.intake).toEqual({ schedule: "on" });
    expect(merged.build).toEqual({ agree: true });
    expect(merged.jobs?.[0]?.state).toBe("validating");
  });

  it("keeps the last list when the engine could not be read", () => {
    const prev: EngineRead = { connected: true, jobs: [job()] };
    const merged = mergeEngineFrame(prev, { connected: false, jobs: null });
    expect(merged.jobs).toHaveLength(1);
  });

  // The core's tests/test_a_frame_does_not_erase_what_it_omits.py (#14): an error is the frame's that
  // carried it. Kept, the first blip would stay on screen under an engine long since healthy.
  it("keeps no error the newest frame did not carry", () => {
    const blip = mergeEngineFrame({ connected: true, jobs: [job()] }, { connected: false, jobs: null, error: "connection refused" });
    expect(blip.error).toBe("connection refused");
    const back = mergeEngineFrame(blip, { connected: true, jobs: [], address: "1.2.3.4:7233" });
    expect(back.error).toBeUndefined();
    expect(back.jobs_unread).toBeNull();
  });

  it("names exactly the cards whose job changed", () => {
    const a = job();
    const b = job({ run_id: "r2", project: "q", issue: "7" });
    expect([...changedJobs([a, b], [a, { ...b, state: "reviewing" }])]).toEqual(["q#7"]);
    expect([...changedJobs([a], [a])]).toEqual([]);
  });
});

describe("where a job stands", () => {
  const single = stationsFor(WORDS, true);
  const two = stationsFor(WORDS, false);

  it("a single-agent line has no planner", () => {
    expect(single.map((s) => s.label)).not.toContain("Plan");
    expect(two.map((s) => s.label)).toContain("Plan");
  });

  it("reads the station from the engine row", () => {
    expect(positionOf(WORDS, job({ state: "validating" }), single)).toEqual({ at: 3, mode: "moving" });
    expect(positionOf(WORDS, job({ state: "repairing" }), single).at).toBe(3);
  });

  it("a merge gate holds at Merge, and a decision holds where it was asked", () => {
    const gate = job({ state: "awaiting_your_merge", action: { kind: "merge_wait", auto: false }, attention: true });
    expect(positionOf(WORDS, gate, single)).toEqual({ at: single.length - 1, mode: "held" });
    const asked = job({ state: "on_hold", attention: true, action: { kind: "decision", decision: { stage: "implementing" } } });
    expect(positionOf(WORDS, asked, single)).toEqual({ at: 2, mode: "held" });
  });

  it("an impediment with no station keeps the last one seen", () => {
    const held = job({ state: "on_hold", attention: true, action: { kind: "impediment" } });
    expect(positionOf(WORDS, held, single, 3)).toEqual({ at: 3, mode: "held" });
  });

  it("a closed run is shipped exactly when the server says its state is past the merge", () => {
    for (const [state, word] of WORDS.states) {
      expect(positionOf(WORDS, job({ status: "completed", state }), single).mode, state).toBe(word.pastTheMerge ? "shipped" : "stopped");
    }
  });

  it("a promotion step the panel never named stands at the merge station", () => {
    expect(positionOf(WORDS, job({ state: "staging_verifying" }), single).at).toBe(single.length - 1);
    expect(nowOf(WORDS, "staging_verifying")).toBe(WORDS.states.get("staging_verifying")!.now);
  });

  it("a state a newer core adds is shown as written and names no station", () => {
    expect(nowOf(WORDS, "warming_up")).toBe("warming up");
    expect(positionOf(WORDS, job({ state: "warming_up" }), single, 2).at).toBe(2);
  });

  it("a re-run starts its strip again at the spec check", () => {
    const log: JournalEvent[] = [
      { kind: "state", message: "spec_validation" },
      { kind: "state", message: "implementing" },
      { kind: "state", message: "reviewing" },
      { kind: "note", message: "cost", data: { cost_usd: 0.5 } },
      { kind: "state", message: "spec_validation" },
      { kind: "state", message: "preparing" },
    ];
    const p = positionFromLog(WORDS, log, single);
    expect(p.at).toBe(1);
    expect(p.cost).toBe(0.5);
  });
});

describe("a run's colour", () => {
  it("is read from what the server says of its state", () => {
    expect(toneOf(WORDS, "needs_refinement", "run")).toBe("alarm");
    expect(toneOf(WORDS, "merged", "run")).toBe("ok");
    expect(toneOf(WORDS, "done", "run")).toBe("ok");
    expect(toneOf(WORDS, "skipped", "run")).toBe("idle");
    expect(toneOf(WORDS, "implementing", "run")).toBe("run");
    expect(toneOf(WORDS, "implementing", "idle")).toBe("idle");
  });

  // The core's tests/test_a_hostile_value_stays_data.py (#14): an open pull request has not shipped,
  // so it is drawn as work still going, never in the colour of a merge.
  it("of an open pull request is not the colour of one merged", () => {
    expect(toneOf(WORDS, "pr_open", "run")).not.toBe(toneOf(WORDS, "merged", "run"));
    expect(toneOf(WORDS, "pr_open", "run")).toBe("run");
  });
});
