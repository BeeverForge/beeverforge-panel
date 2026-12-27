// Every answer a person gives the floor, in one place: what it sends, what the card shows while it
// travels, and the server's own sentence when it lands or is refused.
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import * as api from "../../api/actions";
import { mayNot, noAnswer, Refusal } from "../../api/http";
import { keys, q } from "../../api/queries";
import type { ProjectRow } from "../../api/types";
import { useWords } from "../../api/words";
import { cameTo, sayNotDone, whyNoAnswer } from "../../app/notDone";
import { toast } from "../../ui/toast";
import { pickupOnSentence } from "../board/columns";
import { followGate } from "./gateRun";
import { jobKey, usePending } from "./pending";

const said = (e: unknown) => (e instanceof Error ? e.message : "it did not say why");

/** The server heard the question and said no. One it could not carry out ("unavailable", "failed"), or
 *  never answered, is an error and not an answer. */
const saidNo = (e: unknown) => e instanceof Refusal && e.status < 500 && !["unavailable", "failed"].includes(String((e.body as { code?: unknown } | null)?.code ?? ""));

interface Target {
  project: string;
  issue: string;
}

function useRun<V extends Target>(label: (v: V) => string, send: (v: V) => Promise<{ message?: string }>, follow?: (client: QueryClient, v: V) => ReturnType<typeof followGate>) {
  const client = useQueryClient();
  const read = () => {
    void client.invalidateQueries({ queryKey: keys.inbox });
    void client.invalidateQueries({ queryKey: ["floor"] });
  };
  return useMutation({
    mutationFn: send,
    onMutate: (v: V) => {
      usePending.getState().start(jobKey(v.project, v.issue), label(v));
      return follow?.(client, v);
    },
    onSuccess: (out, v, followed) => {
      followed?.accepted();
      toast.ok(`${v.project} #${v.issue}`, out?.message || label(v));
      read();
      // The frame that confirms it clears the card and asks these reads again; this is the backstop if
      // none comes. None does when the job is back where it stood before the stream looked again: it
      // looks every 2 s and says only what changed. The reads above may then have been answered while
      // the answer was carried out, and "Nothing needs you" would stand beside a card that asks (#510).
      const key = jobKey(v.project, v.issue);
      const sent = usePending.getState().byJob[key];
      window.setTimeout(() => {
        if (!sent || usePending.getState().byJob[key] !== sent) return;
        usePending.getState().clear(key);
        read();
      }, 20_000);
    },
    onError: (e, v, followed) => {
      usePending.getState().clear(jobKey(v.project, v.issue));
      const card = `${v.project} #${v.issue}`;
      if (followed && saidNo(e)) {
        // The gate keeps the refusal beside its buttons (`GateFacts`), so its toast leaves by itself.
        followed.refused(cameTo(e));
        return void toast.refused(`${card} — not done`, cameTo(e), mayNot(e));
      }
      // Any other refusal is kept beside the buttons or in the dialog that asked (`Answers`).
      // At a gate, an error the server gives without saying no tells as little as no answer does.
      if (followed && !noAnswer(e)) toast.alarm(`${card}: it is not known whether the answer was taken`, said(e));
      else sayNotDone(e, `${card} — not done`, `${label(v)}, ${card}`, "The card is read again: see what it says before you answer it again.", saidNo(e));
      followed?.unanswered(noAnswer(e) ? whyNoAnswer(e) : said(e));
      // The buttons are back, and an answer nobody confirmed may have ended what they are for.
      if (!followed && !noAnswer(e)) return;
      void client.invalidateQueries({ queryKey: keys.engine });
      read();
    },
  });
}

export function useAnswer() {
  const words = useWords();
  return {
    decide: useRun<Target & { action: "resume" | "skip"; choice?: string; label?: string }>(
      (v) => (v.action === "skip" ? "Skipping" : v.choice ? `Resuming with ${v.label ?? v.choice}` : "Resuming"),
      (v) => api.decide(v.project, v.issue, v.action, v.choice),
    ),
    gate: useRun<Target & { answer: string; instruction?: string }>(
      (v) => words.gate.get(v.answer)?.doing ?? v.answer,
      (v) => api.answerGate(v.project, v.issue, v.answer, v.instruction),
      (client, v) => followGate(client, words, v),
    ),
    stop: useRun<Target & { reason: string }>(() => "Stopping", (v) => api.stopJob(v.project, v.issue, v.reason)),
    approve: useRun<Target & api.Approval>(
      (v) => `Releasing ${v.version}`,
      // The approval answers `{ok, signaled}` with no sentence of its own; the label says it.
      ({ project, issue, ...body }) => api.approveRelease(project, issue, body).then(() => ({})),
    ),
  };
}

/**
 * Reads the floor after a write, until an answer is one that knows of it. The first may not be: the core
 * gives floor reads that arrive together one read of the projects (`_projects_read` in its
 * `floor/reading.py`), so it can be answered from one that began before the write. That one is over by
 * the time the first is answered, so the second cannot join it.
 *
 * A read already on its way is dropped first. While a page has read nothing yet, the query library hands
 * that same read back instead of making a new one (#519).
 */
async function readFloorAfterWrite(client: QueryClient) {
  const floor = { queryKey: ["floor"] };
  await client.cancelQueries(floor);
  await client.invalidateQueries(floor);
  await client.invalidateQueries(floor);
}

/** `kept`, of this and of `useScan`: whoever draws the control keeps the refusal beside it (`Refused`). */
export function usePickup(kept = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ project, enabled }: { project: string; enabled: boolean }) => api.setPickup(project, enabled),
    onMutate: async ({ project, enabled }) => {
      await client.cancelQueries({ queryKey: keys.projects });
      const before = client.getQueryData<ProjectRow[]>(keys.projects);
      client.setQueryData<ProjectRow[]>(keys.projects, (rows) => rows?.map((r) => (r.name === project ? { ...r, enabled } : r)));
      return { before };
    },
    onError: (e, { project }, ctx) => {
      if (ctx?.before) client.setQueryData(keys.projects, ctx.before);
      // Put back as it was, and read again below: with no answer, the switch may have been changed.
      sayNotDone(e, `${project} — pickup not changed`, `${project}, pickup`, "The switch is read again, and shows what the server holds.", kept);
    },
    onSuccess: (_out, { project, enabled }) => {
      if (!enabled) return void toast.ok(project, "Pickup is off — no new card will be taken");
      // The queue is the project's own column, so its board is asked for the name. Not awaited:
      // the switch and the floor are read again without waiting for a tracker to answer.
      void client
        .fetchQuery({ ...q.board(project), staleTime: 60_000, retry: false })
        .catch(() => undefined)
        .then((board) => toast.ok(project, pickupOnSentence(board)));
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: keys.projects });
      void readFloorAfterWrite(client);
    },
  });
}

export function useScan(kept = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (project: string) => api.scan(project),
    onSuccess: (out, project) => {
      toast.info(project, out?.message || "Asked the queue");
      void client.invalidateQueries({ queryKey: keys.engine });
    },
    onError: (e, project) => {
      sayNotDone(e, `${project} — could not scan`, `${project}, reading the queue`, "The line is read again: a card it picked up shows there.", kept);
      if (noAnswer(e)) void client.invalidateQueries({ queryKey: keys.engine });
    },
  });
}
