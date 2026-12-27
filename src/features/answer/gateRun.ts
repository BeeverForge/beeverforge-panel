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
  /** `unanswered`: the request got no answer, so nobody here knows whether it was taken. */
  phase: "running" | "unanswered" | "ended" | "refused";
  /** What it ended with, the server's sentence for refusing it, or why no answer came. */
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

/** Follows one answer from the press to its end. `accepted` and `refused` are the server's reply, and
 *  `unanswered` is that there was none: it is followed all the same, since it may have been taken. */
export function followGate(client: QueryClient, words: Words, v: Target) {
  const key = jobKey(v.project, v.issue);
  const card = `${v.project} #${v.issue}`;
  const label = words.gate.get(v.answer)?.label ?? v.answer;
  const asked = jobOf(client, v);
  const runId = asked?.run_id ?? null;
  const verdict = reviewOf(client.getQueryData<InboxItem[]>(keys.inbox), v);
  const reads = v.answer === "review";
  const readBefore = reads ? readings(client, v) : null;
  let mine: GateRun = { answer: v.answer, runId, phase: "running", said: "", tone: "ok", at: Date.now() };
  useGateRuns.getState().put(key, mine);

  // It left the gate, so what brings it back is an end.
  let moved = false;
  let over = false;
  let looking = false;
  // The gate was seen to ask again, or to turn this answer away: a look then is not a guess.
  let seen = false;
  // Nothing ends before the server's reply, or before it is known that there is none.
  let replied = false;
  // The refusal of the answer before this one stands at the gate until this one is taken.
  let stale = asked?.action?.refused;
  let unseen: number | undefined;

  const end = (said: string, tone: "ok" | "warn") => {
    if (over) return;
    over = true;
    stop();
    // A later answer on the same card is the one on show, unless it was refused while nobody knew what
    // had become of this one: pressing Merge again must not hide that the first one merged.
    const shown = useGateRuns.getState().byJob[key];
    if (shown !== mine && !(mine.phase === "unanswered" && shown?.phase === "refused")) return;
    useGateRuns.getState().put(key, { ...mine, phase: "ended", said, tone, at: Date.now() });
    toast[tone](`${card}: ${label} ended`, said);
  };

  /** The job is at its gate again: what it came to is asked, not guessed. */
  const backAtTheGate = async (sure: boolean) => {
    seen ||= sure;
    if (looking || over) return;
    looking = true;
    const [was, is] = reads ? await Promise.all([readBefore, readings(client, v)]) : [null, null];
    const readAgain = was === null || is === null ? null : is > was;
    // Never seen to leave, and no new reading on record: it has not been taken yet. What the frames
    // said meanwhile is not lost: the journal was asked too early for them, so it is asked again.
    if (!sure && (moved || !readAgain)) {
      looking = false;
      if (seen) await backAtTheGate(true);
      return;
    }
    const items = await client.fetchQuery({ ...q.inbox(), staleTime: 0, retry: false }).catch(() => undefined);
    const { note, refused } = jobOf(client, v, runId)?.action ?? {};
    const compared = comparedVerdict(verdict, reviewOf(items, v));
    // The gate says "refused" only of an answer it did not act on, so nothing below it happened.
    if (refused && v.answer !== "merge") end(`It was not acted on: ${refused}`, "warn");
    else if (reads && readAgain === false) end(`It came back without a new verdict${note ? `: ${note}` : "."}`, "warn");
    else if (v.answer === "merge") end(`It was not merged${note ? `: ${note}` : ", and the server did not say why."}`, "warn");
    else if (v.answer === "discard") end(`It was not discarded${note ? `: ${note}` : ", and the server did not say why."}`, "warn");
    else if (reads && readAgain === null) end(`The gate asks again, but the run's log could not be read, so it is not known whether a new reading was made. ${compared}`, "warn");
    else end(`${reads ? "It was reviewed again." : "The pass ended and the gate asks again."} ${compared}`, "ok");
  };

  const look = () => {
    if (over) return;
    const job = jobOf(client, v, runId);
    if (!job || job.unread) return;
    if (!job.action?.refused) stale = undefined;
    if (!replied) {
      moved ||= Boolean(job.action?.working || !job.need);
      return;
    }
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
    // An answer refused by the job itself, and a re-review it will not run, leave it at the gate.
    const turnedAway = Boolean(action?.refused && action.refused !== stale) || (reads && asked?.action?.can_review !== false && action?.can_review === false);
    if (moved || turnedAway) void backAtTheGate(true);
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success" && event.query.queryKey[0] === keys.engine[0]) look();
  });
  function stop() {
    unsubscribe();
    window.clearTimeout(unseen);
  }
  const follow = () => {
    replied = true;
    unseen = window.setTimeout(() => {
      if (moved) return;
      if (jobOf(client, v, runId)?.action?.refused) {
        // Still the words of the one before. That is this one's end only if the server took this one.
        if (mine.phase === "running") void backAtTheGate(true);
      } else if (reads) void backAtTheGate(false);
    }, UNSEEN_MS);
    look();
  };
  const show = (phase: "unanswered" | "refused", said: string) => {
    const next: GateRun = { ...mine, phase, said, tone: "warn", at: Date.now() };
    if (useGateRuns.getState().byJob[key] === mine) useGateRuns.getState().put(key, next);
    mine = next;
  };

  return {
    accepted: follow,
    unanswered(said: string) {
      show("unanswered", said);
      follow();
    },
    refused(said: string) {
      over = true;
      stop();
      show("refused", said);
    },
  };
}
