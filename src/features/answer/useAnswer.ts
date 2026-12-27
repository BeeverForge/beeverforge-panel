// Every answer a person gives the floor, in one place: what it sends, what the card shows while it
// travels, and the server's own sentence when it lands or is refused.
import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import * as api from "../../api/actions";
import { Refusal } from "../../api/http";
import { keys, q } from "../../api/queries";
import type { ProjectRow } from "../../api/types";
import { useWords } from "../../api/words";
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
  return useMutation({
    mutationFn: send,
    onMutate: (v: V) => {
      usePending.getState().start(jobKey(v.project, v.issue), label(v));
      return follow?.(client, v);
    },
    onSuccess: (out, v, followed) => {
      followed?.accepted();
      toast.ok(`${v.project} #${v.issue}`, out?.message || label(v));
      const read = () => {
        void client.invalidateQueries({ queryKey: keys.inbox });
        void client.invalidateQueries({ queryKey: ["floor"] });
      };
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
      if (!followed) return void toast.alarm(`${card} — not done`, said(e));
      if (saidNo(e)) {
        // The gate keeps the refusal beside its buttons (`GateFacts`), so its toast leaves by itself.
        followed.refused(said(e));
        toast.refused(`${card} — not done`, said(e));
      } else {
        toast.alarm(`${card}: it is not known whether the answer was taken`, said(e));
        followed.unanswered(said(e));
      }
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
    approve: useRun<Target & { approver: string; password: string; version: string; comment: string }>(
      (v) => `Releasing ${v.version}`,
      // The approval answers `{ok, signaled}` with no sentence of its own; the label says it.
      (v) => api.approveRelease(v.project, v.issue, v).then(() => ({})),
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

export function usePickup() {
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
      toast.alarm(`${project} — pickup not changed`, said(e));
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

export function useScan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (project: string) => api.scan(project),
    onSuccess: (out, project) => {
      toast.info(project, out?.message || "Asked the queue");
      void client.invalidateQueries({ queryKey: keys.engine });
    },
    onError: (e, project) => toast.alarm(`${project} — could not scan`, said(e)),
  });
}
