// What the page keeps of the engine across frames and reads (`/api/temporal/stream` and
// `/api/v1/temporal/jobs` say the same thing in the same shape). Kept apart from the stream so the
// read the query client makes can merge the same way a frame does, without either importing the
// other.
import type { EngineJob, EngineRead } from "../api/types";

/** A frame that omits a key keeps the last one. A frame that could not read the jobs (`jobs: null`)
 *  keeps the list the engine last gave, and says so: `jobs_read_at` is when that list was read and
 *  `jobs_unread` why the latest frame could not read it, both this page's and never the server's.
 *  A list a frame did read replaces the old one whole, `[]` included, so finished work leaves.
 *  An answer that is no frame at all (`null`, a string, a number: a proxy's, or a misbehaving
 *  server's) is read as one that said nothing, so it keeps what was there and marks the list. */
export function mergeEngineFrame(prev: EngineRead | undefined, answer: EngineRead, now = Date.now()): EngineRead {
  const frame: EngineRead = answer && typeof answer === "object" && !Array.isArray(answer) ? answer : {};
  const kept = prev ?? {};
  const merged: EngineRead = {
    ...frame,
    intake: frame.intake ?? kept.intake,
    build: frame.build ?? kept.build,
    address: frame.address ?? kept.address,
    ui_base: frame.ui_base ?? kept.ui_base,
  };
  if (Array.isArray(frame.jobs)) return { ...merged, jobs: frame.jobs, jobs_read_at: now, jobs_unread: null };
  return {
    ...merged,
    jobs: kept.jobs ?? null,
    jobs_read_at: kept.jobs_read_at ?? null,
    jobs_unread: frame.error || "the engine sent no job list",
  };
}

/** What a schedule says of its own clock. The core computes these again every 10 s (`view.intake`,
 *  `_STREAM_SLOW_S`), so they differ on every frame of a floor where nothing happens. */
const SCHEDULE_CLOCK = new Set(["fired_ago_s", "next_in_s", "created_ago_s", "switched_ago_s", "fired_at", "next_at", "num_actions", "running_now"]);

/** What a frame says, but for the time that passed: two frames that say the same differ at most in
 *  the clocks of the schedules, the poller's and each one under `watchers`. Whether a clock is known
 *  at all still counts, and so does every field this page does not know: only a clock is left out. */
export function saidBy(frame: EngineRead): string {
  const intake = JSON.stringify(frame?.intake ?? null, (key, value: unknown) => (SCHEDULE_CLOCK.has(key) && value !== null ? "known" : value));
  return JSON.stringify([{ ...frame, intake: null }, intake]);
}

const jobKey = (j: EngineJob) => `${j.project}#${j.issue}`;
const jobSig = (j: EngineJob) =>
  JSON.stringify([j.run_id, j.status, j.state, j.action ?? null, j.deploy ?? null, j.wedged ?? false]);

/** The cards whose job changed between two frames. */
export function changedJobs(prev: EngineJob[] | null | undefined, next: EngineJob[] | null | undefined) {
  const before = new Map((prev ?? []).map((j) => [`${j.run_id}`, jobSig(j)]));
  const out = new Set<string>();
  for (const j of next ?? []) if (before.get(`${j.run_id}`) !== jobSig(j)) out.add(jobKey(j));
  return out;
}
