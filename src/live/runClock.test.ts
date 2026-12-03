// BeeverForge/beeverforge-panel#65. A run begins at its spec check; a job that is resumed or run
// again keeps the start time of its workflow, so the clock is the latest spec check in the run's
// own log, and the job's start only when the log has none.
import { describe, expect, it } from "vitest";
import type { JournalEvent } from "../api/types";
import { runStartedAt } from "./runClock";

const state = (message: string, ts: string): JournalEvent => ({ kind: "state", message, ts });
const at = (iso: string) => new Date(iso).getTime();

describe("when the run on screen began", () => {
  it("is the latest spec check, not the first", () => {
    const events = [state("spec_validation", "2026-12-03T10:00:00Z"), state("reviewing", "2026-12-03T10:30:00Z"), state("spec_validation", "2026-12-03T11:00:00Z"), state("implementing", "2026-12-03T11:05:00Z")];
    expect(runStartedAt(events, "2026-12-03T09:00:00Z")).toBe(at("2026-12-03T11:00:00Z"));
  });

  it("is the job's start when its log has no spec check", () => {
    expect(runStartedAt([state("implementing", "2026-12-03T10:00:00Z")], "2026-12-03T09:00:00Z")).toBe(at("2026-12-03T09:00:00Z"));
    expect(runStartedAt(undefined, "2026-12-03T09:00:00Z")).toBe(at("2026-12-03T09:00:00Z"));
  });

  it("is only a state line: the words in a note or a log line are not a run starting", () => {
    const events: JournalEvent[] = [{ kind: "note", message: "spec_validation", ts: "2026-12-03T11:00:00Z" }];
    expect(runStartedAt(events, "2026-12-03T09:00:00Z")).toBe(at("2026-12-03T09:00:00Z"));
  });

  it("is unknown when nothing says", () => {
    expect(runStartedAt([], null)).toBeNull();
    expect(runStartedAt(undefined, undefined)).toBeNull();
    expect(runStartedAt([state("spec_validation", "not a time")], "also not")).toBeNull();
  });
});
