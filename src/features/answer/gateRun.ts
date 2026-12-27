// What became of an answer given at a merge gate: that it is under way, and what it ended with. The
// server says only that it took the answer ("merging the PR now", "asked for a fresh review"); the end
// is in the job's next states, minutes later and often on another page, and nothing said it (#466).
// Nothing here is asked on a clock: the engine's frames, which every page already gets, say when to look.
import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { keys, q } from "../../api/queries";
import type { EngineJob, EngineRead, InboxItem, ReviewVerdict } from "../../api/types";
import type { Words } from "../../api/words";
import { toast } from "../../ui/toast";
import { jobKey } from "./pending";

export interface GateRun {
  answer: string;
  /** The run it was given to: another run of the same card owes it nothing. */
  runId: string | null;
  phase: "running" | "ended" | "refused";
  /** What it ended with, or the server's sentence for refusing it. */
  said: string;
  tone: "ok" | "warn";
  /** When it began, and once it ended when that was (ms). */
  at: number;
}

interface GateRuns {
  byJob: Record<string, GateRun>;
  put: (key: string, run: GateRun) => void;
}

export const useGateRuns = create<GateRuns>((set) => ({
  byJob: {},
  put: (key, run) => set((st) => ({ byJob: { ...st.byJob, [key]: run } })),
}));

/** The answer last given on this run of the card from this browser, if any. */
export function useGateRun(project: string, issue: string, job: EngineJob | undefined): GateRun | undefined {
  const run = useGateRuns((st) => st.byJob[jobKey(project, issue)]);
  return run && (!job?.run_id || !run.runId || run.runId === job.run_id) ? run : undefined;
}

/** How long an answer may go unseen before the gate is looked at once: the stream looks every two
 *  seconds and says only what changed, so a reading shorter than that, or a refusal in the words of the
 *  one before, leaves the job as it was. */
const UNSEEN_MS = 20_000;

interface Target {
  project: string;
  issue: string;
  answer: string;
}

const jobOf = (client: QueryClient, v: Target, runId?: string | null): EngineJob | undefined => {
  const read = client.getQueryData<EngineRead>(keys.engine);
  // A list the newest frame could not read is the last one: it ends nothing.
  if (!read || read.jobs_unread) return undefined;
  return read.jobs?.find((j) => j.project === v.project && j.issue === v.issue && (runId ? j.run_id === runId : j.status === "running"));
};
const reviewOf = (items: InboxItem[] | undefined, v: Target) => (Array.isArray(items) ? items.find((it) => it.project === v.project && it.issue === v.issue)?.review : undefined) ?? undefined;

/** How many times the change was read, by the run's journal; null when it could not be asked. */
const readings = (client: QueryClient, v: Target): Promise<number | null> =>
  client
    .fetchQuery({ ...q.jobEvents(v.project, v.issue), staleTime: 0, retry: false })
    .then((events) => events.filter((e) => e.kind === "review").length)
    .catch(() => null);

/** The verdict after, beside the one before: whether it changed is what a person asked to know. */
export function comparedVerdict(before: ReviewVerdict | undefined, after: ReviewVerdict | undefined): string {
  if (!after?.word) return "The verdict could not be read.";
  if (!before?.word) return `The verdict: ${after.word}.`;
  if (before.word !== after.word) return `The verdict changed: ${before.word} became ${after.word}.`;
  const same = before.clause === after.clause && JSON.stringify(before.points ?? []) === JSON.stringify(after.points ?? []);
  return same ? `The verdict did not change: ${after.word}.` : `The verdict is still ${after.word}, and what it says changed.`;
}

/** Follows one answer from the press to its end. `accepted` and `refused` are the server's reply. */
export function followGate(client: QueryClient, words: Words, v: Target) {
  const key = jobKey(v.project, v.issue);
  const card = `${v.project} #${v.issue}`;
  const label = words.gate.get(v.answer)?.label ?? v.answer;
  const asked = jobOf(client, v);
  const runId = asked?.run_id ?? null;
  const verdict = reviewOf(client.getQueryData<InboxItem[]>(keys.inbox), v);
  const reads = v.answer === "review";
  const readBefore = reads ? readings(client, v) : null;
  const mine: GateRun = { answer: v.answer, runId, phase: "running", said: "", tone: "ok", at: Date.now() };
  useGateRuns.getState().put(key, mine);

  // It left the gate, so what brings it back is an end.
  let moved = false;
  let over = false;
  let looking = false;
  let stop = () => {};

  const end = (said: string, tone: "ok" | "warn") => {
    if (over) return;
    over = true;
    stop();
    // A later answer on the same card is the one on show.
    if (useGateRuns.getState().byJob[key] !== mine) return;
    useGateRuns.getState().put(key, { ...mine, phase: "ended", said, tone, at: Date.now() });
    toast[tone](`${card}: ${label} ended`, said);
  };

  /** The job is at its gate again: what it came to is asked, not guessed. */
  const backAtTheGate = async (sure: boolean) => {
    if (looking || over) return;
    looking = true;
    const [was, is] = reads ? await Promise.all([readBefore, readings(client, v)]) : [null, null];
    const readAgain = was === null || is === null ? null : is > was;
    // Never seen to leave, and no new reading on record: it has not been taken yet.
    if (!sure && !readAgain) {
      looking = false;
      return;
    }
    const items = await client.fetchQuery({ ...q.inbox(), staleTime: 0, retry: false }).catch(() => undefined);
    const note = jobOf(client, v, runId)?.action?.note;
    if (reads && readAgain === false) end(`It came back without a new verdict${note ? `: ${note}` : "."}`, "warn");
    else if (v.answer === "merge") end(`It was not merged${note ? `: ${note}` : ", and the server did not say why."}`, "warn");
    else end(`${reads ? "It was reviewed again." : "The pass ended and the gate asks again."} ${comparedVerdict(verdict, reviewOf(items, v))}`, "ok");
  };

  const look = () => {
    if (over) return;
    const job = jobOf(client, v, runId);
    if (!job || job.unread) return;
    const state = words.states.get(job.state ?? "");
    const landed = Boolean(state?.pastTheMerge);
    if (landed) return end("The pull request was merged.", "ok");
    if (job.status !== "running") return end(`The run ended: ${state?.ended ?? (job.state ?? job.status ?? "").replaceAll("_", " ")}.`, v.answer === "discard" ? "ok" : "warn");
    const action = job.action;
    if (action?.working || !job.need) {
      moved = true;
      return;
    }
    if (job.need !== "merge") return end(`It stopped and asks for you${action?.note ? `: ${action.note.split("\n")[0]}` : "."}`, "warn");
    // An answer refused by the job itself, and a re-review it will not run, leave it at the gate. The
    // refusal of the answer before this one stands there too until this one is taken.
    const turnedAway = Boolean(action?.refused && action.refused !== asked?.action?.refused) || (reads && asked?.action?.can_review !== false && action?.can_review === false);
    if (moved || turnedAway) void backAtTheGate(true);
  };

  return {
    accepted() {
      const unsubscribe = client.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && event.action.type === "success" && event.query.queryKey[0] === keys.engine[0]) look();
      });
      const unseen = window.setTimeout(() => {
        if (moved) return;
        if (reads) void backAtTheGate(false);
        else if (jobOf(client, v, runId)?.action?.refused) void backAtTheGate(true);
      }, UNSEEN_MS);
      stop = () => {
        unsubscribe();
        window.clearTimeout(unseen);
      };
      look();
    },
    refused(said: string) {
      over = true;
      if (useGateRuns.getState().byJob[key] === mine) useGateRuns.getState().put(key, { ...mine, phase: "refused", said, tone: "warn", at: Date.now() });
    },
  };
}