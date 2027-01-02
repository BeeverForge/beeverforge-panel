// One line per project: what the cabinet draws, assembled from the reads the server answers —
// the projects, the live jobs, each project's floor verdict, what needs a person, and the cockpit
// that says whether a line has a planner. Nothing here decides a verdict; it only places things.
// A line builds as many cards at once as its lane holds, so it carries every one of them (PANEL-21).
import { useQueries, useQuery } from "@tanstack/react-query";
import { q } from "../../api/queries";
import type { EngineJob, FloorVerdict, InboxItem, JournalEvent, ProjectRow } from "../../api/types";
import { useEngine, useFloor, useInbox, useProjects } from "../../live/useLiveQueries";
import { positionFromLog, positionOf, stationAt, stationsFor, type Position } from "../../live/pipeline";
import { useWords, type Station, type Words } from "../../api/words";
import { useJobLog } from "../../live/jobLog";
import { enteredAt } from "../answer/waiting";
import { engineReadOf, type LinkRead } from "../../ui/EngineLink";

/** A card a line is building: its job, and what it asks of a person. */
export interface LineCard {
  job: EngineJob;
  need: InboxItem | undefined;
  /** The oldest ask on the floor — the one the server's sentence names — is the reversed plate. */
  first: boolean;
}

export interface Line {
  name: string;
  row: ProjectRow;
  /** False once the newest read of the project list failed: `row` is then the last one read, and
   *  whether pickup is on is not known. */
  pickupKnown: boolean;
  verdict: FloorVerdict | undefined;
  stations: Station[];
  singleAgent: boolean;
  /** Every card the line is building, the one that started first first; none on an idle line. */
  cards: LineCard[];
  /** The engine's UI for this line's workflows (the cockpit's link), and why not when there is none. */
  engineUrl: string | undefined;
  engineHint: string | undefined;
  /** How the cockpit's read stands: until it answers, neither of the two above is known. */
  engineRead: LinkRead;
  /** The same for one run: its own link is on the job; the reason is the engine frame's. */
  runHint: string | undefined;
}

/** One row of the cabinet: a line, and the card the row carries (none on an idle line). A line
 *  building several cards gives each a row of its own; the first carries the line's name. */
export interface Track extends Line {
  job: EngineJob | undefined;
  need: InboxItem | undefined;
  first: boolean;
  /** Which of the line's cards this row carries: 0 on the row with the line's name. */
  at: number;
}

/** The cards a line is building: its running jobs, the one that started first first. The engine's
 *  order is not kept, so a card stays on its row while the others come and go. */
export function cardsOn(jobs: EngineJob[], project: string): EngineJob[] {
  const started = (j: EngineJob) => Date.parse(j.start_time ?? "") || 0;
  return jobs.filter((j) => j.status === "running" && j.project === project).sort((a, b) => started(a) - started(b));
}

/** What a line says of itself while the floor cannot be read: not the verdict it had, not "reading". */
const UNREAD: FloorVerdict = { word: "Unknown", short: "Unknown", level: "unknown", cause: "unread", clause: "the floor could not be read just now", cmd: "" };
const DECLINED: FloorVerdict = { word: "Refused", short: "Refused", level: "warn", cause: "session_refused", clause: "this session may not read the floor", cmd: "" };
const isDeclined = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
};

/** A live run's log for a card on screen: streamed while few runs are live, read on change past
 *  that, so the page never holds more connections than a browser allows one origin. */
export function useLineLog(project: string, issue: string | undefined, stream: boolean) {
  const live = useJobLog(project, issue ?? "", stream && Boolean(issue));
  const read = useQuery({ ...q.jobEvents(project, issue ?? ""), enabled: !stream && Boolean(issue), refetchInterval: 8000 });
  return stream ? live.events : (read.data ?? []);
}

export function placeOf(words: Words, job: EngineJob | undefined, stations: Station[], events: JournalEvent[]): Position | undefined {
  if (!job) return undefined;
  const fromLog = events.length ? positionFromLog(words, events, stations) : undefined;
  return positionOf(words, job, stations, fromLog?.at);
}

/** The time each station of the current run took, from its `state` lines; the last one runs on.
 *  A run held at a station by a state that names none (a decision parks as `on_hold`) is timed
 *  at `here` from the moment it entered that state.
 *
 *  The engine can place the card past the newest line. At Merge it always does: the core writes no
 *  line for that gate, and `pr_open` is the one that hands the card to it. So that line ends PR and
 *  begins Merge, as it begins the wait the gate shows (`waitedFrom`). Anywhere else the line that says
 *  so has not been read yet, and neither station is given a time: a station left with `to: null`
 *  that is not the card's own has none (#463). */
export function stationTimes(words: Words, events: JournalEvent[] | undefined, stations: Station[], here?: number) {
  const out = new Map<number, { from: number; to: number | null }>();
  if (!events?.length) return out;
  let start = 0;
  events.forEach((e, i) => {
    if (e.kind === "state" && e.message === "spec_validation") start = i;
  });
  const states = events.slice(start).filter((e) => e.kind === "state" && e.ts);
  states.forEach((e, i) => {
    const idx = stationAt(words, stations, e.message);
    if (idx < 0) return;
    const from = new Date(e.ts!).getTime();
    const next = states[i + 1];
    const to = next?.ts ? new Date(next.ts).getTime() : null;
    const prev = out.get(idx);
    out.set(idx, { from: prev?.from ?? from, to });
  });
  if (here === undefined || here < 0) return out;
  const entered = enteredAt(events);
  if (!entered) return out;
  const last = stationAt(words, stations, states.at(-1)?.message);
  if (last >= 0 && last < here) {
    // Merge is the line's last station, and PR the one before it.
    if (here !== stations.length - 1 || last !== here - 1) return out;
    out.set(last, { from: entered, to: entered });
    out.set(here, { from: entered, to: null });
  } else if (!out.has(here)) out.set(here, { from: entered, to: null });
  return out;
}

export function useLines() {
  const words = useWords();
  const projects = useProjects();
  const engine = useEngine();
  const floor = useFloor();
  const inbox = useInbox();

  const names = (projects.data ?? []).map((p) => p.name ?? "").filter(Boolean);
  const cockpits = useQueries({ queries: names.map((n) => ({ ...q.cockpit(n) })) });

  const jobs = engine.data?.jobs ?? [];
  const head = inbox.data?.find((it) => it.kind !== "rate_limit");

  const lines: Line[] = names.map((name, i) => {
    const row = projects.data!.find((p) => p.name === name)!;
    const singleAgent = cockpits[i]?.data?.single_agent ?? true;
    const stations = stationsFor(words, singleAgent);
    const cards = cardsOn(jobs, name).map((job) => {
      const need = inbox.data?.find((it) => it.project === name && it.issue === job.issue);
      return { job, need, first: Boolean(need && head && need === head) };
    });
    return {
      name,
      row,
      pickupKnown: !projects.isError,
      // The newest read of the floor failed: no line keeps the verdict it was given before. A
      // refusal says so, since it is not the same as a floor that could not be reached.
      verdict: floor.isError ? (isDeclined(floor.error) ? DECLINED : UNREAD) : floor.data?.per_project?.[name],
      stations,
      singleAgent,
      cards,
      engineUrl: cockpits[i]?.data?.links?.temporal || undefined,
      engineHint: cockpits[i]?.data?.engine_ui_hint || undefined,
      engineRead: engineReadOf(cockpits[i]),
      runHint: engine.data?.ui_hint || undefined,
    };
  });

  return {
    lines,
    loading: projects.isPending,
    projectsError: projects.error,
    engine,
    floor,
    inbox,
  };
}

/** Finished runs, newest first: the engine's, then runs only the journals still remember. */
export function useShipped(limit = 6, project?: string) {
  const engine = useEngine();
  const journal = useQuery({ ...q.journal(), staleTime: 15_000 });
  const fromEngine = (engine.data?.jobs ?? []).filter((j) => j.status !== "running" && (!project || j.project === project));
  // Every card the engine still lists — live or finished — is the engine's to describe.
  const seen = new Set((engine.data?.jobs ?? []).map((j) => `${j.project}#${j.issue}`));
  const forgotten = (journal.data ?? [])
    .filter((j) => (!project || j.project === project) && !seen.has(`${j.project}#${j.issue}`))
    .map((j) => ({ project: j.project, issue: j.issue, state: j.state, close_time: j.updated, cost_usd: j.cost_usd, forgotten: true as const }));
  const all = [...fromEngine.map((j) => ({ ...j, forgotten: false as const })), ...forgotten].sort((a, b) =>
    String(b.close_time ?? "").localeCompare(String(a.close_time ?? "")),
  );
  const costs = new Map((journal.data ?? []).map((j) => [`${j.project}#${j.issue}`, j.cost_usd]));
  return { runs: all.slice(0, limit), total: all.length, costs, loading: engine.isPending, journalUnread: Boolean(journal.error) };
}
