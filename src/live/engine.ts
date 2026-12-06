// The engine stream (`/api/temporal/stream`): every frame is written into the same query entry a
// read of `/api/v1/temporal/jobs` fills, and the reads the server derives from the jobs — the floor
// sentence, what needs you, the boards — are asked again at once instead of on a timer.
import type { QueryClient } from "@tanstack/react-query";
import { keys } from "../api/queries";
import type { EngineRead } from "../api/types";
import type { EndedData } from "../api/generated/events";
import { changedJobs, mergeEngineFrame } from "./engineFrame";
import { useLive } from "./status";
import { usePending } from "../features/answer/pending";

/** An open stream that says nothing for this long is not trusted as live: it is re-read and reopened. */
export const ENGINE_SILENCE_LIMIT_MS = 60_000;

/** `ended` is the server's name for the event it sends before it ends a stream. */
export function startEngineStream(client: QueryClient, ended: string): () => void {
  const live = useLive.getState();
  let source: EventSource | null = null;
  let retry: number | undefined;
  let nudgeTimer: number | undefined;
  const touched = new Set<string>();
  let stopped = false;
  let silence: number | undefined;

  // Any event from the stream starts the limit again; when it runs out the page stops saying "live".
  const heardNow = () => {
    window.clearTimeout(silence);
    silence = window.setTimeout(() => {
      if (stopped) return;
      useLive.getState().set({ engine: "reconnecting" });
      void client.invalidateQueries({ queryKey: keys.engine });
      open();
    }, ENGINE_SILENCE_LIMIT_MS);
  };

  // Many frames can land in one burst; the derived reads are asked once per burst.
  const nudge = () => {
    window.clearTimeout(nudgeTimer);
    nudgeTimer = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: ["floor"] });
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

  const open = () => {
    if (stopped) return;
    source?.close();
    const es = new EventSource("/api/temporal/stream");
    source = es;
    live.set({ engine: useLive.getState().engineAt ? "reconnecting" : "connecting" });
    heardNow();
    es.onopen = () => {
      heardNow();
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
      useLive.getState().set({ engine: "live", engineAt: Date.now() });
      nudge();
    };
    es.onerror = () => {
      // EventSource reconnects by itself while CONNECTING; CLOSED means it gave up.
      if (es.readyState === EventSource.CLOSED) {
        window.clearTimeout(silence);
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
      es.close();
      let why = "";
      try {
        why = (JSON.parse((ev as MessageEvent).data) as Partial<EndedData>).detail ?? "";
      } catch {
        /* the event carried no body */
      }
      useLive.getState().set({ engine: "ended", endedWhy: why });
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
