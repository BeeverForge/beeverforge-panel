// Where a job is on the production line. The stations and what each state means are the server's
// (`Words`); this only places a job on them. One definition, read by the floor grid, the job card
// and the log, so two surfaces never disagree about where a card is.
import type { EngineJob, JournalEvent } from "../api/types";
import type { Station, Words } from "../api/words";

/** ADR-0014: a single-agent project has no planner, so its line has no station for one. */
export const stationsFor = (words: Words, singleAgent: boolean) =>
  singleAgent ? words.stations.filter((s) => !s.twoStageOnly) : words.stations;

/** The station a state stands at, as an index into `stations`; -1 for one that names none. */
export function stationAt(words: Words, stations: Station[], state: string | null | undefined) {
  const key = words.states.get(state ?? "")?.station;
  return key ? stations.findIndex((s) => s.key === key) : -1;
}

export type Mode = "moving" | "held" | "stopped" | "shipped";

export interface Position {
  /** Index into the project's stations, or -1 before the first. */
  at: number;
  mode: Mode;
}

/** Where a job stands, from its engine row alone (no log needed). */
export function positionOf(words: Words, job: EngineJob, stations: Station[], lastKnown?: number): Position {
  const state = job.state ?? "";
  const held = Boolean(job.attention) || (job.action && job.action.kind !== "merge_wait") || job.wedged;
  // A decision parks in a state that names no station, and says which stage it was asked at.
  const key = words.states.get(state)?.station ?? words.states.get(job.action?.decision?.stage ?? "")?.station;
  const at = key ? stations.findIndex((s) => s.key === key) : (lastKnown ?? -1);
  if (job.status !== "running") {
    if (words.states.get(state)?.pastTheMerge) return { at: stations.length - 1, mode: "shipped" };
    return { at, mode: "stopped" };
  }
  if (state === "awaiting_your_merge") return { at, mode: "held" };
  return { at, mode: held ? "held" : "moving" };
}

/** How far the last run in a journal reached, what it spent and on which credential, from its
 *  lines. A run starts its strip again at the spec check, so a re-run never shows the earlier
 *  run's ticks. */
export function positionFromLog(words: Words, events: JournalEvent[], stations: Station[]): { at: number; cost: number; credential?: string } {
  let at = -1;
  let cost = 0;
  let credential: string | undefined;
  for (const e of events) {
    if (typeof e.data?.cost_usd === "number") cost += e.data.cost_usd;
    if (e.kind === "note" && e.data?.credential) {
      const c = e.data.credential;
      credential = `${c.index}/${c.total}${c.id ? ` (${c.id})` : ""}${c.rotated ? " ↻" : ""}`;
    }
    if (e.kind !== "state") continue;
    if (e.message === "spec_validation") at = -1;
    at = Math.max(at, stationAt(words, stations, e.message));
  }
  return { at, cost: Number(cost.toFixed(2)), credential };
}

/** What a state means, in the server's sentence. */
export const nowOf = (words: Words, state?: string | null) => (state ? (words.states.get(state)?.now ?? state.replaceAll("_", " ")) : "");

/** The colour of a run's state: it wants a person, it landed, it ended, or `otherwise`. */
export function toneOf<T extends "idle" | "run">(words: Words, state: string | null | undefined, otherwise: T): "alarm" | "ok" | "idle" | T {
  const word = words.states.get(state ?? "");
  if (words.attention.has(state ?? "")) return "alarm";
  if (word?.pastTheMerge) return "ok";
  return word?.ended ? "idle" : otherwise;
}
