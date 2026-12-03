// When the run on screen began. A run begins at its spec check (`spec_validation`); a job that is
// resumed, or run again after a skip, keeps the start time of its workflow, so a two-minute re-run
// read as "1h46m" (#65). The latest spec check in the run's own log is where it started over.
import type { JournalEvent } from "../api/types";

export function runStartedAt(events: JournalEvent[] | undefined, jobStart: string | null | undefined): number | null {
  for (let i = (events?.length ?? 0) - 1; i >= 0; i--) {
    const e = events![i]!;
    if (e.kind === "state" && e.message === "spec_validation" && e.ts) {
      const at = new Date(e.ts).getTime();
      if (Number.isFinite(at)) return at;
    }
  }
  const first = jobStart ? new Date(jobStart).getTime() : NaN;
  return Number.isFinite(first) ? first : null;
}
