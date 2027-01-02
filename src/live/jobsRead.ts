// Whether the list of jobs on screen is the engine's latest answer, the last one it gave while the
// newest read failed, or one nobody ever read. A floor drawn over a list it could not read says
// "nothing is running" about a floor a job may hold (#64, from #298 in the core), so every page
// that draws or acts on the jobs asks this first.
import type { UseQueryResult } from "@tanstack/react-query";
import type { EngineJob, EngineRead } from "../api/types";
import { useEngine } from "./useLiveQueries";

export type JobsState =
  /** The first read has not answered yet. */
  | "reading"
  /** The list is what the engine said at its latest answer. */
  | "current"
  /** The newest read could not read the list: this is the last one it gave, and it may have changed. */
  | "kept"
  /** No list was ever read. */
  | "never";

export interface JobsRead {
  state: JobsState;
  jobs: EngineJob[];
  /** When the list was read (ms epoch); null when none was. */
  at: number | null;
  /** Why the newest read could not read it; "" when it did. */
  why: string;
  /** The read was declined: this session may not read the floor, and the server said so. */
  refused: boolean;
}

const NONE: EngineJob[] = [];

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "the engine did not answer");
const declined = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
};

export function jobsReadOf(engine: Pick<UseQueryResult<EngineRead>, "data" | "error" | "isPending" | "dataUpdatedAt">): JobsRead {
  const { data, error } = engine;
  const refused = declined(error);
  if (!data) {
    if (engine.isPending && !error) return { state: "reading", jobs: NONE, at: null, why: "", refused };
    return { state: "never", jobs: NONE, at: null, why: said(error), refused };
  }
  const list = Array.isArray(data.jobs) ? data.jobs : null;
  // A read that failed after a good one leaves the good one in place: it is the newest read that failed.
  const why = error ? said(error) : (data.jobs_unread ?? "");
  if (!list) return { state: "never", jobs: NONE, at: null, why: why || "the engine sent no job list", refused };
  const at = data.jobs_read_at ?? (engine.dataUpdatedAt || null);
  return { state: why ? "kept" : "current", jobs: list, at, why, refused };
}

/** A list nobody asked for: drawn like one still being read, so nothing is said about it either way. */
const NOT_ASKED: JobsRead = { state: "reading", jobs: NONE, at: null, why: "", refused: false };

/** Not `enabled` (a credential the floor is not asked for, #247), nothing is asked, and a list kept
 *  from before the credential changed is not shown as this one's. */
export function useJobsRead(enabled = true): JobsRead {
  const read = jobsReadOf(useEngine(enabled));
  return enabled ? read : NOT_ASKED;
}

/** What a run's row says of its workflow id: the id, or why there is none to show. Only the engine
 *  holds it (the journal on disk does not), so a run the engine no longer lists has none, and one
 *  asked about before the engine has answered is not yet known, which is not the same. */
export function workflowNote(id: string | null | undefined, state: JobsState): string {
  if (id) return `workflow ${id}`;
  return state === "reading" ? "reading the workflow id…" : "workflow id not known";
}

/** A job holds a place on its line while it runs and while it waits on a person. A line holds as many
 *  as its lane: one card at a time unless the project or the deployment says more. */
export const holdsLine = (job: EngineJob, project: string) => job.project === project && (job.status === "running" || Boolean(job.need));

/** A scan reads a line's queue to start its next card, so it is offered only where it could start
 *  something: over a job list the engine answered (an unknown floor is not an idle one), to a
 *  session that may read the floor, on a line whose lane has room. `lane` is how many cards the line
 *  builds at once, as the server said it; where it said none, only a line no job holds is sure to
 *  have room, since a lane is never smaller than one. */
export function scanOffered(read: JobsRead, project: string, refused = false, lane?: number | null): boolean {
  const room = typeof lane === "number" && Number.isInteger(lane) && lane >= 1 ? lane : 1;
  return read.state === "current" && !read.refused && !refused && read.jobs.filter((j) => holdsLine(j, project)).length < room;
}
