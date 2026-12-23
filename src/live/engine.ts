// The engine stream (`/api/temporal/stream`): every frame is written into the same query entry a
// read of `/api/v1/temporal/jobs` fills, and the reads the server derives from the jobs — the floor
// sentence, what needs you, the boards — are asked again at once instead of on a timer.
import type { Query, QueryClient } from "@tanstack/react-query";
import { keys } from "../api/queries";
import type { EngineJob, EngineRead } from "../api/types";
import type { EndedData } from "../api/generated/events";
import { changedJobs, mergeEngineFrame, saidBy } from "./engineFrame";
import { useLive } from "./status";
import { usePending } from "../features/answer/pending";

/**
 * An open stream that delivers no message for this long is asked again, not trusted blindly. A silent
 * stream is normal when nothing changes: the core's `temporal_stream` (beeverforge/api/app.py at
 * a855d23) sends a data frame only when the payload changes (L3534-3536) and otherwise the SSE
 * comment ": hb" every 2 s (L3543), which EventSource never hands to JavaScript. So running out of
 * the limit is a re-read of the engine, and the stream is reopened only if that read shows a job
 * state different from the last frame the stream delivered.
 *
 * It runs on the product room too, on purpose (#269): it is how every page tells a stream that died
 * quietly from one with nothing to say, so it is not the narration's clock, which the room does
 * without. The browser test that holds the room to no clock counts it apart, at most once a minute.
 */
export const ENGINE_SILENCE_LIMIT_MS = 60_000;

/**
 * A deployment's stream is never silent: the core puts the poller's clocks in the frame and reads
 * them again every 10 s, so a floor at rest gets six frames a minute in which only time passed. Each
 * one asked the four derived reads again, 25 requests a minute (#464). A frame that says nothing new
 * asks at most ONE read, this long after the last one was answered: the oldest of the three that can
 * change with no job changing, so each is at most about three and a half minutes old.
 *   the floor's sentence: a poller that stopped is told by its silence alone (late after two ticks
 *   and a minute, 7 min for the default 3 min poller);
 *   what needs you: the requester's acceptance at a merge gate is on it and not on the job;
 *   the trackers' budget, which the floor's verdict reads.
 * With the narration's own clock (`useCoordinator`) that is two requests a minute.
 */
export const AT_REST_READ_MS = 60_000;
const AT_REST_READS = new Set<unknown>([keys.floor()[0], keys.inbox[0], keys.budget[0]]);

/** `ended` is the server's name for the event it sends before it ends a stream. */
export function startEngineStream(client: QueryClient, ended: string): () => void {
  const live = useLive.getState();
  let source: EventSource | null = null;
  let retry: number | undefined;
  let nudgeTimer: number | undefined;
  const touched = new Set<string>();
  let stopped = false;
  let silence: number | undefined;
  let halted = false;
  let lastJobs: EngineJob[] | null | undefined;
  /** What the last frame of this connection said (`saidBy`), or undefined before its first. */
  let said: string | undefined;

  // Any message from the stream starts the limit again; when it runs out the engine is read again.
  const heardNow = () => {
    window.clearTimeout(silence);
    halted = false;
    silence = window.setTimeout(() => {
      if (stopped || halted) return;
      const watched = source;
      void (async () => {
        await client.invalidateQueries({ queryKey: keys.engine });
        if (stopped || halted || source !== watched) return;
        const next = client.getQueryData<EngineRead>(keys.engine)?.jobs;
        if (Array.isArray(next) && Array.isArray(lastJobs) && (next.length !== lastJobs.length || changedJobs(lastJobs, next).size > 0)) {
          // The stream missed a change.
          useLive.getState().set({ engine: "reconnecting" });
          open();
        } else {
          heardNow();
        }
      })();
    }, ENGINE_SILENCE_LIMIT_MS);
  };

  // Many frames can land in one burst; the derived reads are asked once per burst.
  const nudge = () => {
    window.clearTimeout(nudgeTimer);
    nudgeTimer = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: ["floor"] });
      // The floor's verdict reads the trackers' budget, so the budget beside it is asked with it,
      // but only once its last answer is older than its minute: the server keeps it that long.
      void client.refetchQueries({ queryKey: keys.budget, type: "active", stale: true });
      void client.invalidateQueries({ queryKey: keys.inbox });
      void client.invalidateQueries({ queryKey: keys.journal });
      void client.invalidateQueries({ queryKey: keys.coordinator });
      for (const key of touched) {
        const [project, issue] = key.split("#") as [string, string];
        void client.invalidateQueries({ queryKey: keys.jobDetail(project, issue) });
        void client.invalidateQueries({ queryKey: keys.jobEvents(project, issue) });
        void client.invalidateQueries({ queryKey: ["board", project] });
        void client.invalidateQueries({ queryKey: keys.messages(project) });
      }
      touched.clear();
    }, 120);
  };

  // Only time passed. A read that failed counts from its failure, and nothing is asked over one that
  // is still on its way.
  const atRest = () => {
    const answeredAt = ({ state }: Query) => Math.max(state.dataUpdatedAt, state.errorUpdatedAt);
    const onScreen = client.getQueryCache().findAll({ type: "active", predicate: (query) => AT_REST_READS.has(query.queryKey[0]) && !query.isDisabled() });
    if (onScreen.some((query) => query.state.fetchStatus !== "idle" || Date.now() - answeredAt(query) < AT_REST_READ_MS)) return;
    const oldest = onScreen.sort((a, b) => answeredAt(a) - answeredAt(b))[0];
    if (!oldest) return;
    const had = oldest.state.data;
    void client.refetchQueries({ queryKey: oldest.queryKey, exact: true, type: "active" }).then(() => {
      // A floor that says something else may say it because of the budget: the two are read together,
      // as in a burst, so the bar never stands beside a verdict it does not explain. The budget's own
      // minute has passed: nothing is asked here before the newest of the three is that old.
      if (!stopped && oldest.queryKey[0] === keys.floor()[0] && oldest.state.data !== had) void client.refetchQueries({ queryKey: keys.budget, type: "active" });
    });
  };

  const open = () => {
    if (stopped) return;
    source?.close();
    said = undefined;
    const es = new EventSource("/api/temporal/stream");
    source = es;
    live.set({ engine: useLive.getState().engineAt ? "reconnecting" : "connecting" });
    heardNow();
    es.onopen = () => {
      heardNow();
      // The browser reconnects by itself, and what happened meanwhile was not heard: the first
      // frame of a connection asks the reads again, whatever it says.
      said = undefined;
      useLive.getState().set({ engine: "live" });
    };
    es.onmessage = (ev) => {
      heardNow();
      let frame: EngineRead;
      try {
        frame = JSON.parse(ev.data) as EngineRead;
      } catch {
        return;
      }
      const prev = client.getQueryData<EngineRead>(keys.engine);
      const merged = mergeEngineFrame(prev, frame);
      for (const k of changedJobs(prev?.jobs, merged.jobs)) {
        touched.add(k);
        // The job moved: whatever this browser asked of it has been heard.
        usePending.getState().clear(k);
      }
      client.setQueryData(keys.engine, merged);
      lastJobs = merged.jobs;
      useLive.getState().set({ engine: "live", engineAt: Date.now(), engineEnded: null });
      const says = saidBy(frame);
      if (says !== said || touched.size > 0) nudge();
      else atRest();
      said = says;
    };
    es.onerror = () => {
      // EventSource reconnects by itself while CONNECTING; CLOSED means it gave up.
      if (es.readyState === EventSource.CLOSED) {
        window.clearTimeout(silence);
        halted = true;
        useLive.getState().set({ engine: "offline" });
        window.clearTimeout(retry);
        retry = window.setTimeout(open, 5000);
      } else {
        useLive.getState().set({ engine: "reconnecting" });
      }
    };
    // The server ended the stream (signed out, not allowed, unavailable): say why, and come back
    // only once a plain read says the floor answers again.
    es.addEventListener(ended, (ev) => {
      window.clearTimeout(silence);
      halted = true;
      es.close();
      let detail = "";
      let why = "";
      try {
        const body = JSON.parse((ev as MessageEvent).data) as Partial<EndedData>;
        detail = body.detail ?? "";
        why = body.why ?? "";
      } catch {
        /* the event carried no body */
      }
      useLive.getState().set({ engine: "ended", endedWhy: detail, engineEnded: { why, detail } });
      const probe = async () => {
        if (stopped) return;
        try {
          await client.fetchQuery({ queryKey: keys.floor(""), staleTime: 0 });
          open();
        } catch {
          retry = window.setTimeout(probe, 15_000);
        }
      };
      retry = window.setTimeout(probe, 5000);
    });
  };

  open();
  return () => {
    stopped = true;
    window.clearTimeout(retry);
    window.clearTimeout(silence);
    window.clearTimeout(nudgeTimer);
    source?.close();
  };
}

// Both were here before the read the query client makes needed them too.
export { changedJobs, mergeEngineFrame };
